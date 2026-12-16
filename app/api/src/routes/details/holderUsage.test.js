// GET /api/resources/:id/holder-usage: validation, "nothing recorded", errors, and
// that a context owner may read it. The query is mocked (usage/holderUsage.test.js
// and the contract test own it).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

const EMPTY = { place: null, forPermission: false, holders: [], truncated: false, counts: { used: 0, notUsed: 0, notMeasured: 0 } };
const fetchHolderUsage = vi.fn();
vi.mock('../../usage/holderUsage.js', () => ({
  fetchHolderUsage: (...a) => fetchHolderUsage(...a),
  NO_HOLDER_USAGE: { place: null, forPermission: false, holders: [], truncated: false, counts: { used: 0, notUsed: 0, notMeasured: 0 } },
}));
vi.mock('./activityQueries.js', () => ({ fetchAccountActivity: vi.fn(), fetchResourceActivity: vi.fn() }));

const { default: router } = await import('./holderUsage.js');
const app = mountRouter(router);

const ID = '11111111-1111-1111-1111-111111111111';
const PATH = `/api/resources/${ID}/holder-usage`;

beforeEach(() => { fetchHolderUsage.mockReset(); });

describe('GET /resources/:id/holder-usage', () => {
  it('rejects a malformed id before querying', async () => {
    const res = await request(app).get('/api/resources/nope/holder-usage');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid ID format' });
    expect(fetchHolderUsage).not.toHaveBeenCalled();
  });

  it('returns what the query found, for the id in the path', async () => {
    const found = { ...EMPTY, place: { id: ID, displayName: 'Finance', resourceType: 'FileShare' }, truncated: true };
    fetchHolderUsage.mockResolvedValue(found);
    const res = await request(app).get(PATH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(found);
    expect(fetchHolderUsage).toHaveBeenCalledWith(ID);
  });

  it('reads a database without the usage tables as "nobody listed"', async () => {
    fetchHolderUsage.mockRejectedValue({ code: '42P01' });
    const res = await request(app).get(PATH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(EMPTY);
  });

  it('surfaces a real failure as a 500 without leaking the message', async () => {
    fetchHolderUsage.mockRejectedValue(new Error('password authentication failed for user "atlas"'));
    const res = await request(app).get(PATH);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch holder usage' });
  });
});
