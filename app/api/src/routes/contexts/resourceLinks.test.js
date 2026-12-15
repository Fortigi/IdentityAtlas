// Route tests for GET /contexts/:id/resource-links. The read is mocked; its SQL
// runs against PostgreSQL in contract-tests/contextResourceLinks.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
vi.mock('../../contexts/resourceLinks.js', async (orig) => ({ ...(await orig()), loadResourceLinks: vi.fn() }));
import * as db from '../../db/connection.js';
import { loadResourceLinks } from '../../contexts/resourceLinks.js';
process.env.USE_SQL = 'true';

const { default: router } = await import('./resourceLinks.js');
const app = mountRouter(router);
const ID = '11111111-2222-3333-4444-555555555555';
const ROOT = '99999999-2222-3333-4444-555555555555';
const LINK = { resourceId: 'r1', displayName: 'DEP-SUP', holders: 142, otherHolders: 0, share: 1, otherShare: 0, lift: null, strength: 0.971, level: 'strong' };
const loaded = (over = {}) => ({ members: 142, others: 1333, rootId: ROOT, minShare: 0.1, minHolders: 15, total: 1, links: [LINK], truncated: false, candidatesTruncated: false, ...over });

beforeEach(() => { db.queryOne.mockReset(); loadResourceLinks.mockReset(); });
const unit = (targetType = 'Identity') => db.queryOne.mockImplementation(async (_sql, [id]) => (id === ID
  ? { id: ID, displayName: 'Support', targetType }
  : { id: ROOT, displayName: 'Departments' }));

describe('GET /api/contexts/:id/resource-links', () => {
  it('the context, the tree it is compared with, the sizes and the links — the root id itself is not repeated', async () => {
    unit();
    loadResourceLinks.mockResolvedValue(loaded());
    const res = await request(app).get(`/api/contexts/${ID}/resource-links?limit=20&minShare=0.2`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      context: { id: ID, displayName: 'Support', targetType: 'Identity' },
      tree: { id: ROOT, displayName: 'Departments' },
      members: 142, others: 1333, minShare: 0.1, minHolders: 15, total: 1, links: [LINK], truncated: false, candidatesTruncated: false,
    });
    expect(loadResourceLinks.mock.calls[0][1]).toMatchObject({ id: ID, targetType: 'Identity' });
    expect(loadResourceLinks.mock.calls[0][2]).toMatchObject({ limit: '20', minShare: '0.2' });
  });

  it('no tree when the read found no root (nothing to compare with)', async () => {
    unit('Principal');
    loadResourceLinks.mockResolvedValue(loaded({ rootId: null, links: [], total: 0, others: 9 }));
    const res = await request(app).get(`/api/contexts/${ID}/resource-links`);
    expect(res.body).toMatchObject({ tree: null, links: [], others: 9 });
    expect(db.queryOne).toHaveBeenCalledTimes(1);
  });

  it('400 for an id that is not a uuid and for a context whose members are not people; 404 for none', async () => {
    expect((await request(app).get('/api/contexts/nope/resource-links')).status).toBe(400);
    expect(db.queryOne).not.toHaveBeenCalled();
    unit('Resource');
    const res = await request(app).get(`/api/contexts/${ID}/resource-links`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Resource links are for a context of persons or accounts.' });
    db.queryOne.mockResolvedValue(null);
    expect((await request(app).get(`/api/contexts/${ID}/resource-links`)).status).toBe(404);
    expect(loadResourceLinks).not.toHaveBeenCalled();
  });

  it('503 with what to do when the comparison ran into the statement timeout; 500 without detail otherwise', async () => {
    unit();
    loadResourceLinks.mockRejectedValueOnce(Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }));
    const slow = await request(app).get(`/api/contexts/${ID}/resource-links`);
    expect(slow.status).toBe(503);
    expect(slow.body.error).toMatch(/took too long/);
    loadResourceLinks.mockRejectedValueOnce(new Error('secret table detail'));
    const broken = await request(app).get(`/api/contexts/${ID}/resource-links`);
    expect(broken.status).toBe(500);
    expect(broken.body).toEqual({ error: 'Failed to load the resource links' });
  });
});
