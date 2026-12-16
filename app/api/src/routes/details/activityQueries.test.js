// The Activity tab's queries. The DB is mocked here; what the SQL does to real
// rows (the roll-up over what a resource contains, coverage inherited from above)
// is verified against PostgreSQL in contract-tests/activityTab.contract.test.js.
//
// Pinned here: the rules the SQL text encodes (kinds are never added together, a
// refusal is not a use, sign-ins stay out of the account's resource list), which
// coverage wins when several apply, and the "there was more" flag.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/connection.js');
import { query } from '../../db/connection.js';
import {
  ACTIVITY_ROW_LIMIT, accountActivitySql, coverageScope, fetchAccountActivity, fetchResourceActivity,
  nearestCoverage, resourceActivitySql, resourceCoverageSql,
} from './activityQueries.js';

const ID = '11111111-1111-1111-1111-111111111111';
const SHARE = '22222222-2222-2222-2222-222222222222';

beforeEach(() => { query.mockReset(); });

describe.each([['account', accountActivitySql], ['resource', resourceActivitySql]])('%s activity SQL: the measures', (_name, build) => {
  const sql = build();

  it('counts events from counted rows only, successful and refused apart', () => {
    expect(sql).toContain(`(SUM(ao."eventCount") FILTER (WHERE ao."observationKind" = 'Events' AND ao."outcome" = 'Success'))::int AS "events"`);
    expect(sql).toContain(`(SUM(ao."eventCount") FILTER (WHERE ao."observationKind" = 'Events' AND ao."outcome" = 'Failure'))::int AS "refused"`);
  });

  it('keeps the last use and the last refusal as two moments', () => {
    expect(sql).toContain(`MAX(ao."lastObservedAt") FILTER (WHERE ao."outcome" = 'Success') AS "lastSeen"`);
    expect(sql).toContain(`MAX(ao."lastObservedAt") FILTER (WHERE ao."outcome" = 'Failure') AS "lastRefused"`);
  });

  it('says since when events were counted, and when the rows were measured', () => {
    expect(sql).toContain(`MIN(ao."periodStart") FILTER (WHERE ao."observationKind" = 'Events') AS "countedFrom"`);
    expect(sql).toContain('MAX(ao."measuredAt") AS "measuredAt"');
  });

  it('binds the id and the limit, nothing else', () => {
    expect(sql.match(/\$\d/g).every(p => p === '$1' || p === '$2')).toBe(true);
    expect(sql).toMatch(/LIMIT \$2$/);
  });
});

describe('accountActivitySql', () => {
  const sql = accountActivitySql();

  it('reads what the account did, per resource and activity type', () => {
    expect(sql).toContain('ao."principalId" = $1::uuid');
    expect(sql).toContain('GROUP BY ao."resourceId", ao."activityType"');
  });

  it('leaves sign-ins out: they are the top of the tab, not a row in this list', () => {
    expect(sql).toContain(`ao."activityType" <> 'SignIn'`);
    expect(sql).toContain('ao."resourceId" IS NOT NULL');
  });

  it('still lists a resource the crawler has not loaded', () => {
    expect(sql).toContain('LEFT JOIN "Resources" r ON r.id = ao."resourceId"');
  });
});

describe('resourceActivitySql', () => {
  const sql = resourceActivitySql();

  it('counts the resource and what it contains, following Contains edges downwards', () => {
    expect(sql).toMatch(/SELECT \$1::uuid, 0\s+UNION\s+SELECT rr\."childResourceId", b\.depth \+ 1/);
    expect(sql).toContain(`rr."parentResourceId" = b.id AND rr."relationshipType" = 'Contains'`);
    expect(sql).toContain('JOIN "ActivityObservations" ao ON ao."resourceId" = sc.id');
  });

  it('bounds the walk, so a cycle in the data cannot run forever', () => {
    expect(sql).toMatch(/WHERE b\.depth < \d+/);
    // UNION, not UNION ALL: a resource reached twice is walked once
    expect(sql).not.toContain('UNION ALL');
  });

  it('groups per actor, matched or not, and says when part of a row comes from below', () => {
    expect(sql).toContain('GROUP BY ao."principalId", ao."actorRef", ao."activityType"');
    expect(sql).toContain('BOOL_OR(sc.depth > 0) AS "below"');
    expect(sql).toContain('LEFT JOIN "Principals" p ON p.id = ao."principalId"');
  });
});

describe('resourceCoverageSql', () => {
  const sql = resourceCoverageSql();

  it('walks upwards: coverage of what contains the resource holds for it', () => {
    expect(sql).toMatch(/SELECT rr\."parentResourceId", a\.depth \+ 1/);
    expect(sql).toContain(`rr."childResourceId" = a.id AND rr."relationshipType" = 'Contains'`);
  });

  it('includes coverage of the whole system, of the resource\'s own system only', () => {
    expect(sql).toMatch(/ac\."resourceId" IS NULL\s+AND ac\."systemId" = \(SELECT own\."systemId" FROM "Resources" own WHERE own\.id = \$1::uuid\)/);
  });

  it('orders nearest first per activity type, the system\'s last', () => {
    expect(sql).toMatch(/ORDER BY ac\."activityType", sc\.depth NULLS LAST, ac\."observationKind"$/);
  });
});

describe('coverageScope', () => {
  it.each([
    [{ declaredOnId: ID, depth: 0 }, 'resource'],
    [{ declaredOnId: ID, depth: '0' }, 'resource'],
    [{ declaredOnId: SHARE, depth: 1 }, 'above'],
    [{ declaredOnId: SHARE, depth: 3 }, 'above'],
    [{ declaredOnId: null, depth: null }, 'system'],
    [{ depth: 0 }, 'system'],
  ])('%j is %s', (row, scope) => {
    expect(coverageScope(row)).toBe(scope);
  });
});

describe('nearestCoverage', () => {
  const row = (over) => ({
    activityType: 'Read', observationKind: 'Events', coveredFrom: 'f', coveredTo: 't', actorsKnown: true,
    note: '', declaredOnId: ID, declaredOnName: 'Invoices', depth: 0, ...over,
  });

  it('keeps the nearest declaration per activity type and kind', () => {
    const out = nearestCoverage([
      row({ coveredFrom: 'own' }),
      row({ coveredFrom: 'share', declaredOnId: SHARE, declaredOnName: 'Finance', depth: 1 }),
      row({ coveredFrom: 'system', declaredOnId: null, declaredOnName: null, depth: null }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ coveredFrom: 'own', scope: 'resource', declaredOnId: ID });
  });

  it('keeps another kind and another activity type as rows of their own', () => {
    const out = nearestCoverage([
      row({}),
      row({ observationKind: 'LastKnown', declaredOnId: SHARE, depth: 2 }),
      row({ activityType: 'Write', declaredOnId: null, depth: null }),
    ]);
    expect(out.map(c => [c.activityType, c.observationKind, c.scope])).toEqual([
      ['Read', 'Events', 'resource'], ['Read', 'LastKnown', 'above'], ['Write', 'Events', 'system'],
    ]);
  });

  it('gives an empty note and a missing name as null, and passes actorsKnown through', () => {
    const [own, system] = nearestCoverage([
      row({ actorsKnown: false }),
      row({ activityType: 'Write', note: 'log was full on 3 days', declaredOnId: undefined, declaredOnName: undefined, depth: null }),
    ]);
    expect(own).toMatchObject({ note: null, actorsKnown: false, declaredOnName: 'Invoices' });
    expect(system).toMatchObject({ note: 'log was full on 3 days', declaredOnId: null, declaredOnName: null, scope: 'system' });
  });

  it('is empty for no rows', () => {
    expect(nearestCoverage([])).toEqual([]);
  });
});

describe('fetchAccountActivity', () => {
  it('asks for one row more than it shows, and says when there was more', async () => {
    const rows = Array.from({ length: ACTIVITY_ROW_LIMIT + 1 }, (_, i) => ({ resourceId: `r${i}` }));
    query.mockResolvedValue({ rows });
    const out = await fetchAccountActivity(ID);
    expect(query.mock.calls[0][1]).toEqual([ID, ACTIVITY_ROW_LIMIT + 1]);
    expect(out.resources).toHaveLength(ACTIVITY_ROW_LIMIT);
    expect(out.resources.at(-1).resourceId).toBe(`r${ACTIVITY_ROW_LIMIT - 1}`);
    expect(out.truncated).toBe(true);
  });

  it('is not truncated at exactly the limit, nor when empty', async () => {
    query.mockResolvedValue({ rows: Array.from({ length: ACTIVITY_ROW_LIMIT }, () => ({})) });
    expect((await fetchAccountActivity(ID)).truncated).toBe(false);
    query.mockResolvedValue({ rows: [] });
    await expect(fetchAccountActivity(ID)).resolves.toEqual({ resources: [], truncated: false });
  });
});

describe('fetchResourceActivity', () => {
  const isCoverage = (sql) => /"ActivityCoverage"/.test(sql);

  it('returns the actors and the nearest coverage', async () => {
    query.mockImplementation((sql) => Promise.resolve({
      rows: isCoverage(sql)
        ? [{ activityType: 'Read', observationKind: 'Events', declaredOnId: SHARE, depth: 1, coveredFrom: 'f', coveredTo: 't', actorsKnown: true }]
        : [{ principalId: ID, activityType: 'Read', events: 3 }],
    }));
    const out = await fetchResourceActivity(SHARE);
    expect(out.actors).toEqual([{ principalId: ID, activityType: 'Read', events: 3 }]);
    expect(out.coverage).toHaveLength(1);
    expect(out.coverage[0].scope).toBe('above');
    expect(out.truncated).toBe(false);
    const coverageCall = query.mock.calls.find(([sql]) => isCoverage(sql));
    expect(coverageCall[1]).toEqual([SHARE]);
    const actorCall = query.mock.calls.find(([sql]) => !isCoverage(sql));
    expect(actorCall[1]).toEqual([SHARE, ACTIVITY_ROW_LIMIT + 1]);
  });

  it('cuts the actors to the limit and flags it', async () => {
    query.mockImplementation((sql) => Promise.resolve({
      rows: isCoverage(sql) ? [] : Array.from({ length: ACTIVITY_ROW_LIMIT + 5 }, () => ({})),
    }));
    const out = await fetchResourceActivity(SHARE);
    expect(out.actors).toHaveLength(ACTIVITY_ROW_LIMIT);
    expect(out.truncated).toBe(true);
    expect(out.coverage).toEqual([]);
  });

  it('propagates a query failure', async () => {
    query.mockRejectedValue(new Error('boom'));
    await expect(fetchResourceActivity(SHARE)).rejects.toThrow('boom');
  });
});
