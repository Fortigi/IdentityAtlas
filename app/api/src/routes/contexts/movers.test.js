// Route tests for GET /contexts/:id/movers. The read is mocked; its SQL runs
// against PostgreSQL in contract-tests/contextMovers.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
vi.mock('../../contexts/movers.js', async (orig) => ({ ...(await orig()), loadMovers: vi.fn() }));
import * as db from '../../db/connection.js';
import { loadMovers } from '../../contexts/movers.js';
process.env.USE_SQL = 'true';

const { default: router } = await import('./movers.js');
const app = mountRouter(router);
const ID = '11111111-2222-3333-4444-555555555555';
const ROOT = '99999999-2222-3333-4444-555555555555';
const OTHER = '77777777-2222-3333-4444-555555555555';
const NAMES = { [ID]: 'Development', [ROOT]: 'Departments', [OTHER]: 'Platform' };
const side = { total: 0, measured: 0, truncated: false, people: [] };
const none = { total: 0, truncated: false, others: 0, patterns: [] };
const loaded = (over = {}) => ({
  rootId: ROOT, other: null, window: { days: 90, since: 365, logSince: '2026-12-09T10:39:23.102Z' },
  joiners: { ...side, total: 9 }, leavers: side, gained: { ...none, others: 1466 }, lost: none, ...over,
});

beforeEach(() => { db.queryOne.mockReset(); loadMovers.mockReset(); });
const unit = (targetType = 'Identity', missing = []) => db.queryOne.mockImplementation(async (_sql, [id]) => (
  missing.includes(id) ? null : { id, displayName: NAMES[id], targetType }));

describe('GET /api/contexts/:id/movers', () => {
  it('the context, the tree it is compared within, and what the read found — ids of the read are not repeated', async () => {
    unit();
    loadMovers.mockResolvedValue(loaded());
    const res = await request(app).get(`/api/contexts/${ID}/movers?days=30`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      context: { id: ID, displayName: 'Development' }, tree: { id: ROOT, displayName: 'Departments' }, other: null,
      window: { days: 90, since: 365, logSince: '2026-12-09T10:39:23.102Z' },
      joiners: { ...side, total: 9 }, leavers: side, gained: { ...none, others: 1466 }, lost: none,
    });
    expect(loadMovers.mock.calls[0][1]).toMatchObject({ id: ID });
    expect(loadMovers.mock.calls[0][2]).toEqual({ days: '30' });
  });

  it('names the counterpart; no tree when nothing was compared', async () => {
    unit();
    loadMovers.mockResolvedValue(loaded({ other: OTHER, rootId: null }));
    const res = await request(app).get(`/api/contexts/${ID}/movers?other=${OTHER}`);
    expect(res.body).toMatchObject({ tree: null, other: { id: OTHER, displayName: 'Platform' } });
  });

  it('404 when the counterpart does not exist', async () => {
    unit('Identity', [OTHER]);
    loadMovers.mockResolvedValue(loaded({ other: OTHER }));
    const res = await request(app).get(`/api/contexts/${ID}/movers?other=${OTHER}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'The other context was not found' });
  });

  it('400 with the read\'s own words for a query it refuses', async () => {
    unit();
    loadMovers.mockResolvedValue({ error: 'other must be a context id' });
    const res = await request(app).get(`/api/contexts/${ID}/movers?other=sales`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'other must be a context id' });
  });

  it('400 for an id that is not a uuid and for a context that is not of persons; 404 for none', async () => {
    expect((await request(app).get('/api/contexts/nope/movers')).status).toBe(400);
    expect(db.queryOne).not.toHaveBeenCalled();
    unit('Principal');
    const res = await request(app).get(`/api/contexts/${ID}/movers`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Movers are for a context of persons.' });
    unit('Identity', [ID]);
    expect((await request(app).get(`/api/contexts/${ID}/movers`)).status).toBe(404);
    expect(loadMovers).not.toHaveBeenCalled();
  });

  it('503 with what to do when the read ran into the statement timeout; 500 without detail otherwise', async () => {
    unit();
    loadMovers.mockRejectedValueOnce(Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }));
    const slow = await request(app).get(`/api/contexts/${ID}/movers`);
    expect(slow.status).toBe(503);
    expect(slow.body.error).toMatch(/took too long/);
    loadMovers.mockRejectedValueOnce(new Error('secret table detail'));
    const broken = await request(app).get(`/api/contexts/${ID}/movers`);
    expect(broken.status).toBe(500);
    expect(broken.body).toEqual({ error: 'Failed to load the movers' });
  });
});
