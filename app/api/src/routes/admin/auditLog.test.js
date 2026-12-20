import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
import { query } from '../../db/connection.js';
import { resetSettingsCache } from '../../audit/settings.js';
import auditLogRouter from './auditLog.js';

const app = mountRouter(auditLogRouter);

beforeEach(() => {
  process.env.USE_SQL = 'true';
  query.mockReset();
  resetSettingsCache();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { delete process.env.USE_SQL; });

describe('GET /api/admin/audit-log', () => {
  it('returns a page of the log for the filters asked', async () => {
    query.mockResolvedValue({ rows: [{ id: 9, userName: 'jan@x.nl' }, { id: 8, userName: 'jan@x.nl' }] });
    const res = await request(app).get('/api/admin/audit-log?user=jan%40x.nl&kind=write&limit=1').expect(200);
    expect(res.body).toEqual({ events: [{ id: 9, userName: 'jan@x.nl' }], nextBefore: 9 });
    expect(query.mock.calls[0][1]).toEqual(['jan@x.nl', 'write', 2]);
  });

  it('500s with a generic message when the log cannot be read', async () => {
    query.mockRejectedValue(new Error('relation "AuditLog" does not exist'));
    const res = await request(app).get('/api/admin/audit-log').expect(500);
    expect(res.body).toEqual({ error: 'Failed to read the audit log' });
  });

  it('503s without SQL', async () => {
    delete process.env.USE_SQL;
    await request(app).get('/api/admin/audit-log').expect(503);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('GET /api/admin/audit-log/users', () => {
  it('returns the per-user summary for the window asked', async () => {
    query.mockResolvedValue({ rows: [{ userName: 'jan@x.nl', total: 12 }] });
    const res = await request(app).get('/api/admin/audit-log/users?days=7').expect(200);
    expect(res.body).toEqual({ days: 7, users: [{ userName: 'jan@x.nl', total: 12 }] });
    expect(query.mock.calls[0][1]).toEqual([7, 100]);
  });

  it('500s with a generic message when the summary cannot be read', async () => {
    query.mockRejectedValue(new Error('boom'));
    const res = await request(app).get('/api/admin/audit-log/users').expect(500);
    expect(res.body).toEqual({ error: 'Failed to read the audit log' });
  });
});

describe('audit log settings', () => {
  it('GET returns the stored settings and the levels to choose from', async () => {
    query.mockResolvedValue({ rows: [{ configKey: 'AUDIT_LOG_LEVEL', configValue: 'all' }] });
    const res = await request(app).get('/api/admin/audit-log/settings').expect(200);
    expect(res.body).toEqual({ level: 'all', retentionDays: 180, levels: ['off', 'writes', 'all'] });
  });

  it('PUT saves a valid choice', async () => {
    query.mockResolvedValue({ rowCount: 2 });
    const res = await request(app).put('/api/admin/audit-log/settings').send({ level: 'all', retentionDays: 30 }).expect(200);
    expect(res.body).toEqual({ level: 'all', retentionDays: 30, levels: ['off', 'writes', 'all'] });
    expect(query.mock.calls[0][1]).toEqual(['AUDIT_LOG_LEVEL', 'all', 'AUDIT_LOG_RETENTION_DAYS', '30']);
  });

  it('PUT refuses a level or retention it does not know, and saves nothing', async () => {
    const bad = await request(app).put('/api/admin/audit-log/settings').send({ level: 'loud', retentionDays: 30 }).expect(400);
    expect(bad.body.error).toMatch(/level must be one of/);
    await request(app).put('/api/admin/audit-log/settings').send({ level: 'all', retentionDays: '30' }).expect(400);
    await request(app).put('/api/admin/audit-log/settings').expect(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('PUT 500s with a generic message when the save fails', async () => {
    query.mockRejectedValue(new Error('read-only transaction'));
    const res = await request(app).put('/api/admin/audit-log/settings').send({ level: 'off', retentionDays: 0 }).expect(500);
    expect(res.body).toEqual({ error: 'Failed to save the audit log settings' });
  });
});
