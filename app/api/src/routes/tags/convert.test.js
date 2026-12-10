// routes/tags/convert.js — the conversion endpoints. The rules are pinned in
// contexts/tagConversion.test.js; the SQL against PostgreSQL in
// contract-tests/tagConvert.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouterAs } from '../../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

vi.mock('../../db/connection.js');
import { query, queryOne } from '../../db/connection.js';
vi.mock('../../middleware/auth.js', () => ({ requirePermission: (...perms) => Object.assign((_q, _s, next) => next(), { perms }) }));
vi.mock('../../contexts/memberCounts.js', () => ({ recalcMemberCountsForChain: vi.fn(async () => {}) }));
vi.mock('../../contexts/activity.js', () => ({ recordContextChange: vi.fn(async () => 1) }));
vi.mock('./references.js', () => ({ tagReferences: vi.fn(async () => new Map()) }));

import { recalcMemberCountsForChain } from '../../contexts/memberCounts.js';
import { recordContextChange } from '../../contexts/activity.js';
import { tagReferences } from './references.js';
const { default: router } = await import('./convert.js');
const app = mountRouterAs(router, () => ({ email: 'ann@example.com' }));

const TAG = '11111111-1111-1111-1111-111111111111';
const ROOT = '22222222-2222-2222-2222-222222222222';
const PARENT = '33333333-3333-3333-3333-333333333333';
const tagRow = (over = {}) => ({ id: TAG, displayName: 'Finance', targetType: 'Resource', parentContextId: ROOT, directMemberCount: 12, hasChildren: false, ...over });
const converted = { id: TAG, displayName: 'Finance', targetType: 'Resource', contextType: 'LogicalApplication', contextCategory: 'LogicalApplication', parentContextId: null };

let errorSpy;
beforeEach(() => {
  query.mockReset(); queryOne.mockReset();
  recalcMemberCountsForChain.mockClear(); recordContextChange.mockClear();
  tagReferences.mockReset(); tagReferences.mockResolvedValue(new Map());
  errorSpy?.mockRestore();
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /tags/:id/conversion', () => {
  it('says what the tag can become, how many members move along and what uses it', async () => {
    queryOne.mockResolvedValueOnce(tagRow({ targetType: 'Principal' }));
    tagReferences.mockResolvedValueOnce(new Map([[TAG, [{ kind: 'matrix', id: 'm1', name: 'Finance matrix' }]]]));
    const res = await request(app).get(`/api/tags/${TAG.toUpperCase()}/conversion`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: TAG, name: 'Finance', targetType: 'Principal', memberCount: 12, hasChildren: false,
      options: [
        { to: 'OrganizationalUnit', allowed: true, memberKinds: ['Identity', 'Principal', 'Resource'] },
        { to: 'LogicalApplication', allowed: false, memberKinds: ['Resource'] },
      ],
      usedIn: [{ kind: 'matrix', id: 'm1', name: 'Finance matrix' }],
    });
  });

  it('reads only a real tag: manual, of type Tag, and not the Tags root', async () => {
    queryOne.mockResolvedValueOnce(null);
    expect((await request(app).get(`/api/tags/${TAG}/conversion`)).status).toBe(404);
    const sql = queryOne.mock.calls[0][0];
    expect(sql).toContain(`c."contextType" = 'Tag' AND c.variant = 'manual'`);
    expect(sql).toContain(`'tagRoot'`);
  });

  it('400 on a malformed id, 500 when the read fails', async () => {
    expect((await request(app).get('/api/tags/nope/conversion')).status).toBe(400);
    expect(queryOne).not.toHaveBeenCalled();
    queryOne.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get(`/api/tags/${TAG}/conversion`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
  });
});

describe('POST /tags/:id/convert', () => {
  it('turns the tag into a top-level application: one UPDATE, both trees recounted, the change stamped', async () => {
    queryOne.mockResolvedValueOnce(tagRow());
    query.mockResolvedValueOnce({ rows: [converted] });
    const res = await request(app).post(`/api/tags/${TAG}/convert`).send({ to: 'LogicalApplication' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(converted);

    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual([TAG, 'LogicalApplication', 'LogicalApplication', null, 'Finance', 'ann@example.com']);
    expect(sql).toContain(`WHERE id = $1 AND "contextType" = 'Tag'`);
    expect(sql).toContain(`- 'tagColor'`);
    expect(sql).toContain(`jsonb_build_object('convertedFromTag', jsonb_build_object('by', $6::text, 'at', now()))`);
    expect(recalcMemberCountsForChain.mock.calls).toEqual([[ROOT], [TAG]]);
    expect(recordContextChange).toHaveBeenCalledWith(TAG, 'ann@example.com');
  });

  it('hangs it under an existing unit, with that unit\'s type, and a new name', async () => {
    queryOne.mockResolvedValueOnce(tagRow());
    queryOne.mockResolvedValueOnce({ id: PARENT, targetType: 'Resource', contextType: 'Department', category: 'OrganizationalUnit' });
    query.mockResolvedValueOnce({ rows: [{ ...converted, parentContextId: PARENT }] });
    const res = await request(app).post(`/api/tags/${TAG}/convert`)
      .send({ to: 'OrganizationalUnit', parentContextId: PARENT, name: ' Finance team ' });
    expect(res.status).toBe(200);
    expect(queryOne.mock.calls[1][1]).toEqual([PARENT]);
    expect(query.mock.calls[0][1]).toEqual([TAG, 'Department', 'OrganizationalUnit', PARENT, 'Finance team', 'ann@example.com']);
  });

  it('reads the parent\'s template from the nearest ancestor that has one', async () => {
    queryOne.mockResolvedValueOnce(tagRow());
    queryOne.mockResolvedValueOnce(null);
    await request(app).post(`/api/tags/${TAG}/convert`).send({ to: 'OrganizationalUnit', parentContextId: PARENT });
    const sql = queryOne.mock.calls[1][0];
    expect(sql).toContain('WITH RECURSIVE up AS');
    expect(sql).toContain('WHERE "contextCategory" IS NOT NULL ORDER BY depth LIMIT 1');
    expect(sql).toContain('CYCLE id SET');
  });

  it('a tag without a parent recounts only itself', async () => {
    queryOne.mockResolvedValueOnce(tagRow({ parentContextId: null }));
    query.mockResolvedValueOnce({ rows: [converted] });
    await request(app).post(`/api/tags/${TAG}/convert`).send({ to: 'LogicalApplication' });
    expect(recalcMemberCountsForChain.mock.calls).toEqual([[TAG]]);
  });

  it.each([
    ['a malformed parent id', { to: 'OrganizationalUnit', parentContextId: 'nope' }, 'Invalid parentContextId'],
    ['a parent id that is not text', { to: 'OrganizationalUnit', parentContextId: 7 }, 'Invalid parentContextId'],
    ['itself as parent', { to: 'OrganizationalUnit', parentContextId: TAG.toUpperCase() }, 'A context cannot be its own parent'],
    ['an unknown target', { to: 'Segment' }, 'to must be one of OrganizationalUnit, LogicalApplication'],
  ])('400 on %s, without writing', async (_what, body, message) => {
    queryOne.mockResolvedValueOnce(tagRow());
    const res = await request(app).post(`/api/tags/${TAG}/convert`).send(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: message });
    expect(query).not.toHaveBeenCalled();
    expect(recordContextChange).not.toHaveBeenCalled();
  });

  it('400 when the parent does not exist', async () => {
    queryOne.mockResolvedValueOnce(tagRow());
    queryOne.mockResolvedValueOnce(null);
    const res = await request(app).post(`/api/tags/${TAG}/convert`).send({ to: 'OrganizationalUnit', parentContextId: PARENT });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Parent context not found' });
    expect(query).not.toHaveBeenCalled();
  });

  it('409 for a tag with contexts under it', async () => {
    queryOne.mockResolvedValueOnce(tagRow({ hasChildren: true }));
    const res = await request(app).post(`/api/tags/${TAG}/convert`).send({ to: 'LogicalApplication' });
    expect(res.status).toBe(409);
    expect(query).not.toHaveBeenCalled();
  });

  it('409 when someone else converted it first, and nothing is recounted or stamped', async () => {
    queryOne.mockResolvedValueOnce(tagRow());
    query.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post(`/api/tags/${TAG}/convert`).send({ to: 'LogicalApplication' });
    expect(res.status).toBe(409);
    expect(recalcMemberCountsForChain).not.toHaveBeenCalled();
    expect(recordContextChange).not.toHaveBeenCalled();
  });

  it('404 for what is not a tag, 400 on a malformed id, 400 without a body', async () => {
    queryOne.mockResolvedValueOnce(null);
    expect((await request(app).post(`/api/tags/${TAG}/convert`).send({ to: 'LogicalApplication' })).status).toBe(404);
    expect((await request(app).post('/api/tags/nope/convert').send({ to: 'LogicalApplication' })).status).toBe(400);
    queryOne.mockResolvedValueOnce(tagRow());
    expect((await request(app).post(`/api/tags/${TAG}/convert`)).status).toBe(400);
  });

  it('500 with a generic message when the write fails', async () => {
    queryOne.mockResolvedValueOnce(tagRow());
    query.mockRejectedValueOnce(new Error('deadlock'));
    const res = await request(app).post(`/api/tags/${TAG}/convert`).send({ to: 'LogicalApplication' });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(errorSpy).toHaveBeenCalledWith('POST /tags/:id/convert failed:', 'deadlock');
  });
});
