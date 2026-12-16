// Is a grant used? The three answers and the rules that keep "not used" honest.
// Each fixture differs from its neighbour in exactly the field under test, and
// every date is different so a mixed-up date shows.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db/connection.js');
import { query } from '../db/connection.js';
import { USED, NOT_USED, NOT_MEASURED, grantUsageSql, grantVerdict, grantVerdicts, loadGrantUsage } from './grantUsage.js';

const SEEN_READ = '2026-12-14T10:15:00.000Z';
const SEEN_WRITE = '2026-12-15T08:00:00.000Z';
const COVERED_EARLY = '2026-11-12T00:00:00.000Z';
const COVERED_LATE = '2026-12-01T00:00:00.000Z';

const r = (activityType, over = {}) => ({ grantId: 'g1', activityType, lastSeen: null, events: null, coveredFrom: null, ...over });

beforeEach(() => { query.mockReset(); });

describe('grantVerdict', () => {
  it('is used when the account was seen doing something the grant allows', () => {
    expect(grantVerdict([r('Read', { lastSeen: SEEN_READ, events: 3, coveredFrom: COVERED_EARLY })])).toEqual({
      status: USED, lastSeen: SEEN_READ, events: 3, usedTypes: ['Read'], idleTypes: [], since: null, unmeasuredTypes: [],
    });
  });

  it('takes the latest moment and adds the counts over the kinds of activity', () => {
    const v = grantVerdict([
      r('Read', { lastSeen: SEEN_READ, events: 3 }),
      r('Write', { lastSeen: SEEN_WRITE, events: '4' }),
    ]);
    expect(v).toMatchObject({ status: USED, lastSeen: SEEN_WRITE, events: 7, usedTypes: ['Read', 'Write'] });
  });

  it('gives no count when only a latest moment is known, and does not invent a zero', () => {
    expect(grantVerdict([r('Write', { lastSeen: SEEN_WRITE })]).events).toBeNull();
    expect(grantVerdict([r('Write', { lastSeen: SEEN_WRITE, events: 0 })]).events).toBe(0);
  });

  it('counts what was counted when another kind has only a latest moment', () => {
    const v = grantVerdict([r('Read', { lastSeen: SEEN_READ, events: 2 }), r('Write', { lastSeen: SEEN_WRITE })]);
    expect(v.events).toBe(2);
  });

  it('names what a used grant also allows and was measured but not seen (a grant to lower)', () => {
    const v = grantVerdict([
      r('Read', { lastSeen: SEEN_READ, events: 3, coveredFrom: COVERED_EARLY }),
      r('Write', { coveredFrom: COVERED_LATE }),
      r('Administer'),
    ]);
    expect(v).toMatchObject({ status: USED, usedTypes: ['Read'], idleTypes: ['Write'], since: COVERED_LATE, unmeasuredTypes: ['Administer'] });
  });

  it('is not used when nothing was seen and the source would have seen it', () => {
    expect(grantVerdict([r('Read', { coveredFrom: COVERED_EARLY })])).toEqual({
      status: NOT_USED, lastSeen: null, events: null, usedTypes: [], idleTypes: ['Read'], since: COVERED_EARLY, unmeasuredTypes: [],
    });
  });

  it('dates the absence from the LATEST start, the day from which it holds for all', () => {
    const v = grantVerdict([r('Read', { coveredFrom: COVERED_EARLY }), r('Write', { coveredFrom: COVERED_LATE })]);
    expect(v.since).toBe(COVERED_LATE);
    expect(grantVerdict([r('Write', { coveredFrom: COVERED_LATE }), r('Read', { coveredFrom: COVERED_EARLY })]).since).toBe(COVERED_LATE);
  });

  it('is not used, with the rest named as not measured, when only part was covered', () => {
    const v = grantVerdict([r('Write', { coveredFrom: COVERED_EARLY }), r('Read')]);
    expect(v).toMatchObject({ status: NOT_USED, idleTypes: ['Write'], unmeasuredTypes: ['Read'] });
  });

  it('is not measured when nothing was seen and nothing was covered', () => {
    expect(grantVerdict([r('Read'), r('Write')])).toEqual({
      status: NOT_MEASURED, lastSeen: null, events: null, usedTypes: [], idleTypes: [], since: null, unmeasuredTypes: ['Read', 'Write'],
    });
  });

  it('accepts dates as the driver hands them over', () => {
    const v = grantVerdict([r('Read', { lastSeen: new Date(SEEN_READ) }), r('Write', { coveredFrom: new Date(COVERED_LATE) })]);
    expect(v.lastSeen).toBe(SEEN_READ);
    expect(v.since).toBe(COVERED_LATE);
  });
});

describe('grantVerdicts', () => {
  it('answers per grant, from that grant\'s rows only', () => {
    const map = grantVerdicts([
      r('Read', { lastSeen: SEEN_READ }),
      r('Read', { grantId: 'g2', coveredFrom: COVERED_EARLY }),
      r('Write', { grantId: 'g2' }),
    ]);
    expect([...map.keys()]).toEqual(['g1', 'g2']);
    expect(map.get('g1').status).toBe(USED);
    expect(map.get('g2')).toMatchObject({ status: NOT_USED, unmeasuredTypes: ['Write'] });
  });

  it('is empty for an account without permissions', () => {
    expect(grantVerdicts([]).size).toBe(0);
  });
});

describe('grantUsageSql', () => {
  const sql = grantUsageSql();

  it('reads the grants of the account, live ones only, that say what they allow and where', () => {
    expect(sql).toMatch(/ra\."principalId" = \$1::uuid AND ra\."deletedAt" IS NULL/);
    expect(sql).toMatch(/r\."deletedAt" IS NULL/);
    expect(sql).toMatch(/tn\.id::text = r\."targetNodeId"/);
    expect(sql).toMatch(/jsonb_array_length\(r\."enabledActivities"\) > 0/);
  });

  it('counts a success only, and leaves sign-ins out', () => {
    expect(sql).toMatch(/ao\."outcome" = 'Success' AND ao\."activityType" <> 'SignIn'/);
  });

  it('lets only a counted period that names the actor show absence, in both places it reads coverage', () => {
    const rule = /ac\."observationKind" = 'Events' AND ac\."actorsKnown" IS TRUE/g;
    expect(sql.match(rule)).toHaveLength(2);
  });

  it('follows Contains edges upward under a depth bound', () => {
    expect(sql.match(/"relationshipType" = 'Contains'/g)).toHaveLength(2);
    expect(sql).toMatch(/u\.depth < 12/);
    expect(sql).toMatch(/a\.depth < 12/);
  });

  it('prefers the nearest coverage, the system\'s last', () => {
    expect(sql).toMatch(/ORDER BY d\.target, d\."activityType", d\.depth/);
    expect(sql).toMatch(/ac\."coveredFrom", 13\b/);
  });
});

describe('loadGrantUsage', () => {
  it('reads for the account asked for and answers per grant', async () => {
    query.mockResolvedValue({ rows: [r('Read', { lastSeen: SEEN_READ, events: 1 })] });
    const map = await loadGrantUsage('p1');
    expect(query).toHaveBeenCalledWith(grantUsageSql(), ['p1']);
    expect(map.get('g1')).toMatchObject({ status: USED, events: 1 });
  });
});
