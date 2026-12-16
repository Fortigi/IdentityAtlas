// GET /api/contexts/:id/members?columns= — the picked fields and linked items
// come back under row.columns for an analyst, and are not read at all for a
// context owner.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouterAs } from '../../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';
vi.mock('../../db/connection.js');
import { query, queryOne } from '../../db/connection.js';
vi.mock('../../config/authConfig.js', () => ({ isAuthEnabled: () => true }));
vi.mock('../../featureFlags.js', async (orig) => ({ ...(await orig()), orgKnowledgeEnabled: async () => false }));
vi.mock('../../db/columnCache.js', async (orig) => ({
  ...(await orig()),
  getPrincipalColumns: vi.fn(async () => [{ name: 'displayName' }, { name: 'companyName' }]),
}));
const { default: router } = await import('./read.js');

const CTX = 'dddddddd-0000-4000-8000-000000000002';
const analyst = { email: 'analyst@example.test', permissions: ['data.read'] };
const owner = { email: 'owner@example.test', contextOwner: { contextIds: new Set([CTX]) }, permissions: [] };
let caller = analyst;
const app = mountRouterAs(router, () => caller);
const columns = encodeURIComponent(JSON.stringify(['companyName', 'rel.manager']));

beforeEach(() => {
  caller = analyst;
  query.mockReset();
  queryOne.mockReset();
  queryOne.mockImplementation(async (sql) => (sql.includes('FROM "Contexts"')
    ? { targetType: 'Principal', contextCategory: 'OrganizationalUnit' }
    : { current: 1, overridden: 0 }));
});

describe('GET /contexts/:id/members?columns=', () => {
  it('selects the picked fields and answers them under row.columns', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada', _lc0: 'Contoso', _lc1: 1 }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members?columns=${columns}`);
    expect(res.status).toBe(200);
    const [sql] = query.mock.calls[0];
    expect(sql).toContain('m."companyName" AS "_lc0"');
    expect(sql).toContain('AS "_lc1"');
    expect(res.body.data[0].columns).toEqual({ companyName: 'Contoso', 'rel.manager': 1 });
    expect(res.body.data[0]).not.toHaveProperty('_lc0');
  });

  it('reads no extra columns for a context owner', async () => {
    caller = owner;
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada' }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members?columns=${columns}`);
    expect(res.status).toBe(200);
    expect(query.mock.calls[0][0]).not.toContain('_lc');
    expect(res.body.data[0]).not.toHaveProperty('columns');
  });

  it('answers rows without columns when none are asked', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada' }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members`);
    expect(query.mock.calls[0][0]).not.toContain('_lc');
    expect(res.body.data[0]).not.toHaveProperty('columns');
  });
});
