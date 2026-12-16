// Who holds access at a place and whether they use it: which place a page is about,
// one entry per account and permission, the unused first, and the cut-off.
// The statement itself runs on PostgreSQL in contract-tests/holderUsage.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db/connection.js');
import { query } from '../db/connection.js';
import { HOLDER_LIMIT, NO_HOLDER_USAGE, fetchHolderUsage, holderRows, holderUsageSql, viewedSql } from './holderUsage.js';

const SEEN = '2026-12-14T10:15:00.000Z';
const COVERED = '2026-12-01T00:00:00.000Z';
const FOLDER = { id: 'folder-1', displayName: 'Invoices', resourceType: 'Folder', placeId: null, placeName: null, placeType: null };

const row = (principalId, grantId, activityType, over = {}) => ({
  principalId, displayName: `name of ${principalId}`, principalType: 'User',
  grantId, grantName: `grant ${grantId}`, grantType: 'NtfsPermission',
  setOnId: null, setOnName: null, direct: false,
  activityType, lastSeen: null, events: null, coveredFrom: null, ...over,
});

beforeEach(() => { query.mockReset(); });

describe('holderRows', () => {
  it('makes one entry per account and permission, with the answer over all the kinds it allows', () => {
    const out = holderRows([
      row('p1', 'g1', 'Read', { lastSeen: SEEN, events: 2, direct: true, setOnId: 'share', setOnName: 'Finance' }),
      row('p1', 'g1', 'Write', { coveredFrom: COVERED, direct: true, setOnId: 'share', setOnName: 'Finance' }),
    ]);
    expect(out.holders).toEqual([{
      principalId: 'p1', displayName: 'name of p1', principalType: 'User',
      grantId: 'g1', grantName: 'grant g1', grantType: 'NtfsPermission',
      setOnId: 'share', setOnName: 'Finance', direct: true,
      usage: { status: 'used', lastSeen: SEEN, events: 2, usedTypes: ['Read'], idleTypes: ['Write'], since: COVERED, unmeasuredTypes: [] },
    }]);
  });

  it('keeps two permissions of one account apart, and two accounts on one permission', () => {
    const out = holderRows([
      row('p1', 'g1', 'Read', { lastSeen: SEEN }),
      row('p1', 'g2', 'Read', { coveredFrom: COVERED }),
      row('p2', 'g1', 'Read'),
    ]);
    expect(out.holders.map(h => [h.principalId, h.grantId, h.usage.status])).toEqual([
      ['p1', 'g2', 'notUsed'], ['p2', 'g1', 'notMeasured'], ['p1', 'g1', 'used'],
    ]);
    expect(out.counts).toEqual({ used: 1, notUsed: 1, notMeasured: 1 });
  });

  it('lists the unused first, then the unmeasured, then the used; by name, then permission, inside each', () => {
    const out = holderRows([
      row('a', 'g1', 'Read', { lastSeen: SEEN, displayName: 'Anna' }),
      row('b', 'g2', 'Read', { coveredFrom: COVERED, displayName: 'Zoe', grantName: 'B' }),
      row('b', 'g1', 'Read', { coveredFrom: COVERED, displayName: 'Zoe', grantName: 'A' }),
      row('c', 'g1', 'Read', { coveredFrom: COVERED, displayName: 'Bob' }),
      row('d', 'g1', 'Read', { displayName: null }),
    ]);
    expect(out.holders.map(h => `${h.displayName}/${h.grantName}`)).toEqual([
      'Bob/grant g1', 'Zoe/A', 'Zoe/B', 'null/grant g1', 'Anna/grant g1',
    ]);
  });

  it('reads a missing "set on" as the place itself and anything but true as not direct', () => {
    const [h] = holderRows([row('p1', 'g1', 'Read', { setOnId: undefined, setOnName: undefined, direct: null })]).holders;
    expect(h).toMatchObject({ setOnId: null, setOnName: null, direct: false });
  });

  it('cuts at the limit by pairs, not by rows, and says so', () => {
    const rows = [
      row('p1', 'g1', 'Read'), row('p1', 'g1', 'Write'),
      row('p2', 'g1', 'Read'), row('p2', 'g1', 'Write'),
      row('p3', 'g1', 'Read'),
    ];
    const cut = holderRows(rows, 2);
    expect(cut.holders.map(h => h.principalId)).toEqual(['p1', 'p2']);
    expect(cut.holders[1].usage.unmeasuredTypes).toEqual(['Read', 'Write']);
    expect(cut.truncated).toBe(true);
    expect(cut.counts).toEqual({ used: 0, notUsed: 0, notMeasured: 2 });
    expect(holderRows(rows, 3).truncated).toBe(false);
  });

  it('is empty for no rows, with every count at zero', () => {
    expect(holderRows([])).toEqual({ holders: [], counts: { used: 0, notUsed: 0, notMeasured: 0 }, truncated: false });
    expect(NO_HOLDER_USAGE.counts).toEqual({ used: 0, notUsed: 0, notMeasured: 0 });
  });
});

describe('fetchHolderUsage', () => {
  it('answers "nobody" for a resource that does not exist, without the second query', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    expect(await fetchHolderUsage('gone')).toBe(NO_HOLDER_USAGE);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(viewedSql(), ['gone']);
  });

  it('asks about the resource itself when it is a place: every permission that applies', async () => {
    query.mockResolvedValueOnce({ rows: [FOLDER] }).mockResolvedValueOnce({ rows: [row('p1', 'g1', 'Read', { coveredFrom: COVERED })] });
    const out = await fetchHolderUsage('folder-1');
    expect(query).toHaveBeenLastCalledWith(holderUsageSql(), ['folder-1', null, HOLDER_LIMIT + 1]);
    expect(out.place).toEqual({ id: 'folder-1', displayName: 'Invoices', resourceType: 'Folder' });
    expect(out.forPermission).toBe(false);
    expect(out.holders).toHaveLength(1);
    expect(out.counts.notUsed).toBe(1);
    expect(out.truncated).toBe(false);
  });

  it('asks about the place a permission is set on, for that permission only', async () => {
    const permission = { id: 'perm-1', displayName: 'Modify', resourceType: 'NtfsPermission', placeId: 'share-1', placeName: 'Finance', placeType: 'FileShare' };
    query.mockResolvedValueOnce({ rows: [permission] }).mockResolvedValueOnce({ rows: [] });
    const out = await fetchHolderUsage('perm-1');
    expect(query).toHaveBeenLastCalledWith(holderUsageSql(), ['share-1', 'perm-1', HOLDER_LIMIT + 1]);
    expect(out).toEqual({
      place: { id: 'share-1', displayName: 'Finance', resourceType: 'FileShare' }, forPermission: true,
      holders: [], counts: { used: 0, notUsed: 0, notMeasured: 0 }, truncated: false,
    });
  });

  it('propagates a query failure', async () => {
    query.mockRejectedValueOnce(new Error('boom'));
    await expect(fetchHolderUsage('x')).rejects.toThrow('boom');
  });
});

describe('the statement', () => {
  it('shows absence only from coverage that counted events and names the actor, as the account side does', () => {
    const sql = holderUsageSql();
    expect(sql.match(/ac\."observationKind" = 'Events' AND ac\."actorsKnown" IS TRUE/g)).toHaveLength(2);
  });

  it('counts only successful activity that is not a sign-in', () => {
    expect(holderUsageSql()).toContain(`ao."outcome" = 'Success' AND ao."activityType" <> 'SignIn'`);
  });
});
