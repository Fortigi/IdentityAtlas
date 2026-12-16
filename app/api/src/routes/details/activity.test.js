// The Activity tab's two endpoints: validation, "nothing recorded" and errors.
// The queries themselves are mocked (activityQueries.test.js and the contract
// test own them).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

const fetchAccountActivity = vi.fn();
const fetchResourceActivity = vi.fn();
vi.mock('./activityQueries.js', () => ({
  fetchAccountActivity: (...a) => fetchAccountActivity(...a),
  fetchResourceActivity: (...a) => fetchResourceActivity(...a),
}));

const { default: router } = await import('./activity.js');
const { entityEndpointFor } = await import('../../auth/ownerAccess/endpoints.js');
const app = mountRouter(router);

const ID = '11111111-1111-1111-1111-111111111111';
const CASES = [
  ['account', `/api/user/${ID}/activity/resources`, fetchAccountActivity, { resources: [], truncated: false }, 'Failed to fetch user activity'],
  ['resource', `/api/resources/${ID}/activity`, fetchResourceActivity, { actors: [], coverage: [], truncated: false }, 'Failed to fetch resource activity'],
];

beforeEach(() => { fetchAccountActivity.mockReset(); fetchResourceActivity.mockReset(); });

describe.each(CASES)('the %s activity endpoint', (_name, path, fetch, empty, failure) => {
  it('rejects a malformed id before querying', async () => {
    const res = await request(app).get(path.replace(ID, 'nope'));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid ID format' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns what the query found, for the id in the path', async () => {
    const found = { ...empty, truncated: true };
    fetch.mockResolvedValue(found);
    const res = await request(app).get(path);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(found);
    expect(fetch).toHaveBeenCalledWith(ID);
  });

  it('reads a database without the activity tables as "nothing recorded"', async () => {
    fetch.mockRejectedValue({ code: '42P01' });
    const res = await request(app).get(path);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(empty);
  });

  it('surfaces a real failure as a 500 without leaking the message', async () => {
    fetch.mockRejectedValue(new Error('password authentication failed for user "atlas"'));
    const res = await request(app).get(path);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: failure });
  });

  it('is not an endpoint a context owner may read', () => {
    // An owner sees whether a grant is used, never a colleague's activity. The
    // owner middleware refuses every detail path this lookup does not know.
    expect(entityEndpointFor(path)).toBeNull();
  });
});

describe('what a context owner may still read', () => {
  it('is the account\'s sign-ins, as before', () => {
    expect(entityEndpointFor(`/api/user/${ID}/activity`)).toMatchObject({ kind: 'principal', id: ID });
  });
});
