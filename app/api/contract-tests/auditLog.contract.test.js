// Contract test — the audit log of what people do (migration 138, audit/store.js).
//
// The unit tests are SQL-blind. Here the insert, the filtered and paged list
// (with an ILIKE that must treat % and _ literally), the per-user summary
// (FILTER counts, distinct days) and the retention DELETE run against the real
// schema.

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import pg from 'pg';
import { recordEvent, listEvents, summarizeUsers, pruneEvents } from '../src/audit/store.js';

const MARK = 'contract-auditlog';
let pool;
let q;

const event = (userName, kind, path, extra = {}) => ({
  userOid: null, userName: `${MARK}:${userName}`, actorType: 'user', kind, method: kind === 'read' ? 'GET' : 'POST',
  area: 'tags', route: '/api/tags', path, details: { query: { search: 'x' } }, statusCode: 200, durationMs: 3, ...extra,
});

const mine = (rows) => rows.filter(r => r.userName.startsWith(`${MARK}:`));

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  q = (sql, params) => pool.query(sql, params);
});

beforeEach(async () => {
  await pool.query(`DELETE FROM "AuditLog" WHERE "userName" LIKE $1`, [`${MARK}:%`]);
});

afterAll(async () => {
  await pool.query(`DELETE FROM "AuditLog" WHERE "userName" LIKE $1`, [`${MARK}:%`]);
  await pool.end();
});

describe('AuditLog against PostgreSQL', () => {
  it('stores an event and lists it back with its details as JSON', async () => {
    await recordEvent(event('ada', 'write', '/api/tags'), q);
    const { events } = await listEvents({ user: `${MARK}:ada` }, q);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      userName: `${MARK}:ada`, actorType: 'user', kind: 'write', method: 'POST', area: 'tags',
      route: '/api/tags', path: '/api/tags', details: { query: { search: 'x' } }, statusCode: 200, durationMs: 3,
    });
    expect(events[0].occurredAt).toBeInstanceOf(Date);
  });

  it('refuses a kind or actor type the table does not know', async () => {
    await expect(pool.query(
      `INSERT INTO "AuditLog" ("userName","actorType","kind","method","path") VALUES ($1,'user','delete','DELETE','/x')`,
      [`${MARK}:bad`],
    )).rejects.toThrow(/check constraint/);
    await expect(pool.query(
      `INSERT INTO "AuditLog" ("userName","actorType","kind","method","path") VALUES ($1,'crawler','read','GET','/x')`,
      [`${MARK}:bad`],
    )).rejects.toThrow(/check constraint/);
  });

  it('filters on kind and on a search that treats % and _ as plain characters, newest first, in pages', async () => {
    await recordEvent(event('ada', 'read', '/api/users'), q);
    await recordEvent(event('ada', 'write', '/api/tags/50%_off'), q);
    await recordEvent(event('ada', 'write', '/api/tags/50Xoff'), q);
    await recordEvent(event('bob', 'write', '/api/tags/9'), q);

    const writes = await listEvents({ user: `${MARK}:ada`, kind: 'write' }, q);
    expect(writes.events.map(e => e.path)).toEqual(['/api/tags/50Xoff', '/api/tags/50%_off']);

    const literal = await listEvents({ q: '50%_' }, q);
    expect(mine(literal.events).map(e => e.path)).toEqual(['/api/tags/50%_off']);

    const page1 = await listEvents({ user: `${MARK}:ada`, limit: 2 }, q);
    expect(page1.events).toHaveLength(2);
    expect(page1.nextBefore).toBe(page1.events[1].id);
    const page2 = await listEvents({ user: `${MARK}:ada`, limit: 2, before: page1.nextBefore }, q);
    expect(page2.events.map(e => e.path)).toEqual(['/api/users']);
    expect(page2.nextBefore).toBeNull();
  });

  it('summarizes per user over the window, most active first, counting each kind and the days active', async () => {
    await recordEvent(event('ada', 'signin', '/api/auth-me'), q);
    await recordEvent(event('ada', 'read', '/api/users'), q);
    await recordEvent(event('ada', 'write', '/api/tags'), q);
    await recordEvent(event('bob', 'write', '/api/tags'), q);
    await recordEvent(event('cy', 'write', '/api/tags'), q);
    // An old event of cy falls outside a 7-day window.
    await pool.query(
      `UPDATE "AuditLog" SET "occurredAt" = now() - interval '10 days' WHERE "userName" = $1`,
      [`${MARK}:cy`],
    );

    const { days, users } = await summarizeUsers({ days: 7, limit: 500 }, q);
    expect(days).toBe(7);
    const rows = mine(users);
    expect(rows.map(u => u.userName)).toEqual([`${MARK}:ada`, `${MARK}:bob`]);
    expect(rows[0]).toMatchObject({ actorType: 'user', total: 3, signins: 1, reads: 1, writes: 1, activeDays: 1 });
    expect(rows[0].lastSeen).toBeInstanceOf(Date);
  });

  it('prunes only what is older than the retention', async () => {
    await recordEvent(event('ada', 'write', '/api/tags/old'), q);
    await recordEvent(event('ada', 'write', '/api/tags/new'), q);
    await pool.query(
      `UPDATE "AuditLog" SET "occurredAt" = now() - interval '40 days' WHERE "path" = '/api/tags/old' AND "userName" = $1`,
      [`${MARK}:ada`],
    );
    expect(await pruneEvents(30, q)).toBeGreaterThanOrEqual(1);
    const { events } = await listEvents({ user: `${MARK}:ada` }, q);
    expect(events.map(e => e.path)).toEqual(['/api/tags/new']);
  });
});
