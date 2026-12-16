// Route tests for GET /contexts/:id/reevaluation. The read is mocked; its SQL
// runs against PostgreSQL in contract-tests/contextReevaluation.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
vi.mock('../../contexts/reevaluation.js', async (orig) => ({ ...(await orig()), loadReevaluation: vi.fn() }));
import * as db from '../../db/connection.js';
import { loadReevaluation } from '../../contexts/reevaluation.js';
process.env.USE_SQL = 'true';

const { default: router } = await import('./reevaluation.js');
const app = mountRouter(router);
const ID = '11111111-2222-3333-4444-555555555555';
const ROOT = '99999999-2222-3333-4444-555555555555';
const NAMES = { [ID]: 'IT', [ROOT]: 'Departments' };
const loaded = (over = {}) => ({
  rootId: ROOT, linked: 63, grace: 30, level: 'strong', since: '2026-11-16', former: { total: 12, inGrace: 0, considered: 12 },
  resources: 50, resourcesTruncated: false, explained: 255, total: 33, truncated: false, flags: [{ identityId: 'p1' }], ...over,
});

beforeEach(() => { db.queryOne.mockReset(); loadReevaluation.mockReset(); });
const unit = (targetType = 'Identity', missing = false) => db.queryOne.mockImplementation(async (_sql, [id]) => (
  missing ? null : { id, displayName: NAMES[id], targetType }));

describe('GET /api/contexts/:id/reevaluation', () => {
  it('the context, the tree its links were measured in, and what the read found — the root id is not repeated', async () => {
    unit();
    loadReevaluation.mockResolvedValue(loaded());
    const res = await request(app).get(`/api/contexts/${ID}/reevaluation?grace=60`);
    expect(res.status).toBe(200);
    const { rootId, ...rest } = loaded();
    expect(rootId).toBe(ROOT);
    expect(res.body).toEqual({ context: { id: ID, displayName: 'IT' }, tree: { id: ROOT, displayName: 'Departments' }, ...rest });
    expect(loadReevaluation.mock.calls[0][1]).toMatchObject({ id: ID, displayName: 'IT', targetType: 'Identity' });
    expect(loadReevaluation.mock.calls[0][2]).toEqual({ grace: '60' });
  });

  it('no tree when nothing was measured', async () => {
    unit();
    loadReevaluation.mockResolvedValue(loaded({ rootId: null, flags: [], total: 0 }));
    const res = await request(app).get(`/api/contexts/${ID}/reevaluation`);
    expect(res.body).toMatchObject({ tree: null, flags: [] });
    expect(db.queryOne).toHaveBeenCalledTimes(1);
  });

  it('400 with the read\'s own words for a query it refuses', async () => {
    unit();
    loadReevaluation.mockResolvedValue({ error: 'level must be strong or moderate' });
    const res = await request(app).get(`/api/contexts/${ID}/reevaluation?level=weak`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'level must be strong or moderate' });
  });

  it('400 for an id that is not a uuid and for a context that is not of persons; 404 for none', async () => {
    expect((await request(app).get('/api/contexts/nope/reevaluation')).status).toBe(400);
    expect(db.queryOne).not.toHaveBeenCalled();
    unit('Principal');
    const res = await request(app).get(`/api/contexts/${ID}/reevaluation`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Access to re-evaluate is for a context of persons.' });
    unit('Identity', true);
    expect((await request(app).get(`/api/contexts/${ID}/reevaluation`)).status).toBe(404);
    expect(loadReevaluation).not.toHaveBeenCalled();
  });

  it('503 with what to do when a read ran into the statement timeout; 500 without detail otherwise', async () => {
    unit();
    loadReevaluation.mockRejectedValueOnce(Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }));
    const slow = await request(app).get(`/api/contexts/${ID}/reevaluation`);
    expect(slow.status).toBe(503);
    expect(slow.body.error).toMatch(/took too long/);
    loadReevaluation.mockRejectedValueOnce(new Error('secret table detail'));
    const broken = await request(app).get(`/api/contexts/${ID}/reevaluation`);
    expect(broken.status).toBe(500);
    expect(broken.body).toEqual({ error: 'Failed to load the access to re-evaluate' });
  });
});
