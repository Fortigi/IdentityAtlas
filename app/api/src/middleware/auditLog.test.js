import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../db/connection.js');
vi.mock('../config/authConfig.js', () => ({ isAuthEnabled: vi.fn(() => true) }));
import { query } from '../db/connection.js';
import { isAuthEnabled } from '../config/authConfig.js';
import { resetSettingsCache, LEVEL_KEY } from '../audit/settings.js';
import { auditLog, noteSignIn, resetSignIns, SIGN_IN_INTERVAL_MS, MAX_REMEMBERED } from './auditLog.js';

// The level the settings query answers with; every other query is the insert.
let level;
const inserts = () => query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO "AuditLog"')).map(([, params]) => params);

// The insert happens after the response went out: wait for the background write.
const settled = () => new Promise(resolve => setTimeout(resolve, 20));

function appWith(caller) {
  const app = express();
  app.use(express.json());
  app.use('/api', (req, _res, next) => { Object.assign(req, caller); next(); }, auditLog);
  const router = express.Router();
  router.get('/tags', (_req, res) => res.json([]));
  router.post('/tags', (_req, res) => res.status(201).json({ id: 1 }));
  router.delete('/tags/:id', (_req, res) => res.status(403).json({ error: 'no' }));
  router.post('/matrix/data', (_req, res) => res.json({ rows: [] }));
  router.post('/ingest/principals', (_req, res) => res.json({}));
  app.use('/api', router);
  return app;
}

const jan = { user: { oid: 'o1', email: 'jan@x.nl', roles: ['Admin'] } };

beforeEach(() => {
  process.env.USE_SQL = 'true';
  level = 'all';
  resetSettingsCache();
  resetSignIns();
  isAuthEnabled.mockReturnValue(true);
  query.mockReset();
  query.mockImplementation(async (sql) => (
    sql.includes('"WorkerConfig"') ? { rows: [{ configKey: LEVEL_KEY, configValue: level }] } : { rowCount: 1 }
  ));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { delete process.env.USE_SQL; });

describe('auditLog', () => {
  it('records a change with who, what, the body sent and how it ended', async () => {
    await request(appWith(jan)).post('/api/tags?dry=1').send({ name: 'VIP', apiKey: 'k' }).expect(201);
    await settled();
    const [row] = inserts();
    expect(row.slice(0, 8)).toEqual(['o1', 'jan@x.nl', 'user', 'write', 'POST', 'tags', '/api/tags', '/api/tags']);
    expect(JSON.parse(row[8])).toEqual({ query: { dry: '1' }, body: { name: 'VIP', apiKey: '[redacted]' } });
    expect(row[9]).toBe(201);
    expect(row[10]).toBeGreaterThanOrEqual(0);
    expect(row[10]).toBeLessThan(5000);
  });

  it('records a request no route answered with its path and no route pattern', async () => {
    await request(appWith(jan)).post('/api/nowhere/7').send({}).expect(404);
    await settled();
    const [row] = inserts();
    expect(row.slice(5, 8)).toEqual(['nowhere', null, '/api/nowhere/7']);
    expect(row[9]).toBe(404);
  });

  it('records a refused change with its status and the route pattern, not only the path', async () => {
    await request(appWith(jan)).delete('/api/tags/42').expect(403);
    await settled();
    const [row] = inserts();
    expect(row.slice(3, 8)).toEqual(['write', 'DELETE', 'tags', '/api/tags/:id', '/api/tags/42']);
    expect(JSON.parse(row[8])).toEqual({ params: { id: '42' } });
    expect(row[9]).toBe(403);
  });

  it('records reads, with the query asked, while the level is all', async () => {
    const app = appWith(jan);
    await request(app).get('/api/tags?search=vip').expect(200);
    await request(app).post('/api/matrix/data').send({ filter: { kind: 'context', id: 'c1' } }).expect(200);
    await settled();
    const rows = inserts();
    expect(rows.map(r => r[3])).toEqual(['read', 'read']);
    expect(JSON.parse(rows[0][8])).toEqual({ query: { search: 'vip' } });
    expect(JSON.parse(rows[1][8])).toEqual({ body: { filter: { kind: 'context', id: 'c1' } } });
  });

  it('records changes but not reads while the level is writes', async () => {
    level = 'writes';
    const app = appWith(jan);
    await request(app).get('/api/tags').expect(200);
    await request(app).post('/api/matrix/data').send({}).expect(200);
    await request(app).post('/api/tags').send({ name: 'x' }).expect(201);
    await settled();
    expect(inserts().map(r => r[3])).toEqual(['write']);
  });

  it('records nothing while the level is off', async () => {
    level = 'off';
    await request(appWith(jan)).post('/api/tags').send({ name: 'x' }).expect(201);
    await settled();
    expect(inserts()).toEqual([]);
  });

  it('names a read API key, and an anonymous caller while sign-in is off', async () => {
    await request(appWith({ readToken: { id: 3, name: 'Power BI' } })).get('/api/tags').expect(200);
    isAuthEnabled.mockReturnValue(false);
    await request(appWith({})).get('/api/tags').expect(200);
    await settled();
    expect(inserts().map(r => r.slice(1, 3))).toEqual([['API key: Power BI', 'readToken'], ['anonymous', 'anonymous']]);
  });

  it('skips a caller nobody verified, crawler traffic, and an install without SQL', async () => {
    await request(appWith({})).post('/api/tags').send({}).expect(201);           // sign-in on, no user
    await request(appWith(jan)).post('/api/ingest/principals').send({}).expect(200);
    delete process.env.USE_SQL;
    await request(appWith(jan)).post('/api/tags').send({}).expect(201);
    await settled();
    expect(query).not.toHaveBeenCalled();
  });

  it('answers the request even when the log cannot be written', async () => {
    query.mockImplementation(async (sql) => {
      if (sql.includes('"WorkerConfig"')) return { rows: [] };
      throw new Error('disk full');
    });
    await request(appWith(jan)).post('/api/tags').send({ name: 'x' }).expect(201);
    await settled();
    expect(console.error).toHaveBeenCalledWith('Audit log write failed:', 'disk full');
  });
});

describe('noteSignIn', () => {
  const req = { ...jan, method: 'GET', originalUrl: '/api/auth-me' };

  it('records a sign-in with the roles the caller came in with', async () => {
    expect(await noteSignIn(req, 1000)).toBe(true);
    const [row] = inserts();
    expect(row.slice(0, 8)).toEqual(['o1', 'jan@x.nl', 'user', 'signin', 'GET', 'sign-in', null, '/api/auth-me']);
    expect(JSON.parse(row[8])).toEqual({ roles: ['Admin'] });
  });

  it('waits half an hour between two sign-ins of one person', () => {
    expect(SIGN_IN_INTERVAL_MS).toBe(1_800_000);
  });

  it('tells apart people the token gives no object id for', async () => {
    expect(await noteSignIn({ ...req, user: { email: 'a@x.nl' } }, 1000)).toBe(true);
    expect(await noteSignIn({ ...req, user: { email: 'b@x.nl' } }, 1001)).toBe(true);
    expect(await noteSignIn({ ...req, user: { email: 'a@x.nl' } }, 1002)).toBe(false);
  });

  it('forgets everyone once it remembers too many, so memory stays bounded', async () => {
    expect(await noteSignIn(req, 1000)).toBe(true);
    for (let i = 1; i < MAX_REMEMBERED; i++) await noteSignIn({ ...req, user: { oid: `u${i}` } }, 1000);
    expect(await noteSignIn(req, 1001)).toBe(false);              // still remembered: the memory is exactly full
    expect(await noteSignIn({ ...req, user: { oid: 'one-more' } }, 1002)).toBe(true); // full: everyone is forgotten
    expect(await noteSignIn(req, 1003)).toBe(true);
  }, 30000);

  it('records one sign-in per person per half hour', async () => {
    expect(await noteSignIn(req, 1000)).toBe(true);
    expect(await noteSignIn(req, 1000 + SIGN_IN_INTERVAL_MS - 1)).toBe(false);
    expect(await noteSignIn({ ...req, user: { oid: 'o2', email: 'piet@x.nl' } }, 2000)).toBe(true);
    expect(await noteSignIn(req, 1000 + SIGN_IN_INTERVAL_MS)).toBe(true);
    expect(inserts().map(r => r[1])).toEqual(['jan@x.nl', 'piet@x.nl', 'jan@x.nl']);
    expect(JSON.parse(inserts()[1][8])).toEqual({ roles: [] });
  });

  it('records nothing while the level is off, and does once it is switched on', async () => {
    level = 'off';
    expect(await noteSignIn(req, 1000)).toBe(false);
    level = 'writes';
    resetSettingsCache();
    expect(await noteSignIn(req, 1001)).toBe(true);
  });

  it('is not a sign-in without a user, while sign-in is off, or without SQL', async () => {
    expect(await noteSignIn({ method: 'GET', originalUrl: '/api/auth-me' })).toBe(false);
    isAuthEnabled.mockReturnValue(false);
    expect(await noteSignIn(req)).toBe(false);
    isAuthEnabled.mockReturnValue(true);
    delete process.env.USE_SQL;
    expect(await noteSignIn(req)).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });
});
