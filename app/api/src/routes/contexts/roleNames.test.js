// Route tests for GET /contexts/:id/role-names. DB mocked; the SQL runs against
// PostgreSQL in contract-tests/contextUploadRoles.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
import { query } from '../../db/connection.js';
process.env.USE_SQL = 'true';

const { default: router, roleNamesSql, MAX_ROLE_NAMES_LISTED } = await import('./roleNames.js');
const app = mountRouter(router);
const ID = '11111111-2222-3333-4444-555555555555';
const flat = (sql) => sql.replace(/\s+/g, ' ');

beforeEach(() => query.mockReset());

describe('GET /api/contexts/:id/role-names', () => {
  it('lists the role names with their member counts, for the context alone by default', async () => {
    query.mockResolvedValue({ rows: [{ name: 'Team member', members: 12 }, { name: 'Project manager', members: 1 }] });
    const res = await request(app).get(`/api/contexts/${ID}/role-names`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [{ name: 'Team member', members: 12 }, { name: 'Project manager', members: 1 }] });
    expect(query.mock.calls[0][1]).toEqual([ID]);
    expect(flat(query.mock.calls[0][0])).not.toContain('RECURSIVE');
  });

  it('counts the whole subtree with includeChildren=true, and only for exactly "true"', async () => {
    query.mockResolvedValue({ rows: [] });
    await request(app).get(`/api/contexts/${ID}/role-names?includeChildren=true`);
    await request(app).get(`/api/contexts/${ID}/role-names?includeChildren=1`);
    expect(flat(query.mock.calls[0][0])).toContain('WITH RECURSIVE subtree');
    expect(flat(query.mock.calls[1][0])).not.toContain('RECURSIVE');
  });

  it('refuses an id that is not a uuid, and says so when the read fails', async () => {
    expect((await request(app).get('/api/contexts/nope/role-names')).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
    query.mockRejectedValueOnce(new Error('secret table detail'));
    const res = await request(app).get(`/api/contexts/${ID}/role-names`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to load the role names' });
  });
});

describe('roleNamesSql', () => {
  it('reads only array roleNames, a member once per name, most used first, capped', () => {
    const sql = flat(roleNamesSql(false));
    expect(sql).toContain('jsonb_array_elements_text(cm."roleNames")');
    expect(sql).toContain(`jsonb_typeof(cm."roleNames") = 'array'`);
    expect(sql).toContain('COUNT(DISTINCT cm."memberId")::int AS members');
    expect(sql).toContain(`ORDER BY members DESC, r.name LIMIT ${MAX_ROLE_NAMES_LISTED}`);
  });

  it('guards the subtree walk against a parent cycle', () => {
    expect(flat(roleNamesSql(true))).toContain('CYCLE id SET "isCycle" USING "cyclePath"');
  });
});
