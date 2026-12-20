// Unit tests for routes/businessRoleList.js — the Business roles list
// (GET /access-packages): access model, counts, sort, soft delete, tags and the
// tag filter. DB mocked (test-utils' manual mock); the added columns and the
// field list are in businessRoleList.columns.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

vi.mock('../db/connection.js');
vi.mock('../middleware/auth.js', () => ({ requirePermission: () => (_q, _s, next) => next() }));

const { query, queryOne } = await import('../db/connection.js');
const { default: router } = await import('./businessRoleList.js');
const app = mountRouter(router);

const RES = '11111111-1111-1111-1111-111111111111';

beforeEach(() => {
  query.mockReset();
  queryOne.mockReset();
});

describe('GET /access-packages', () => {
  it('200 lists access packages (no review table) and derives assignmentType', async () => {
    queryOne.mockResolvedValueOnce({ t: null }); // CertificationDecisions absent
    query
      .mockResolvedValueOnce({
        rows: [{
          id: RES, displayName: 'AP1', description: 'd',
          catalogName: 'Cat', catalogId: 1, totalAssignments: 5,
          tagString: 'aaaaaaaa-0000-4000-8000-000000000001:Finance:#3b82f6|aaaaaaaa-0000-4000-8000-000000000002:High privilege:#ef4444',
          policyCount: 1, autoAddCount: 1, autoRemoveOnlyCount: 0,
          hasReviewConfigured: true,
        }],
      })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages?search=ap&sortCol=catalog&sortDir=desc');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.data[0]).toMatchObject({ id: RES, assignmentType: 'Auto-assigned' });
    expect(res.body.data[0].tags).toEqual([
      { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Finance', color: '#3b82f6' },
      { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'High privilege', color: '#ef4444' },
    ]);
    expect(res.body.data[0]).not.toHaveProperty('category');
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toMatch(/ORDER BY catalogName DESC/);
    // The tags are the resource tags of the role, read like the Resources list reads them.
    expect(sql).toContain(`JOIN "GraphTags" t ON ta."tagId" = t.id AND t."entityType" IN ('resource', 'group')`);
    expect(sql).toContain('WHERE ta."entityId" = UPPER(ap.id::text)');
  });

  it.each([
    [{ policyCount: 2, autoAddCount: 1, autoRemoveOnlyCount: 0 }, 'Both'],
    [{ policyCount: 2, autoAddCount: 1, autoRemoveOnlyCount: 1 }, 'Both'],
    [{ policyCount: 1, autoAddCount: 0, autoRemoveOnlyCount: 1 }, 'Request-based with auto-removal'],
    [{ policyCount: 0, autoAddCount: 0, autoRemoveOnlyCount: 0 }, null],
  ])('labels policy counts %j as %s', async (counts, label) => {
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockResolvedValueOnce({ rows: [{ id: RES, displayName: 'AP', ...counts }] }).mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages');
    expect(res.body.data[0].assignmentType).toBe(label);
  });

  it('sends how many people hold each role and how many resources it contains', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query
      .mockResolvedValueOnce({ rows: [{ id: RES, displayName: 'AP1', totalAssignments: 3, userCount: 2, resourceCount: 7 }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages');
    expect(res.body.data[0]).toMatchObject({ userCount: 2, resourceCount: 7 });
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain('COUNT(DISTINCT a."principalId")');
    expect(sql).toContain('a."resourceId" = ap.id');
    expect(sql).toContain('rrs."parentResourceId" = ap.id');
  });

  it('counts are 0 when the row carries none', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockResolvedValueOnce({ rows: [{ id: RES, displayName: 'AP1' }] }).mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages');
    expect(res.body.data[0]).toMatchObject({ userCount: 0, resourceCount: 0 });
  });

  it.each([
    ['userCount', 'ORDER BY "userCount" DESC'],
    ['resourceCount', 'ORDER BY "resourceCount" DESC'],
    ['totalAssignments', 'ORDER BY "totalAssignments" DESC'],
  ])('sorts on %s by its quoted column', async (sortCol, order) => {
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockResolvedValue({ rows: [] });
    await request(app).get(`/api/access-packages?sortCol=${sortCol}&sortDir=desc`);
    expect(String(query.mock.calls[0][0])).toContain(order);
  });

  it.each([['asc', 'ASC'], ['desc', 'DESC']])('sorts on tags (%s) by the role tag names, untagged last', async (dir, word) => {
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockResolvedValue({ rows: [] });
    await request(app).get(`/api/access-packages?sortCol=tags&sortDir=${dir}`);
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toMatch(new RegExp(`ORDER BY \\(SELECT string_agg\\(tg\\."name"[\\s\\S]*tcm\\."memberType" = 'Resource' AND tcm\\."memberId" = ap\\.id\\) ${word} NULLS LAST, ap\\.id\\s+LIMIT`));
  });

  it('another sort has no NULLS LAST tie-break', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockResolvedValue({ rows: [] });
    await request(app).get('/api/access-packages?sortCol=userCount&sortDir=desc');
    expect(String(query.mock.calls[0][0])).toMatch(/ORDER BY "userCount" DESC\s+LIMIT/);
  });

  it('an inherited property name as sortCol falls back to displayName (SEC-2026-09 L-15)', async () => {
    for (const sortCol of ['constructor', 'toString', '__proto__']) {
      queryOne.mockReset();
      query.mockReset();
      queryOne.mockResolvedValueOnce(null);
      query.mockResolvedValue({ rows: [] });
      const res = await request(app).get(`/api/access-packages?sortCol=${sortCol}&sortDir=desc`);
      expect(res.status, sortCol).toBe(200);
      // The page query (LIMIT/OFFSET), not the catalog join's own inner ORDER BY.
      const sqls = query.mock.calls.map((c) => String(c[0])).filter((q) => /OFFSET/.test(q));
      expect(sqls.length, sortCol).toBeGreaterThan(0);
      for (const q of sqls) {
        expect(q, sortCol).toMatch(/ORDER BY ap."displayName" DESC/);
        expect(q, sortCol).not.toMatch(/function|native code/);
      }
    }
  });

  it('200 with review table present; a role with no tags has none', async () => {
    queryOne.mockResolvedValueOnce({ t: 'CertificationDecisions' });
    query
      .mockResolvedValueOnce({
        rows: [{
          id: RES, displayName: 'AP2', description: null,
          catalogName: null, catalogId: null, totalAssignments: 0,
          tagString: null,
          policyCount: 0, autoAddCount: 0, autoRemoveOnlyCount: 0,
          hasReviewConfigured: false,
          complianceStatus: 'In Progress', daysOverdue: 0,
        }],
      })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages');
    expect(res.status).toBe(200);
    // totalAssignments=0 + In Progress => complianceStatus suppressed to null
    expect(res.body.data[0].complianceStatus).toBeNull();
    expect(res.body.data[0].tags).toEqual([]);
  });

  it('200 derives Request-based assignmentType', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query
      .mockResolvedValueOnce({
        rows: [{
          id: RES, displayName: 'AP3', totalAssignments: 1,
          policyCount: 2, autoAddCount: 0, autoRemoveOnlyCount: 0,
        }],
      })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages');
    expect(res.status).toBe(200);
    expect(res.body.data[0].assignmentType).toBe('Request-based');
  });

  // Soft delete (migration 040): a business role deleted in the source stays as
  // history. Hidden by default, revealed — with its deletedAt — on request.
  it('hides deleted business roles by default and counts only live assignments', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query
      .mockResolvedValueOnce({ rows: [{ id: RES, displayName: 'AP', totalAssignments: 1, policyCount: 0 }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages');
    expect(res.status).toBe(200);
    const [dataSql] = query.mock.calls[0];
    const [countSql] = query.mock.calls[1];
    expect(dataSql).toMatch(/ap\."deletedAt" IS NULL/);
    expect(countSql).toMatch(/ap\."deletedAt" IS NULL/);
    expect(dataSql).toMatch(/ra\."deletedAt" IS NULL/);
    expect(dataSql).toMatch(/pr\."deletedAt" IS NULL/);
    expect(res.body.data[0].deletedAt).toBeNull();
  });

  it('?includeDeleted=true drops the filter and returns deletedAt', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query
      .mockResolvedValueOnce({ rows: [{ id: RES, displayName: 'AP', deletedAt: '2026-10-01T00:00:00.000Z', totalAssignments: 0, policyCount: 0 }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages?includeDeleted=true');
    expect(res.status).toBe(200);
    expect(query.mock.calls[0][0]).not.toMatch(/ap\."deletedAt" IS NULL/);
    expect(query.mock.calls[1][0]).not.toMatch(/ap\."deletedAt" IS NULL/);
    // Live-assignment counting does not depend on the toggle.
    expect(query.mock.calls[0][0]).toMatch(/ra\."deletedAt" IS NULL/);
    expect(res.body.data[0].deletedAt).toBe('2026-10-01T00:00:00.000Z');
  });

  it('?tagId= keeps the roles carrying that tag, in the list and in the count', async () => {
    const TAG = 'AAAAAAAA-0000-4000-8000-000000000001';
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ total: 0 }] });
    await request(app).get(`/api/access-packages?tagId=${TAG}&search=pay`);
    const [dataSql, dataParams] = query.mock.calls[0];
    const [countSql, countParams] = query.mock.calls[1];
    const filter = 'EXISTS (SELECT 1 FROM "ContextMembers" tm WHERE tm."contextId" = $2::uuid AND tm."memberId" = ap.id)';
    expect(dataSql).toContain(filter);
    expect(countSql).toContain(filter);
    expect(dataParams[1]).toBe(TAG.toLowerCase());
    expect(countParams).toEqual(['%pay%', TAG.toLowerCase()]);
  });

  it('?tagId= that is not a uuid matches nothing instead of being ignored', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ total: 0 }] });
    await request(app).get("/api/access-packages?tagId=1' OR '1'='1");
    const [dataSql, dataParams] = query.mock.calls[0];
    expect(dataSql).toMatch(/AND FALSE/);
    expect(dataSql).not.toContain('ContextMembers" tm');
    expect(dataParams.some(p => String(p).includes('OR'))).toBe(false);
  });

  it('reads no category table any more (migration 132 turned them into tags)', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ total: 0 }] });
    await request(app).get('/api/access-packages?categoryId=2&uncategorized=true&sortCol=category');
    for (const [sql] of query.mock.calls) expect(sql).not.toMatch(/GovernanceCategor/);
    expect(String(query.mock.calls[0][0])).toMatch(/ORDER BY ap."displayName" ASC/);
  });

  it('500 when the data query rejects', async () => {
    queryOne.mockResolvedValueOnce({ t: null });
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/api/access-packages');
    expect(res.status).toBe(500);
  });
});
