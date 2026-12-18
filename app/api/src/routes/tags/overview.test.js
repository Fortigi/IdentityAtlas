// GET /api/tags as the tag overview reads it — who made a tag, whether it is
// the caller's, where it is used — and the "last changed" stamp on every tag
// write. The SQL itself is checked against real Postgres in
// contract-tests/tagsCrud.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouterAs } from '../../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

vi.mock('../../db/connection.js');
import { query, queryOne } from '../../db/connection.js';
vi.mock('../../middleware/auth.js', () => ({ requirePermission: () => (_q, _s, next) => next() }));
vi.mock('../../db/columnCache.js', () => ({
  getGroupColumns: vi.fn(async () => []), getResourceColumns: vi.fn(async () => []),
  getPrincipalOrUserColumns: vi.fn(async () => []),
}));
vi.mock('../../bootstrap.js', () => ({ getOrCreateTagRoot: vi.fn(async () => 'root-id') }));
vi.mock('../../contexts/memberCounts.js', () => ({ recalcMemberCountsForChain: vi.fn(async () => {}) }));
vi.mock('../../contexts/activity.js', () => ({ recordContextChange: vi.fn(async () => 1) }));
vi.mock('./references.js', () => ({ tagReferences: vi.fn(async () => new Map()) }));

import { recordContextChange } from '../../contexts/activity.js';
import { tagReferences } from './references.js';
const { default: router, tagOverviewRow, tagKindCountSql } = await import('./crud.js');

let user;
const app = mountRouterAs(router, () => user);

const MINE = '11111111-1111-1111-1111-111111111111';
const THEIRS = '22222222-2222-2222-2222-222222222222';
const OLD = '33333333-3333-3333-3333-333333333333';

beforeEach(() => {
  query.mockReset(); queryOne.mockReset();
  recordContextChange.mockClear(); tagReferences.mockReset(); tagReferences.mockResolvedValue(new Map());
  user = { email: 'Ann@Example.com' };
});

describe('GET /tags — the overview', () => {
  it('says who made each tag, which are the caller\'s own, and where each is used', async () => {
    query.mockResolvedValueOnce({ rows: [
      { id: MINE, name: 'Mine', createdBy: 'ann@example.com', lastUsedAt: '2026-12-01T10:00:00Z', lastUsedBy: 'bob@example.com' },
      { id: THEIRS, name: 'Theirs', createdBy: 'bob@example.com', lastUsedAt: null },
      { id: OLD, name: 'Old', createdBy: 'unknown' },
      { id: OLD, name: 'Older', createdBy: null },
    ] });
    tagReferences.mockResolvedValueOnce(new Map([[THEIRS, [{ kind: 'matrix', id: 'm1', name: 'Finance matrix' }]]]));

    const res = await request(app).get('/api/tags');
    expect(res.status).toBe(200);
    expect(res.body.map(t => [t.name, t.createdBy, t.mine])).toEqual([
      ['Mine', 'ann@example.com', true],     // same person, different capitals
      ['Theirs', 'bob@example.com', false],
      ['Old', null, false],                  // nobody recorded: shown as unknown, not the caller's
      ['Older', null, false],
    ]);
    expect(res.body[0]).toMatchObject({ lastUsedAt: '2026-12-01T10:00:00Z', lastUsedBy: 'bob@example.com', usedIn: [] });
    expect(res.body[1].usedIn).toEqual([{ kind: 'matrix', id: 'm1', name: 'Finance matrix' }]);
    expect(tagReferences).toHaveBeenCalledWith([MINE, THEIRS, OLD, OLD]);
  });

  it('with sign-in off every tag nobody is recorded on is the caller\'s own', async () => {
    user = undefined;
    query.mockResolvedValueOnce({ rows: [{ id: OLD, name: 'Old', createdBy: 'unknown' }, { id: THEIRS, name: 'Theirs', createdBy: 'bob@example.com' }] });
    const res = await request(app).get('/api/tags');
    expect(res.body.map(t => [t.createdBy, t.mine])).toEqual([[null, true], ['bob@example.com', false]]);
  });

  it('reads the creator from the context, and last-changed from the activity with the context\'s own date as fallback', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/tags');
    const sql = query.mock.calls[0][0];
    expect(sql).toContain('c."createdByUser" AS "createdBy"');
    expect(sql).toContain('COALESCE(a."lastChangedAt", t."updatedAt") AS "lastChangedAt"');
    expect(sql).toContain('LEFT JOIN "ContextActivity" a ON a."contextId" = t.id');
    expect(sql).not.toContain('WHERE t."entityType"');
    expect(query.mock.calls[0][1]).toEqual([]);
  });

  it('?resourceType= keeps the tags on that kind of resource, or on nothing yet, and counts that kind', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/tags?entityType=resource&resourceType=BusinessRole');
    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual(['resource', 'BusinessRole']);
    expect(sql).toMatch(/WHERE t\."entityType" = \$1 AND \(\(SELECT COUNT\(\*\) FROM "ContextMembers" cmk[\s\S]*rk\."resourceType" = \$2[\s\S]*\)::int > 0 OR NOT EXISTS \(SELECT 1 FROM "ContextMembers" cm0 WHERE cm0\."contextId" = t\.id\)\)/);
    expect(sql).toMatch(/rk\."resourceType" = \$2 AND rk\."deletedAt" IS NULL\)::int AS "assignmentCount"/);
    expect(sql).not.toContain('"GraphTagAssignments"');
  });

  it('without ?resourceType= counts every assignment and filters on nothing more', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/tags?entityType=resource&resourceType=');
    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual(['resource']);
    expect(sql).toContain('(SELECT COUNT(*) FROM "GraphTagAssignments" ta WHERE ta."tagId" = t.id)::int AS "assignmentCount"');
    expect(sql).not.toContain('cmk');
  });

  it('500 when the references cannot be read', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: MINE, name: 'Mine' }] });
    tagReferences.mockRejectedValueOnce(new Error('boom'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await request(app).get('/api/tags')).status).toBe(500);
    errorSpy.mockRestore();
  });
});

describe('tagOverviewRow', () => {
  it('keeps every other column and looks the references up by lower-case id', () => {
    const refs = new Map([[MINE, [{ kind: 'reportView', id: 'v', name: 'V' }]]]);
    expect(tagOverviewRow({ id: MINE.toUpperCase(), name: 'T', assignmentCount: 3, createdBy: 'x' }, 'y', refs)).toEqual({
      id: MINE.toUpperCase(), name: 'T', assignmentCount: 3, createdBy: 'x', mine: false,
      usedIn: [{ kind: 'reportView', id: 'v', name: 'V' }],
    });
  });
});

describe('tag writes stamp who changed the tag', () => {
  it('POST /tags stores the caller as the creator', async () => {
    queryOne.mockResolvedValueOnce(null);
    query.mockResolvedValueOnce({ rows: [{ id: MINE, displayName: 'New', targetType: 'Resource' }] });
    const res = await request(app).post('/api/tags').send({ name: 'New', entityType: 'resource' });
    expect(res.status).toBe(201);
    expect(query.mock.calls[0][1][4]).toBe('Ann@Example.com');
  });

  it('PATCH stamps the change', async () => {
    queryOne.mockResolvedValueOnce({ id: MINE, extendedAttributes: {} });
    query.mockResolvedValueOnce({ rows: [{ id: MINE, displayName: 'Renamed', targetType: 'Resource' }] });
    await request(app).patch(`/api/tags/${MINE}`).send({ name: 'Renamed' });
    expect(recordContextChange).toHaveBeenCalledWith(MINE, 'Ann@Example.com');
  });

  it('assign and unassign stamp the change only when a member really changed', async () => {
    queryOne.mockResolvedValue({ id: MINE, targetType: 'Resource' });
    query.mockResolvedValueOnce({ rowCount: 0 });
    await request(app).post(`/api/tags/${MINE}/assign`).send({ entityIds: [THEIRS] });
    expect(recordContextChange).not.toHaveBeenCalled();

    query.mockResolvedValueOnce({ rowCount: 1 });
    await request(app).post(`/api/tags/${MINE}/assign`).send({ entityIds: [THEIRS] });
    expect(recordContextChange).toHaveBeenCalledTimes(1);

    query.mockResolvedValueOnce({ rowCount: 0 });
    await request(app).post(`/api/tags/${MINE}/unassign`).send({ entityIds: [THEIRS] });
    expect(recordContextChange).toHaveBeenCalledTimes(1);

    query.mockResolvedValueOnce({ rowCount: 2 });
    await request(app).post(`/api/tags/${MINE}/unassign`).send({ entityIds: [THEIRS] });
    expect(recordContextChange).toHaveBeenCalledTimes(2);
    expect(recordContextChange).toHaveBeenLastCalledWith(MINE, 'Ann@Example.com');
  });

  it('assign-by-filter stamps the change when it tagged something, and not when it tagged nothing', async () => {
    queryOne.mockResolvedValue({ id: MINE, targetType: 'Resource' });
    query.mockResolvedValueOnce({ rowCount: 0 });
    await request(app).post(`/api/tags/${MINE}/assign-by-filter`).send({ entityType: 'resource' });
    expect(recordContextChange).not.toHaveBeenCalled();

    query.mockResolvedValueOnce({ rowCount: 5 });
    const res = await request(app).post(`/api/tags/${MINE}/assign-by-filter`).send({ entityType: 'resource' });
    expect(res.body).toEqual({ ok: true, inserted: 5 });
    expect(recordContextChange).toHaveBeenCalledWith(MINE, 'Ann@Example.com');
  });
});

describe('tagKindCountSql', () => {
  const binder = () => { const params = []; return { params, bind: v => { params.push(v); return `$${params.length}`; } }; };
  it('binds a trimmed kind and reads live resources of it only', () => {
    const b = binder();
    const sql = tagKindCountSql(' BusinessRole ', b.bind);
    expect(b.params).toEqual(['BusinessRole']);
    expect(sql).toContain('rk."resourceType" = $1 AND rk."deletedAt" IS NULL');
    expect(sql).toContain('cmk."contextId" = t.id');
  });
  it.each([[undefined], [''], ['   '], [['BusinessRole']], ['x'.repeat(101)]])('is null for %j', (kind) => {
    const b = binder();
    expect(tagKindCountSql(kind, b.bind)).toBeNull();
    expect(b.params).toEqual([]);
  });
  it('takes a kind of 100 characters', () => {
    expect(tagKindCountSql('x'.repeat(100), binder().bind)).not.toBeNull();
  });
});
