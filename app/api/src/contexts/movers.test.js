// Movers of a unit — the read's contract with the database and how the pieces
// are put together. The scoring is in moverSignals.test.js; the SQL runs in
// contract-tests/contextMovers.contract.test.js.
import { describe, it, expect, vi } from 'vitest';
import {
  loadMovers, MOVERS_SQL, LOG_SINCE_SQL, EVENTS_SQL, OTHERS_SQL, OTHERS_CHANGED_SQL, HOLDING_SQL, RESOURCES_SQL, CANDIDATE_LIMIT,
} from './movers.js';
import { STATEMENT_TIMEOUT } from './resourceLinks.js';
import { PERSON_MANAGER_HIERARCHY_ALGORITHM } from './plugins/manager-hierarchy.helpers.js';

const TODAY = '2026-12-16';
const LOG = new Date('2026-12-09T10:39:23.102Z');
const ctx = { id: 'ctx-1' };
const stint = (identityId, from, to = null) => ({ identityId, displayName: `P ${identityId}`, from, to, open: to === null, prevKnown: false, nextKnown: false });
const ev = (identityId, resourceId, eventType, occurredAt = '2026-12-09T11:00:00Z') => ({ identityId, resourceId, eventType, occurredAt });

// Answers each statement by its text; `answers` maps a statement to rows or to (params) => rows.
function fakeDb(answers) {
  const client = {
    query: vi.fn(async (sql, params) => {
      const a = answers.get(sql);
      return { rows: typeof a === 'function' ? a(params) : a || [] };
    }),
    release: vi.fn(),
  };
  return { client, db: { getPool: async () => ({ connect: async () => client }) } };
}
const calls = (client, sql) => client.query.mock.calls.filter(c => c[0] === sql).map(c => c[1]);

// Three joiners on 2 Nov who all gained "dev"; two of them also "all", which everybody got.
// Two leavers on 2 Nov who both lost "old"; one of them still holds it through another account.
function scene(over = {}) {
  return new Map([
    [MOVERS_SQL, [stint('j1', '2026-11-02'), stint('j2', '2026-11-02'), stint('j3', '2026-11-02'), stint('l1', '2020-01-01', '2026-11-02'), stint('l2', '2020-01-01', '2026-11-02'), stint('past', '2020-01-01', '2026-01-10')]],
    [LOG_SINCE_SQL, [{ logSince: LOG }]],
    [EVENTS_SQL, [
      ev('j1', 'dev', 'Added'), ev('j2', 'dev', 'Added'), ev('j3', 'dev', 'Added', '2026-12-10T09:00:00Z'),
      ev('j1', 'all', 'Added'), ev('j2', 'all', 'Added'), ev('j3', 'solo', 'Added'),
      ev('l1', 'old', 'Removed'), ev('l2', 'old', 'Removed'),
    ]],
    [OTHERS_SQL, ([, ids]) => [{ others: 1000 - ids.length, rootId: 'root-1' }]],
    [OTHERS_CHANGED_SQL, ([, , , eventType]) => (eventType === 'Added' ? [{ resourceId: 'all', people: 990 }, { resourceId: 'dev', people: 5 }] : [])],
    [HOLDING_SQL, ([ids]) => (ids.includes('j1') ? [{ identityId: 'j1', resourceId: 'dev' }, { identityId: 'j2', resourceId: 'dev' }, { identityId: 'j1', resourceId: 'all' }] : [{ identityId: 'l2', resourceId: 'old' }])],
    [RESOURCES_SQL, [{ id: 'dev', displayName: 'SG-Dev', resourceType: 'Group', deleted: false, systemName: 'Entra ID' }, { id: 'all', displayName: 'SG-All', resourceType: 'Group', deleted: false, systemName: null }]],
    ...Object.entries(over),
  ]);
}

describe('loadMovers', () => {
  it('reads read-only under the timeout, the stints since the look-back, and one log start', async () => {
    const { client, db } = fakeDb(scene());
    await loadMovers(db, ctx, {}, TODAY);
    expect(client.query.mock.calls.map(c => c[0]).slice(0, 2)).toEqual(['BEGIN READ ONLY', `SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`]);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
    expect(calls(client, MOVERS_SQL)).toEqual([['ctx-1', PERSON_MANAGER_HIERARCHY_ALGORITHM, '2025-12-16']]);
    expect(calls(client, LOG_SINCE_SQL)).toHaveLength(1);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('reads the events of the measured movers once, from the earliest move to the end of the latest window', async () => {
    const { client, db } = fakeDb(scene());
    await loadMovers(db, ctx, { days: '60' }, TODAY);
    // "past" left on 10 Jan: 60 days later is long before the log starts, so it is not read.
    expect(calls(client, EVENTS_SQL)).toEqual([[['j1', 'j2', 'j3', 'l1', 'l2'], '2026-11-02', '2027-01-01']]);
  });

  it('what the joiners gained: numbers against the others, the typical delay, who does not hold it now', async () => {
    const { client, db } = fakeDb(scene());
    const out = await loadMovers(db, ctx, {}, TODAY);
    expect(out.joiners).toMatchObject({ total: 3, measured: 3, truncated: false });
    expect(out.joiners.people.map(p => p.identityId)).toEqual(['j1', 'j2', 'j3']);
    expect(out.gained).toMatchObject({ total: 2, truncated: false, others: 997 });
    expect(out.gained.patterns).toEqual([
      { resourceId: 'dev', displayName: 'SG-Dev', resourceType: 'Group', system: 'Entra ID', deleted: false,
        changed: 3, of: 3, otherChanged: 5, others: 997, share: 1, otherShare: 0.005, lift: 199.4, strength: 0.427, level: 'moderate', medianDays: 37,
        exceptions: [{ identityId: 'j3', displayName: 'P j3' }], exceptionsTotal: 1 },
      { resourceId: 'all', displayName: 'SG-All', resourceType: 'Group', system: null, deleted: false,
        changed: 2, of: 3, otherChanged: 990, others: 997, share: 0.667, otherShare: 0.993, lift: 0.7, strength: 0, level: 'weak', medianDays: 37,
        exceptions: [{ identityId: 'j2', displayName: 'P j2' }, { identityId: 'j3', displayName: 'P j3' }], exceptionsTotal: 2 },
    ]);
    // "solo" was gained by one joiner only: not compared, not looked up.
    expect(calls(client, OTHERS_CHANGED_SQL)[0]).toEqual(['ctx-1', ['j1', 'j2', 'j3'], ['dev', 'all'], 'Added', '2026-11-02', '2027-01-31']);
    expect(calls(client, HOLDING_SQL)[0]).toEqual([['j1', 'j2', 'j3'], ['dev', 'all']]);
  });

  it('what the leavers lost, and who still holds it; a resource we do not hold is named by its id and marked deleted', async () => {
    const { client, db } = fakeDb(scene());
    const out = await loadMovers(db, ctx, {}, TODAY);
    expect(out.leavers).toMatchObject({ total: 3, measured: 2 });
    expect(out.lost).toMatchObject({ total: 1, others: 998 });
    expect(out.lost.patterns).toEqual([
      { resourceId: 'old', displayName: 'old', resourceType: null, system: null, deleted: true,
        changed: 2, of: 2, otherChanged: 0, others: 998, share: 1, otherShare: 0, lift: null, strength: 0.339, level: 'moderate', medianDays: 37,
        exceptions: [{ identityId: 'l2', displayName: 'P l2' }], exceptionsTotal: 1 },
    ]);
    expect(calls(client, OTHERS_CHANGED_SQL)[1]).toEqual(['ctx-1', ['l1', 'l2'], ['old'], 'Removed', '2026-11-02', '2027-01-31']);
    expect(calls(client, RESOURCES_SQL)).toEqual([[['dev', 'all', 'old']]]);
  });

  it('carries the window it used, the root and the counterpart', async () => {
    const { db } = fakeDb(scene());
    const out = await loadMovers(db, ctx, { days: '45', since: '100' }, TODAY);
    expect(out.window).toEqual({ days: 45, since: 100, logSince: '2026-12-09T10:39:23.102Z' });
    expect(out.rootId).toBe('root-1');
    expect(out.other).toBeNull();
  });

  it('limit cuts the patterns after scoring and says so', async () => {
    const { db } = fakeDb(scene());
    const out = await loadMovers(db, ctx, { limit: '1' }, TODAY);
    expect(out.gained.patterns.map(p => p.resourceId)).toEqual(['dev']);
    expect(out.gained).toMatchObject({ total: 2, truncated: true });
    expect(out.lost).toMatchObject({ total: 1, truncated: false });
  });

  it('a counterpart nobody came from: movers are listed as none and nothing else is read', async () => {
    const other = '11111111-2222-3333-4444-555555555555';
    const { client, db } = fakeDb(scene());
    const out = await loadMovers(db, ctx, { other }, TODAY);
    expect(out).toMatchObject({
      other, rootId: null, joiners: { total: 0, measured: 0, people: [] }, leavers: { total: 0, measured: 0, people: [] },
      gained: { total: 0, truncated: false, others: 0, patterns: [] }, lost: { total: 0, truncated: false, others: 0, patterns: [] },
    });
    for (const sql of [EVENTS_SQL, OTHERS_SQL, OTHERS_CHANGED_SQL, HOLDING_SQL, RESOURCES_SQL]) expect(calls(client, sql)).toEqual([]);
  });

  it('without a log nobody is measured: the movers are still listed', async () => {
    const { client, db } = fakeDb(scene({ [LOG_SINCE_SQL]: [{ logSince: null }] }));
    const out = await loadMovers(db, ctx, {}, TODAY);
    expect(out.window.logSince).toBeNull();
    expect(out.joiners).toMatchObject({ total: 3, measured: 0 });
    expect(out.gained.patterns).toEqual([]);
    expect(calls(client, EVENTS_SQL)).toEqual([]);
  });

  it('movers without a shared change: the others are counted, nothing is compared', async () => {
    const { client, db } = fakeDb(scene({ [EVENTS_SQL]: [ev('j1', 'solo', 'Added')] }));
    const out = await loadMovers(db, ctx, {}, TODAY);
    expect(out.gained).toEqual({ total: 0, truncated: false, others: 997, patterns: [] });
    expect(out.rootId).toBe('root-1');
    expect(calls(client, OTHERS_CHANGED_SQL)).toEqual([]);
    expect(calls(client, RESOURCES_SQL)).toEqual([]);
  });

  it('refuses a counterpart that is no id before touching the database', async () => {
    const { client, db } = fakeDb(scene());
    expect(await loadMovers(db, ctx, { other: 'sales' }, TODAY)).toEqual({ error: 'other must be a context id' });
    expect(client.query).not.toHaveBeenCalled();
  });

  it('uses today (UTC) when no day is given', async () => {
    const { client, db } = fakeDb(scene());
    await loadMovers(db, ctx, { since: '1' });
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    expect(calls(client, MOVERS_SQL)[0][2]).toBe(yesterday);
  });

  it('rolls back and passes a failed read on', async () => {
    const { client, db } = fakeDb(scene());
    client.query.mockImplementation(async (sql) => { if (sql === MOVERS_SQL) throw new Error('boom'); return { rows: [] }; });
    await expect(loadMovers(db, ctx, {}, TODAY)).rejects.toThrow('boom');
    expect(client.query.mock.calls.at(-1)[0]).toBe('ROLLBACK');
  });

  it('compares at most 500 resources per direction', () => {
    expect(CANDIDATE_LIMIT).toBe(500);
  });
});

describe('the statements', () => {
  it('the movers read builds on the shared stints and looks both ways along the record', () => {
    expect(MOVERS_SQL).toContain('stints AS (');
    expect(MOVERS_SQL).toMatch(/e\."validTo" <= s\."from"\s+ORDER BY e\."validFrom" DESC/);
    expect(MOVERS_SQL).toMatch(/e\."validFrom" >= s\."to"\s+ORDER BY e\."validFrom"\s+LIMIT 1/);
    expect(MOVERS_SQL).toContain(`WHERE s."from" >= $3::date OR (NOT s."open" AND s."to" >= $3::date)`);
  });

  it('events and the others\' changes include the whole last day', () => {
    expect(EVENTS_SQL).toContain(`e."occurredAt" >= $2::date AND e."occurredAt" < ($3::date + 1)`);
    expect(OTHERS_CHANGED_SQL).toContain(`e."occurredAt" >= $5::date AND e."occurredAt" < ($6::date + 1)`);
  });

  it('the others are the persons of the tree who are not among the movers', () => {
    expect(OTHERS_SQL).toContain(`cm."memberType" = 'Identity' AND cm."memberId" <> ALL($2::uuid[])`);
    expect(OTHERS_CHANGED_SQL).toContain('im."identityId" IN (SELECT id FROM population)');
  });

  it('holding now is effective access: direct or through a group, not removed', () => {
    expect(HOLDING_SQL).toContain(`ra."deletedAt" IS NULL AND ra."assignmentType" IN ('Direct','Indirect')`);
  });
});
