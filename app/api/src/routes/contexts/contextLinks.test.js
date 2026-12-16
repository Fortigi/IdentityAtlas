// Route tests for GET /resources/:id/context-links. The read is mocked; its SQL
// runs against PostgreSQL in contract-tests/contextResourceLinks.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
vi.mock('../../contexts/contextLinks.js', async (orig) => ({ ...(await orig()), loadContextLinks: vi.fn() }));
import * as db from '../../db/connection.js';
import { loadContextLinks } from '../../contexts/contextLinks.js';
process.env.USE_SQL = 'true';

const { default: router } = await import('./contextLinks.js');
const app = mountRouter(router);
const ID = '11111111-2222-3333-4444-555555555555';
const RESOURCE = { id: ID, displayName: 'Service Desk L1', resourceType: 'Group' };
const LINK = { contextId: 'c1', displayName: 'Support', holders: 49, strength: 0.269, level: 'moderate', bestInTree: true };
const loaded = { holders: { persons: 49, accounts: 49 }, minShare: 0.1, minHolders: 3, total: 1, links: [LINK], truncated: false, candidatesTruncated: false };

beforeEach(() => { db.queryOne.mockReset(); loadContextLinks.mockReset(); });

describe('GET /api/resources/:id/context-links', () => {
  it('the resource, how many hold it and the links', async () => {
    db.queryOne.mockResolvedValue(RESOURCE);
    loadContextLinks.mockResolvedValue(loaded);
    const res = await request(app).get(`/api/resources/${ID}/context-links?limit=20&minShare=0.2`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ resource: RESOURCE, ...loaded });
    expect(db.queryOne.mock.calls[0][0]).toContain('"deletedAt" IS NULL');
    expect(db.queryOne.mock.calls[0][1]).toEqual([ID]);
    expect(loadContextLinks.mock.calls[0][1]).toBe(ID);
    expect(loadContextLinks.mock.calls[0][2]).toMatchObject({ limit: '20', minShare: '0.2' });
  });

  it('400 for an id that is not a uuid; 404 for a resource that is not there', async () => {
    expect((await request(app).get('/api/resources/nope/context-links')).status).toBe(400);
    expect(db.queryOne).not.toHaveBeenCalled();
    db.queryOne.mockResolvedValue(null);
    const res = await request(app).get(`/api/resources/${ID}/context-links`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Resource not found' });
    expect(loadContextLinks).not.toHaveBeenCalled();
  });

  it('503 when the comparison ran into the statement timeout; 500 without detail otherwise', async () => {
    db.queryOne.mockResolvedValue(RESOURCE);
    loadContextLinks.mockRejectedValueOnce(Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }));
    const slow = await request(app).get(`/api/resources/${ID}/context-links`);
    expect(slow.status).toBe(503);
    expect(slow.body.error).toMatch(/took too long/);
    loadContextLinks.mockRejectedValueOnce(new Error('secret table detail'));
    const broken = await request(app).get(`/api/resources/${ID}/context-links`);
    expect(broken.status).toBe(500);
    expect(broken.body).toEqual({ error: 'Failed to load the context links' });
  });
});
