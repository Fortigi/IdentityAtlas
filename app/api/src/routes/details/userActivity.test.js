// fetchPrincipalActivity: the query behind GET /api/user/:id/activity.
//
// The DB is mocked; contract tests own the real SQL. What is pinned here is what
// the route promises its page: account-level and per-app rows are fetched
// separately and bound to the principal, the source's separate timestamps come
// out of "activityDetail" under the names the page reads, and an app nobody
// crawled still lists, with a null name, never an empty string the page would
// render as a blank cell.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/connection.js');
import { query } from '../../db/connection.js';
import { fetchLastSignIn, fetchPrincipalActivity, toAggregate } from './userActivity.js';

const ID = '11111111-1111-1111-1111-111111111111';
const APP = '22222222-2222-2222-2222-222222222222';

// Route by SQL shape, not call order: the two queries run under Promise.all.
const isPerApp = (sql) => /GROUP BY ao\."resourceId"/.test(sql);
function stage({ aggregates = [], perApp = [] }) {
  query.mockImplementation((sql) => Promise.resolve({ rows: isPerApp(sql) ? perApp : aggregates }));
}

beforeEach(() => { query.mockReset(); });

describe('toAggregate', () => {
  it('lifts the three named timestamps out of the detail and keeps the rest as extra facts', () => {
    const row = toAggregate({
      systemId: 3, lastObservedAt: '2026-12-10T08:00:00Z', measuredAt: 'm',
      activityDetail: {
        source: 'servicePrincipalSignInActivities',
        lastSignInDateTime: '2026-12-01T00:00:00Z',
        lastNonInteractiveSignInDateTime: '2026-12-10T08:00:00Z',
        lastDelegatedClientSignInDateTime: '2026-11-05T00:00:00Z',
      },
    });
    expect(row).toEqual({
      activityType: 'SignIn', systemId: 3, measuredAt: 'm',
      lastSignInDateTime: '2026-12-01T00:00:00Z',
      lastNonInteractiveSignInDateTime: '2026-12-10T08:00:00Z',
      lastSuccessfulSignInDateTime: null,
      // `source` says where the row came from; it is not a fact about the account
      extendedAttributes: { lastDelegatedClientSignInDateTime: '2026-11-05T00:00:00Z' },
    });
  });

  it('parses a detail that arrives as text', () => {
    const row = toAggregate({
      lastObservedAt: 'x', measuredAt: 'm',
      activityDetail: '{"lastSuccessfulSignInDateTime":"2026-09-01T00:00:00Z"}',
    });
    expect(row.lastSuccessfulSignInDateTime).toBe('2026-09-01T00:00:00Z');
    // one named timestamp is enough: the row's own moment is not repeated as "interactive"
    expect(row.lastSignInDateTime).toBeNull();
    expect(row.extendedAttributes).toBeNull();
  });

  it.each([[null], [{}], [{ source: 'other' }], [{ note: 'from a log' }]])(
    'shows the row\'s own moment when the source sent no separate timestamps (%j)', (activityDetail) => {
      const row = toAggregate({ lastObservedAt: '2026-12-10T08:00:00Z', measuredAt: 'm', activityDetail });
      expect(row.lastSignInDateTime).toBe('2026-12-10T08:00:00Z');
      expect(row.lastNonInteractiveSignInDateTime).toBeNull();
    });

  it('keeps a missing moment null instead of undefined', () => {
    expect(toAggregate({ measuredAt: 'm' }).lastSignInDateTime).toBeNull();
  });
});

describe('fetchPrincipalActivity', () => {
  it('returns empty lists, not an error, for a principal with no activity', async () => {
    stage({});
    await expect(fetchPrincipalActivity(ID)).resolves.toEqual({ aggregates: [], perApp: [] });
  });

  it('binds the principal to both queries and splits them on whether there is a target', async () => {
    stage({});
    await fetchPrincipalActivity(ID);
    const calls = query.mock.calls;
    expect(calls).toHaveLength(2);
    const agg = calls.find(([sql]) => !isPerApp(sql));
    const app = calls.find(([sql]) => isPerApp(sql));
    expect(agg[1]).toEqual([ID]);
    expect(app[1]).toEqual([ID]);
    for (const [sql] of calls) expect(sql).toContain(`ao."activityType" = 'SignIn'`);
    expect(agg[0]).toContain('ao."resourceId" IS NULL');
    expect(agg[0]).toContain(`ao."outcome" = 'Success'`);
    expect(app[0]).toContain('ao."resourceId" IS NOT NULL');
  });

  it('tells a successful sign-in to an app from a failed one', async () => {
    stage({});
    await fetchPrincipalActivity(ID);
    const [sql] = query.mock.calls.find(([text]) => isPerApp(text));
    expect(sql).toMatch(/FILTER \(WHERE ao\."outcome" = 'Success'\) AS "lastSuccessfulSignInDateTime"/);
    expect(sql).toMatch(/FILTER \(WHERE ao\."outcome" = 'Failure'\) AS "lastFailedSignInDateTime"/);
  });

  it('maps every account-level row through toAggregate', async () => {
    stage({ aggregates: [
      { systemId: 1, lastObservedAt: 'a', measuredAt: 'm1', activityDetail: null },
      { systemId: 2, lastObservedAt: 'b', measuredAt: 'm2', activityDetail: { lastSignInDateTime: 'c' } },
    ] });
    const { aggregates } = await fetchPrincipalActivity(ID);
    expect(aggregates.map(a => [a.systemId, a.lastSignInDateTime, a.measuredAt]))
      .toEqual([[1, 'a', 'm1'], [2, 'c', 'm2']]);
  });

  it('keeps an uncrawled app with a null name rather than dropping or blanking it', async () => {
    stage({
      perApp: [
        { resourceId: APP, appDisplayName: 'Ticketing', lastSignInDateTime: 't1' },
        { resourceId: ID, appDisplayName: '', lastSignInDateTime: 't2' },
        { resourceId: ID, appDisplayName: null, lastSignInDateTime: 't3' },
      ],
    });
    const { perApp } = await fetchPrincipalActivity(ID);
    expect(perApp.map(p => [p.appDisplayName, p.lastSignInDateTime]))
      .toEqual([['Ticketing', 't1'], [null, 't2'], [null, 't3']]);
  });

  it('propagates a query failure so the route can decide what it means', async () => {
    query.mockRejectedValue(Object.assign(new Error('relation missing'), { code: '42P01' }));
    await expect(fetchPrincipalActivity(ID)).rejects.toMatchObject({ code: '42P01' });
  });
});

describe('fetchLastSignIn', () => {
  it('returns the newest sign-in and its measurement moment', async () => {
    query.mockResolvedValue({ rows: [{ lastActivityDateTime: 'when', measuredAt: 'm' }] });
    await expect(fetchLastSignIn(ID)).resolves.toEqual({ lastActivityDateTime: 'when', measuredAt: 'm' });
    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual([ID]);
    expect(sql).toContain('MAX(ao."lastObservedAt") AS "lastActivityDateTime"');
    expect(sql).toContain('ao."resourceId" IS NULL');
    expect(sql).toContain(`ao."outcome" = 'Success'`);
  });

  it.each([[[{ lastActivityDateTime: null, measuredAt: null }]], [[]]])(
    'is null when no sign-in is recorded (%j)', async (rows) => {
      query.mockResolvedValue({ rows });
      await expect(fetchLastSignIn(ID)).resolves.toBeNull();
    });

  it('is null on a database without the activity tables', async () => {
    query.mockRejectedValue({ code: '42P01' });
    await expect(fetchLastSignIn(ID)).resolves.toBeNull();
  });

  it('propagates any other failure', async () => {
    query.mockRejectedValue(new Error('boom'));
    await expect(fetchLastSignIn(ID)).rejects.toThrow('boom');
  });
});
