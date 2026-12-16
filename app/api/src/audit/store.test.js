import { describe, it, expect, vi, beforeEach } from 'vitest';
import { recordEvent, listEvents, summarizeUsers, pruneEvents } from './store.js';
import { pruneAuditLog } from './prune.js';

vi.mock('../db/connection.js');
import { query } from '../db/connection.js';
import { resetSettingsCache } from './settings.js';

const event = {
  userOid: 'o1', userName: 'jan@x.nl', actorType: 'user', kind: 'write', method: 'POST',
  area: 'tags', route: '/api/tags', path: '/api/tags', details: { body: { name: 'VIP' } },
  statusCode: 201, durationMs: 12,
};

beforeEach(() => { query.mockReset(); resetSettingsCache(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('recordEvent', () => {
  it('inserts one row with the event, details as JSON', async () => {
    const q = vi.fn().mockResolvedValue({});
    await recordEvent(event, q);
    expect(q).toHaveBeenCalledTimes(1);
    expect(q.mock.calls[0][0]).toContain('INSERT INTO "AuditLog"');
    expect(q.mock.calls[0][1]).toEqual([
      'o1', 'jan@x.nl', 'user', 'write', 'POST', 'tags', '/api/tags', '/api/tags',
      '{"body":{"name":"VIP"}}', 201, 12,
    ]);
  });

  it('stores null for what is missing and clips an over-long path', async () => {
    const q = vi.fn().mockResolvedValue({});
    await recordEvent({ userName: 'a', actorType: 'user', kind: 'read', method: 'GET', path: `/api/${'x'.repeat(600)}` }, q);
    const params = q.mock.calls[0][1];
    expect(params[0]).toBeNull();
    expect(params[5]).toBeNull();
    expect(params[6]).toBeNull();
    expect(params[7]).toHaveLength(500);
    expect(params.slice(8)).toEqual([null, null, null]);
  });

  it('swallows a failed insert', async () => {
    const q = vi.fn().mockRejectedValue(new Error('disk full'));
    await expect(recordEvent(event, q)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith('Audit log write failed:', 'disk full');
  });
});

describe('listEvents', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: 100 - i }));

  it('lists the newest 100 without filters, and says there is no next page', async () => {
    const q = vi.fn().mockResolvedValue({ rows: rows(3) });
    const out = await listEvents({}, q);
    expect(q.mock.calls[0][0]).not.toContain('WHERE');
    expect(q.mock.calls[0][0]).toMatch(/FROM "AuditLog"\s+ORDER BY "id" DESC\s+LIMIT \$1/);
    expect(q.mock.calls[0][1]).toEqual([101]);
    expect(out).toEqual({ events: rows(3), nextBefore: null });
  });

  it('returns the page and the id to continue from when there is more', async () => {
    const q = vi.fn().mockResolvedValue({ rows: rows(3) });
    const out = await listEvents({ limit: 2 }, q);
    expect(q.mock.calls[0][1]).toEqual([3]);
    expect(out.events.map(e => e.id)).toEqual([100, 99]);
    expect(out.nextBefore).toBe(99);
  });

  it('has no next page when exactly a page came back', async () => {
    const q = vi.fn().mockResolvedValue({ rows: rows(2) });
    expect((await listEvents({ limit: 2 }, q)).nextBefore).toBeNull();
  });

  it('filters on each kind it knows', async () => {
    const q = vi.fn().mockResolvedValue({ rows: [] });
    for (const kind of ['signin', 'read', 'write']) await listEvents({ kind }, q);
    expect(q.mock.calls.map(c => c[1][0])).toEqual(['signin', 'read', 'write']);
  });

  it('filters on user, kind, search text and paging position, in that parameter order', async () => {
    const q = vi.fn().mockResolvedValue({ rows: [] });
    await listEvents({ user: 'jan@x.nl', kind: 'write', q: '50%_a\\', before: '40', limit: '10' }, q);
    const [sql, params] = q.mock.calls[0];
    expect(sql).toContain(String.raw`"userName" = $1 AND "kind" = $2 AND ("path" ILIKE $3 ESCAPE '\' OR "userName" ILIKE $3 ESCAPE '\') AND "id" < $4`);
    expect(sql).toContain('LIMIT $5');
    expect(params).toEqual(['jan@x.nl', 'write', '%50\\%\\_a\\\\%', 40, 11]);
  });

  it('ignores a kind it does not know and a paging position that is not a positive number', async () => {
    const q = vi.fn().mockResolvedValue({ rows: [] });
    await listEvents({ kind: 'delete', before: '0' }, q);
    await listEvents({ before: 'abc' }, q);
    expect(q.mock.calls[0][0]).not.toContain('WHERE');
    expect(q.mock.calls[1][0]).not.toContain('WHERE');
  });

  it('keeps the page size between 1 and 500', async () => {
    const q = vi.fn().mockResolvedValue({ rows: [] });
    await listEvents({ limit: 9999 }, q);
    await listEvents({ limit: -3 }, q);
    expect(q.mock.calls[0][1]).toEqual([501]);
    expect(q.mock.calls[1][1]).toEqual([2]);
  });
});

describe('summarizeUsers', () => {
  it('summarizes the last 30 days by default, most active first', async () => {
    const users = [{ userName: 'jan@x.nl', total: 9 }];
    const q = vi.fn().mockResolvedValue({ rows: users });
    expect(await summarizeUsers({}, q)).toEqual({ days: 30, users });
    expect(q.mock.calls[0][0]).toContain('ORDER BY "total" DESC');
    expect(q.mock.calls[0][1]).toEqual([30, 100]);
  });

  it('takes the window and the row limit asked for, within bounds', async () => {
    const q = vi.fn().mockResolvedValue({ rows: [] });
    expect((await summarizeUsers({ days: '7', limit: '5' }, q)).days).toBe(7);
    expect(q.mock.calls[0][1]).toEqual([7, 5]);
    expect((await summarizeUsers({ days: 99999, limit: 99999 }, q)).days).toBe(3650);
    expect(q.mock.calls[1][1]).toEqual([3650, 500]);
  });
});

describe('pruneEvents', () => {
  it('deletes what is older than the retention and reports how many', async () => {
    const q = vi.fn().mockResolvedValue({ rowCount: 4 });
    expect(await pruneEvents(90, q)).toBe(4);
    expect(q.mock.calls[0][0]).toContain('DELETE FROM "AuditLog"');
    expect(q.mock.calls[0][1]).toEqual([90]);
  });

  it('keeps everything when the retention is 0 or not a whole number', async () => {
    const q = vi.fn();
    expect(await pruneEvents(0, q)).toBe(0);
    expect(await pruneEvents(-1, q)).toBe(0);
    expect(await pruneEvents('90', q)).toBe(0);
    expect(q).not.toHaveBeenCalled();
  });

  it('reports 0 when the driver gives no row count', async () => {
    expect(await pruneEvents(1, vi.fn().mockResolvedValue(undefined))).toBe(0);
  });
});

describe('pruneAuditLog', () => {
  it('prunes with the stored retention', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    query
      .mockResolvedValueOnce({ rows: [{ configKey: 'AUDIT_LOG_RETENTION_DAYS', configValue: '45' }] })
      .mockResolvedValueOnce({ rowCount: 3 });
    expect(await pruneAuditLog()).toBe(3);
    expect(query.mock.calls[1][1]).toEqual([45]);
    expect(console.log).toHaveBeenCalledWith('Audit log prune: deleted 3 event(s) older than the retention');
  });

  it('says nothing when nothing was old enough', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rowCount: 0 });
    expect(await pruneAuditLog()).toBe(0);
    expect(log).not.toHaveBeenCalled();
  });

  it('resolves 0 when the delete fails', async () => {
    query.mockResolvedValueOnce({ rows: [] }).mockRejectedValueOnce(new Error('locked'));
    expect(await pruneAuditLog()).toBe(0);
    expect(console.error).toHaveBeenCalledWith('Audit log prune failed (will retry next interval):', 'locked');
  });
});
