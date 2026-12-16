import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

vi.mock('../db/connection.js');
vi.mock('../reports/registry.js', () => ({
  listAllReports: vi.fn(async () => [{ name: 'orphaned-accounts', displayName: 'Orphaned accounts', description: '' }]),
}));

const { query } = await import('../db/connection.js');
const { mountRouter } = await import('../../test-utils/routeTestKit.js');
const { default: router } = await import('./search.js');

const app = mountRouter(router);

beforeEach(() => {
  query.mockReset();
  vi.stubEnv('USE_SQL', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/search', () => {
  it('refuses a term under two characters', async () => {
    const res = await request(app).get('/api/search?q=a');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/two characters/);
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses a missing term', async () => {
    expect((await request(app).get('/api/search')).status).toBe(400);
  });

  it('answers 503 without SQL', async () => {
    vi.stubEnv('USE_SQL', 'false');
    expect((await request(app).get('/api/search?q=finance')).status).toBe(503);
  });

  it('answers every group with the trimmed term echoed back', async () => {
    query.mockResolvedValue({ rows: [] });
    const res = await request(app).get('/api/search?q=%20orphan%20');
    expect(res.status).toBe(200);
    expect(res.body.q).toBe('orphan');
    expect(res.body.people).toEqual({ total: 0, items: [] });
    expect(res.body.reports.items).toEqual([{ id: 'orphaned-accounts', displayName: 'Orphaned accounts', description: '' }]);
  });

  it('answers 500 without the database error', async () => {
    query.mockRejectedValue(new Error('relation "Secret" does not exist'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(app).get('/api/search?q=finance');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Search failed' });
    spy.mockRestore();
  });
});
