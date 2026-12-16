// The two Home-page endpoints beside dashboard-stats: what needs attention, and
// the breakdown of what is loaded.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

vi.mock('../../db/connection.js');
const isAuthEnabledMock = vi.fn(() => false);
vi.mock('../../config/authConfig.js', () => ({
  isAuthEnabled: (...a) => isAuthEnabledMock(...a),
  getJwksClient: () => null,
  getTenantId: () => 't',
  getClientId: () => 'c',
  getRequiredRoles: () => null,
  getRolePermissions: () => ({}),
}));

const { query } = await import('../../db/connection.js');
const { mountRouter, mountRouterAs } = await import('../../../test-utils/routeTestKit.js');
const { default: router, BREAKDOWN_SQL } = await import('./dashboard.js');
const { CRAWLERS_SQL, WAITING_SQL } = await import('../../dashboard/attention.js');

const failedCrawler = { displayName: 'Entra ID', config: {}, lastFinishedStatus: 'failed', lastError: 'Graph said 403', lastFinishedAt: '2026-12-16T02:14:00Z' };

function stageAttention() {
  query.mockImplementation(async (sql) => {
    if (sql === CRAWLERS_SQL) return { rows: [failedCrawler] };
    if (sql === WAITING_SQL) return { rows: [{ count: 0 }] };
    return { rows: [] };
  });
}

beforeEach(() => {
  query.mockReset();
  isAuthEnabledMock.mockReturnValue(false);
  vi.stubEnv('USE_SQL', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/admin/dashboard-attention', () => {
  it('lists what failed, with the error text when auth is off (everyone is admin)', async () => {
    stageAttention();
    const res = await request(mountRouter(router)).get('/api/admin/dashboard-attention');
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([expect.objectContaining({ kind: 'crawler-failed', title: 'Entra ID failed', detail: 'Graph said 403' })]);
  });

  it('shows a reader that a crawler failed, but not its error text', async () => {
    isAuthEnabledMock.mockReturnValue(true);
    stageAttention();
    const app = mountRouterAs(router, () => ({ permissions: new Set(['data.read']) }));
    const res = await request(app).get('/api/admin/dashboard-attention');
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({ title: 'Entra ID failed', detail: null });
  });

  it('gives the error text to whoever may open crawler settings', async () => {
    isAuthEnabledMock.mockReturnValue(true);
    stageAttention();
    const app = mountRouterAs(router, () => ({ permissions: new Set(['admin.crawlers']) }));
    expect((await request(app).get('/api/admin/dashboard-attention')).body.items[0].detail).toBe('Graph said 403');
  });

  it('refuses a caller whose roles map to nothing', async () => {
    isAuthEnabledMock.mockReturnValue(true);
    const app = mountRouterAs(router, () => ({ permissions: new Set() }));
    expect((await request(app).get('/api/admin/dashboard-attention')).status).toBe(403);
  });

  it('is an empty list without SQL', async () => {
    vi.stubEnv('USE_SQL', 'false');
    expect((await request(mountRouter(router)).get('/api/admin/dashboard-attention')).body).toEqual({ items: [] });
  });

  it('answers 500 when a query fails', async () => {
    query.mockRejectedValue(new Error('boom'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(mountRouter(router)).get('/api/admin/dashboard-attention');
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Failed to check what needs attention');
    spy.mockRestore();
  });
});

describe('GET /api/admin/dashboard-breakdown', () => {
  it('answers the kinds and the snapshot of a week ago', async () => {
    query.mockImplementation(async (sql) => {
      if (sql === BREAKDOWN_SQL.resourceKinds) return { rows: [{ kind: 'Group', count: 10 }] };
      if (sql === BREAKDOWN_SQL.accountKinds) return { rows: [{ kind: 'User', count: 7 }] };
      if (sql === BREAKDOWN_SQL.weekAgo) return { rows: [{ date: '2026-12-09', principals: 5 }] };
      return { rows: [] };
    });
    const res = await request(mountRouter(router)).get('/api/admin/dashboard-breakdown');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      resourceKinds: [{ kind: 'Group', count: 10 }],
      accountKinds: [{ kind: 'User', count: 7 }],
      weekAgo: { date: '2026-12-09', principals: 5 },
    });
  });

  it('answers a null week-ago snapshot on a young install', async () => {
    query.mockResolvedValue({ rows: [] });
    expect((await request(mountRouter(router)).get('/api/admin/dashboard-breakdown')).body.weekAgo).toBeNull();
  });

  it('counts current rows only and leaves business roles to their own tile', () => {
    expect(BREAKDOWN_SQL.resourceKinds).toContain('"deletedAt" IS NULL');
    expect(BREAKDOWN_SQL.resourceKinds).toContain(`"resourceType" <> 'BusinessRole'`);
    expect(BREAKDOWN_SQL.accountKinds).toContain('"deletedAt" IS NULL');
    expect(BREAKDOWN_SQL.weekAgo).toContain('CURRENT_DATE - 7');
  });

  it('answers 503 without SQL and 500 on a failed query', async () => {
    vi.stubEnv('USE_SQL', 'false');
    expect((await request(mountRouter(router)).get('/api/admin/dashboard-breakdown')).status).toBe(503);
    vi.stubEnv('USE_SQL', 'true');
    query.mockRejectedValue(new Error('boom'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await request(mountRouter(router)).get('/api/admin/dashboard-breakdown')).status).toBe(500);
    spy.mockRestore();
  });
});
