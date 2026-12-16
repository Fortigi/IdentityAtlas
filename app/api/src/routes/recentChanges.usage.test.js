// Usage on the timeline routes: only when asked for, only where it belongs, never
// for a context owner, and never mixed into the change counts.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter, mountRouterAs } from '../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

vi.mock('../db/connection.js');
import { query, queryOne } from '../db/connection.js';

const { default: router } = await import('./recentChanges.js');
const app = mountRouter(router);
const ownerApp = mountRouterAs(router, () => ({ oid: 'o1', contextOwner: { contextIds: ['c1'] } }));

const ID = '11111111-1111-1111-1111-111111111111';
const CHANGE_AT = '2026-12-10T09:00:00.000Z';
const USAGE_AT = '2026-12-14T10:15:00.000Z';

const historyRow = { tableName: 'Principals', operation: 'I', changedAt: CHANGE_AT, rowData: { id: ID }, prevData: null };
const usageRow = {
  principalId: ID, principalName: 'Tessa Jacobs', actorRef: null, resourceId: 'r1', resourceName: 'Invoices',
  resourceType: 'Folder', activityType: 'Read', outcome: 'Success', observationKind: 'Events',
  lastObservedAt: USAGE_AT, eventCount: 3, below: false,
};

const isUsage = (sql) => /"ActivityObservations"/.test(sql);
const isHistory = (sql) => /FROM "_history"/.test(sql);

function serve({ history = [historyRow], usage = [usageRow], usageFails = false } = {}) {
  query.mockImplementation(async (sql) => {
    if (isUsage(sql)) { if (usageFails) throw new Error('boom'); return { rows: usage }; }
    if (isHistory(sql)) return { rows: history };
    return { rows: [] };
  });
}
const usageCalls = () => query.mock.calls.filter(([sql]) => isUsage(sql));

beforeEach(() => { query.mockReset(); queryOne.mockReset(); queryOne.mockResolvedValue(null); serve(); });

describe('timeline without usage (the default)', () => {
  it('does not read observations and says usage is off', async () => {
    const res = await request(app).get(`/api/user/${ID}/timeline`);
    expect(res.status).toBe(200);
    expect(res.body.usage).toBe(false);
    expect(res.body.events.map(e => e.eventKind)).toEqual(['attribute']);
    expect(usageCalls()).toEqual([]);
  });

  it('treats anything but usage=1 as off', async () => {
    const res = await request(app).get(`/api/user/${ID}/timeline?usage=true`);
    expect(res.body.usage).toBe(false);
    expect(usageCalls()).toEqual([]);
  });
});

describe('timeline with usage', () => {
  it('adds the usage events, newest first, without counting them as changes', async () => {
    const res = await request(app).get(`/api/user/${ID}/timeline?usage=1&sinceDays=45`);
    expect(res.body.usage).toBe(true);
    expect(res.body.events.map(e => [e.eventKind, e.at])).toEqual([['usage', USAGE_AT], ['attribute', CHANGE_AT]]);
    expect(res.body.events[0]).toMatchObject({ operation: 'used', summary: 'Read: Invoices', counterpartyId: 'r1' });
    expect(res.body).toMatchObject({ addedCount: 1, removedCount: 0, changedCount: 0 });
    expect(usageCalls()[0][1].slice(0, 2)).toEqual([ID, 45]);
  });

  it('does not let usage push changes past the limit', async () => {
    serve({ usage: [usageRow, { ...usageRow, activityType: 'Write' }] });
    const res = await request(app).get(`/api/user/${ID}/timeline?usage=1&limit=1`);
    expect(res.body.events.map(e => e.eventKind)).toEqual(['usage', 'usage', 'attribute']);
  });

  it('reads a resource from the resource side', async () => {
    serve({ history: [] });
    const res = await request(app).get(`/api/resources/${ID}/timeline?usage=1`);
    expect(res.body.events.map(e => e.summary)).toEqual(['Tessa Jacobs read']);
    expect(usageCalls()[0][0]).toMatch(/WITH RECURSIVE/);
  });

  it('keeps the changes when reading usage fails', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    serve({ usageFails: true });
    const res = await request(app).get(`/api/user/${ID}/timeline?usage=1`);
    expect(res.status).toBe(200);
    expect(res.body.events.map(e => e.eventKind)).toEqual(['attribute']);
    expect(quiet).toHaveBeenCalledWith('user timeline usage failed:', 'boom');
    quiet.mockRestore();
  });

  it('leaves the timeline as it was when there is no usage', async () => {
    serve({ usage: [] });
    const res = await request(app).get(`/api/user/${ID}/timeline?usage=1`);
    expect(res.body.usage).toBe(true);
    expect(res.body.events.map(e => e.eventKind)).toEqual(['attribute']);
  });
});

describe('who and where usage is refused', () => {
  it('never gives usage to a context owner', async () => {
    const res = await request(ownerApp).get(`/api/user/${ID}/timeline?usage=1`);
    expect(res.status).toBe(200);
    expect(res.body.usage).toBe(false);
    expect(res.body.events.map(e => e.eventKind)).toEqual(['attribute']);
    expect(usageCalls()).toEqual([]);
  });

  it('does not add usage to a timeline that cannot carry it', async () => {
    for (const base of ['identities', 'access-package']) {
      const res = await request(app).get(`/api/${base}/${ID}/timeline?usage=1`);
      expect(res.body.usage).toBe(false);
    }
    expect(usageCalls()).toEqual([]);
  });
});
