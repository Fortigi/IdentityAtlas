// Unit tests for routes/crawlers.js — admin CRUD validation/list and self-service
// auth + validation. DB + crawler helpers mocked. (crawlers.test.js covers the
// create/delete pairing; crawlers.selfservice.authz.test.js covers 403 worker gates.)

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { mountRouter } from '../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

let nextResult = { recordset: [], rowsAffected: [0] };
// Normalize a staged result to the dual .rows/.recordset shape so a handler
// reading pg-native .rows/.rowCount works regardless of how the test staged it.
const P = (v) => { const rows = v.rows ?? v.recordset ?? []; const rowCount = v.rowCount ?? v.rowsAffected?.[0] ?? rows.length; return { ...v, rows, recordset: rows, rowCount, rowsAffected: [rowCount] }; };
// pool.query(text, params) — the native-pg surface the migrated handlers use.
// Defaults to P(nextResult); a test can stage per-call results via mockResolvedValueOnce.
const poolQuery = vi.fn();
const mockPool = {
  request() { const r = { input() { return r; }, query: (...a) => poolQuery(...a) }; return r; },
  query: (...a) => poolQuery(...a),
};
const query = vi.fn();
vi.mock('../db/connection.js', () => ({ getPool: async () => mockPool, query: (...a) => query(...a), queryOne: vi.fn() }));
vi.mock('../middleware/auth.js', () => ({ requirePermission: () => (_q, _s, next) => next() }));
vi.mock('../secrets/crawlerSecrets.js', () => ({ injectJobSecret: vi.fn(async (j) => j.config), deleteJobSecrets: vi.fn(async () => {}) }));
vi.mock('../crawlerManifests.js', () => ({ getPushModeType: vi.fn(() => null) }));
vi.mock('../postCrawlJobs.js', () => ({ runPostCrawlJobs: vi.fn(async () => {}) }));
vi.mock('../middleware/crawlerAuth.js', () => ({ crawlerHasPermission: vi.fn(() => true), crawlerHasSystemAccess: vi.fn(() => true) }));

const { adminCrawlersRouter, selfServiceCrawlersRouter } = await import('./crawlers.js');
const crawlerSecrets = await import('../secrets/crawlerSecrets.js');
const adminApp = mountRouter(adminCrawlersRouter);

// Self-service requests carry a crawler identity (set by the API-key middleware
// in production). Inject one so we can reach the handler validation.
function crawlerApp(crawler) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (crawler) req.crawler = crawler; next(); });
  app.use('/api', selfServiceCrawlersRouter);
  return request(app);
}
const WORKER = { id: 1, systemIds: [1], permissions: ['admin'] };

beforeEach(() => {
  nextResult = { recordset: [], rowsAffected: [0] };
  poolQuery.mockReset();
  poolQuery.mockImplementation(() => Promise.resolve(P(nextResult)));
  query.mockReset();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

describe('admin crawlers', () => {
  it('GET /admin/crawlers returns 200 list', async () => {
    const res = await request(adminApp).get('/api/admin/crawlers');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
  it('POST 400 when displayName is missing', async () => {
    expect((await request(adminApp).post('/api/admin/crawlers').send({})).status).toBe(400);
  });
  it('PATCH/:id 400 on a non-integer id', async () => {
    expect((await request(adminApp).patch('/api/admin/crawlers/abc').send({})).status).toBe(400);
  });
  it('DELETE/:id 400 on a non-integer id', async () => {
    expect((await request(adminApp).delete('/api/admin/crawlers/abc')).status).toBe(400);
  });
  it('GET/:id/audit 400 on a non-integer id', async () => {
    expect((await request(adminApp).get('/api/admin/crawlers/abc/audit')).status).toBe(400);
  });
  it('POST/:id/reset 400 on a non-integer id', async () => {
    expect((await request(adminApp).post('/api/admin/crawlers/abc/reset')).status).toBe(400);
  });
});

describe('self-service crawlers — auth + validation', () => {
  it('GET /crawlers/whoami 401 without a crawler key', async () => {
    expect((await crawlerApp(null).get('/api/crawlers/whoami')).status).toBe(401);
  });
  it('POST /crawlers/jobs/claim 401 without a crawler key', async () => {
    expect((await crawlerApp(null).post('/api/crawlers/jobs/claim')).status).toBe(401);
  });
  it('GET /crawlers/whoami 200 echoes the crawler', async () => {
    const res = await crawlerApp(WORKER).get('/api/crawlers/whoami');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 1 });
  });
  it('GET /crawlers/whoami carries the server clock a streamed reconcile keys on', async () => {
    const before = Date.now();
    const res = await crawlerApp(WORKER).get('/api/crawlers/whoami');
    const t = Date.parse(res.body.serverTime);
    expect(Number.isNaN(t)).toBe(false);
    expect(t).toBeGreaterThanOrEqual(before);
    expect(t).toBeLessThanOrEqual(Date.now());
  });
  it('POST /crawlers/jobs/:id/phases 400 when phases is not an array', async () => {
    expect((await crawlerApp(WORKER).post('/api/crawlers/jobs/1/phases').send({ phases: 'nope' })).status).toBe(400);
  });
  it('POST /crawlers/jobs/:id/complete 400 on a non-integer id', async () => {
    expect((await crawlerApp(WORKER).post('/api/crawlers/jobs/abc/complete')).status).toBe(400);
  });
  it('POST /crawlers/configs/:id/mark-delta-mode 400 on a non-integer id', async () => {
    expect((await crawlerApp(WORKER).post('/api/crawlers/configs/abc/mark-delta-mode')).status).toBe(400);
  });
});

describe('admin crawlers — happy paths', () => {
  it('GET/:id/audit returns the paginated log + total', async () => {
    // The handler runs two separate queries (pg can't bind params across
    // statements): a page query, then a count query.
    poolQuery
      .mockResolvedValueOnce(P({ rows: [{ action: 'created' }] }))
      .mockResolvedValueOnce(P({ rows: [{ total: 1 }] }));
    const res = await request(adminApp).get('/api/admin/crawlers/42/audit');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ data: [{ action: 'created' }], total: 1 });
  });
  it('PATCH/:id updates a crawler', async () => {
    nextResult = { recordset: [{ id: 42, displayName: 'X', enabled: true }], rowsAffected: [1] };
    expect((await request(adminApp).patch('/api/admin/crawlers/42').send({ displayName: 'Y' })).status).toBe(200);
  });
  it('POST/:id/reset regenerates the key', async () => {
    nextResult = { recordset: [{ id: 42, displayName: 'X' }], rowsAffected: [1] };
    const res = await request(adminApp).post('/api/admin/crawlers/42/reset');
    expect(res.status).toBe(200);
    expect(res.body.apiKey).toMatch(/^fgc_/);
  });
});

describe('self-service crawlers — happy paths (worker key)', () => {
  const asWorker = () => crawlerApp(WORKER);
  it('rotate returns a new key', async () => {
    nextResult = { recordset: [], rowsAffected: [1] };
    const res = await asWorker().post('/api/crawlers/rotate');
    expect(res.status).toBe(200);
    expect(res.body.apiKey).toMatch(/^fgc_/);
  });
  it('job-progress merges progress into a running job', async () => {
    nextResult = { recordset: [{ status: 'running', progress: '{}' }], rowsAffected: [1] };
    const res = await asWorker().post('/api/crawlers/job-progress').send({ jobId: 5, step: 'x', pct: 50, detail: 'd' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
  it('claim returns null on an empty queue', async () => {
    query.mockResolvedValue({ rows: [] });
    const res = await asWorker().post('/api/crawlers/jobs/claim');
    expect(res.status).toBe(200);
    expect(res.body.job).toBeNull();
  });
  it('claim returns the next job with its secret injected', async () => {
    query.mockResolvedValue({ rows: [{ id: 9, jobType: 'demo', config: {} }] });
    const res = await asWorker().post('/api/crawlers/jobs/claim');
    expect(res.status).toBe(200);
    expect(res.body.job.id).toBe(9);
  });
  // SEC-2026-09 H-02: credentials are resolved from the server-owned column.
  it('claim reads the configId column, hands it to injectJobSecret, and keeps it out of the response', async () => {
    crawlerSecrets.injectJobSecret.mockClear();
    query.mockResolvedValue({ rows: [{ id: 9, jobType: 'demo', config: { a: 1 }, configId: 4 }] });
    const res = await asWorker().post('/api/crawlers/jobs/claim');
    expect(query.mock.calls[0][0]).toContain('cj."configId"');
    expect(crawlerSecrets.injectJobSecret).toHaveBeenCalledWith(expect.objectContaining({ id: 9, configId: 4 }));
    expect(res.body.job).toEqual({ id: 9, jobType: 'demo', config: { a: 1 } });
  });
  it('complete and fail remove every per-job credential', async () => {
    crawlerSecrets.deleteJobSecrets.mockClear();
    query.mockResolvedValue({ rowCount: 1 });
    await asWorker().post('/api/crawlers/jobs/12/complete').send({});
    await asWorker().post('/api/crawlers/jobs/13/fail').send({});
    expect(crawlerSecrets.deleteJobSecrets.mock.calls).toEqual([[12], [13]]);
  });
  it('mark-delta-mode flips the config', async () => {
    query.mockResolvedValue({ rowCount: 1 });
    expect((await asWorker().post('/api/crawlers/configs/3/mark-delta-mode')).status).toBe(200);
  });
  it('GET delta-token returns null when absent', async () => {
    query.mockResolvedValue({ rows: [] });
    const res = await asWorker().get('/api/crawlers/delta-tokens/users?systemId=1');
    expect(res.body).toEqual({ token: null, lastSyncAt: null });
  });
  it('PUT delta-token stores it', async () => {
    query.mockResolvedValue({ rowCount: 1 });
    expect((await asWorker().put('/api/crawlers/delta-tokens/users').send({ systemId: 1, token: 'tok' })).status).toBe(200);
  });
  it('DELETE delta-token removes it', async () => {
    query.mockResolvedValue({ rowCount: 1 });
    expect((await asWorker().delete('/api/crawlers/delta-tokens/users?systemId=1')).status).toBe(200);
  });

  // Endpoint names contain slashes. The crawler sends them encoded (%2F), but a
  // reverse proxy such as Azure App Service decodes %2F to "/" before the request
  // arrives. Both forms must reach the handler and name the same stored row —
  // before the fix the decoded form fell through to Express's 404.
  describe('endpoint names with slashes (encoded or decoded by a proxy)', () => {
    const endpointArg = () => query.mock.calls[0][1];
    for (const [label, path] of [
      ['encoded', 'groups%2Fdelta%2Fmembers-owners'],
      ['decoded by a proxy', 'groups/delta/members-owners'],
    ]) {
      it(`GET reads the token for the full name (${label})`, async () => {
        query.mockResolvedValue({ rows: [{ token: 'abc', lastSyncAt: null, recordsLastSeen: 3 }] });
        const res = await asWorker().get(`/api/crawlers/delta-tokens/${path}?systemId=1`);
        expect(res.status).toBe(200);
        expect(res.body.token).toBe('abc');
        expect(endpointArg()).toEqual([1, 'groups/delta/members-owners']);
      });
      it(`PUT stores the token under the full name (${label})`, async () => {
        query.mockResolvedValue({ rowCount: 1 });
        const res = await asWorker().put(`/api/crawlers/delta-tokens/${path}`).send({ systemId: 1, token: 'tok', recordsLastSeen: 7 });
        expect(res.status).toBe(200);
        expect(endpointArg()).toEqual([1, 'groups/delta/members-owners', 'tok', 7]);
      });
      it(`DELETE removes the token under the full name (${label})`, async () => {
        query.mockResolvedValue({ rowCount: 1 });
        const res = await asWorker().delete(`/api/crawlers/delta-tokens/${path}?systemId=1`);
        expect(res.status).toBe(200);
        expect(endpointArg()).toEqual([1, 'groups/delta/members-owners']);
      });
    }
    it('rejects a name with a character outside the allowed set, on every verb', async () => {
      const bad = '/api/crawlers/delta-tokens/users/del%20ta';
      expect((await asWorker().get(`${bad}?systemId=1`)).status).toBe(400);
      expect((await asWorker().put(bad).send({ systemId: 1, token: 'tok' })).status).toBe(400);
      expect((await asWorker().delete(`${bad}?systemId=1`)).status).toBe(400);
      expect(query).not.toHaveBeenCalled();
    });
    it('accepts a 200-character name and rejects 201', async () => {
      const name = (n) => `users/${'a'.repeat(n - 6)}`;
      query.mockResolvedValue({ rows: [] });
      expect((await asWorker().get(`/api/crawlers/delta-tokens/${name(200)}?systemId=1`)).status).toBe(200);
      expect((await asWorker().get(`/api/crawlers/delta-tokens/${name(201)}?systemId=1`)).status).toBe(400);
    });
  });

  // ── photo-state ────────────────────────────────────────────────────────
  // Tells the profile-photo phase which principals it has already resolved,
  // so it can skip them instead of asking Graph once per user per run.
  it('GET photo-state returns the fetched-at map keyed by principal id', async () => {
    query.mockResolvedValue({ rows: [
      { id: 'p1', photoFetchedAt: '2026-09-01T00:00:00.000Z' },
      { id: 'p2', photoFetchedAt: null },
    ] });
    const res = await asWorker().get('/api/crawlers/photo-state?systemId=1');
    expect(res.status).toBe(200);
    // p2 is present with a null value, not omitted: "never checked" and
    // "not a user of this system" are different answers, and the phase
    // treats only the first as a reason to fetch.
    expect(res.body).toEqual({ state: { p1: '2026-09-01T00:00:00.000Z', p2: null } });
  });

  it('GET photo-state returns an empty map when the system has no users', async () => {
    query.mockResolvedValue({ rows: [] });
    const res = await asWorker().get('/api/crawlers/photo-state?systemId=1');
    expect(res.body).toEqual({ state: {} });
  });

  it('GET photo-state asks only for user principals of that system, and never for the bytes', async () => {
    // The caller is deciding what to FETCH, not reading images back. Selecting
    // "photo" here would pull every stored image on every crawl.
    query.mockResolvedValue({ rows: [] });
    await asWorker().get('/api/crawlers/photo-state?systemId=42');
    const [sql, params] = query.mock.calls.at(-1);
    expect(sql).toContain('"photoFetchedAt"');
    expect(sql).not.toMatch(/"photo"\s*,/);
    expect(sql).toContain(`"principalType" = 'User'`);
    expect(sql).toContain('"deletedAt" IS NULL');
    expect(params).toEqual([42]);
  });

  it('GET photo-state 400s without a usable systemId', async () => {
    for (const q of ['', '?systemId=0', '?systemId=abc']) {
      const res = await asWorker().get(`/api/crawlers/photo-state${q}`);
      expect(res.status, `systemId="${q}"`).toBe(400);
    }
  });

  // ── certification-state ────────────────────────────────────────────────
  // Tells the Entra access-review phase which review rounds it already stored
  // (and with what status), so it skips the finished ones.
  it('GET certification-state returns one row per stored review round', async () => {
    const rows = [
      { reviewInstanceId: 'i1', reviewDefinitionId: 'd1', reviewInstanceStatus: 'Applied' },
      { reviewInstanceId: 'i2', reviewDefinitionId: 'd1', reviewInstanceStatus: null },
    ];
    query.mockResolvedValue({ rows });
    const res = await asWorker().get('/api/crawlers/certification-state?systemId=7');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ instances: rows });
    const [sql, params] = query.mock.calls.at(-1);
    expect(sql).toContain('FROM "CertificationDecisions"');
    expect(sql).toContain('GROUP BY "reviewInstanceId"');
    // A round whose rows disagree on the status must come back null, so the
    // crawler fetches it again instead of trusting one of the two.
    expect(sql).toMatch(/COUNT\(DISTINCT "reviewInstanceStatus"\) = 1/);
    expect(params).toEqual([7]);
  });

  it('GET certification-state 400s without a usable systemId', async () => {
    for (const q of ['', '?systemId=0', '?systemId=abc']) {
      const res = await asWorker().get(`/api/crawlers/certification-state${q}`);
      expect(res.status, `systemId="${q}"`).toBe(400);
    }
    expect(query).not.toHaveBeenCalled();
  });

  it('GET certification-state 403s for a system the crawler may not access', async () => {
    const { crawlerHasSystemAccess } = await import('../middleware/crawlerAuth.js');
    crawlerHasSystemAccess.mockReturnValueOnce(false);
    const res = await asWorker().get('/api/crawlers/certification-state?systemId=9');
    expect(res.status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  it('GET certification-state 500s when the query fails', async () => {
    query.mockRejectedValue(new Error('down'));
    const res = await asWorker().get('/api/crawlers/certification-state?systemId=1');
    expect(res.status).toBe(500);
  });

  it('GET photo-state 500s when the query fails', async () => {
    query.mockRejectedValue(new Error('down'));
    const res = await asWorker().get('/api/crawlers/photo-state?systemId=1');
    expect(res.status).toBe(500);
  });
  it('phases stores the array', async () => {
    query.mockResolvedValue({ rowCount: 1 });
    const res = await asWorker().post('/api/crawlers/jobs/5/phases').send({ phases: [{ name: 'a' }] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, count: 1 });
  });
  it('complete marks the job completed', async () => {
    query.mockResolvedValue({ rowCount: 1 });
    expect((await asWorker().post('/api/crawlers/jobs/5/complete').send({ result: { ok: 1 } })).status).toBe(200);
  });
  it('fail marks the job failed', async () => {
    query.mockResolvedValue({ rowCount: 1 });
    expect((await asWorker().post('/api/crawlers/jobs/5/fail').send({ errorMessage: 'boom' })).status).toBe(200);
  });
});
