// Coverage unit tests for routes/contexts.js — exercises the happy paths,
// guards, and error branches of every endpoint with the DB, the member-count
// helper, and the plugin runner all mocked. Complements contexts.test.js
// (which pins POST /contexts validation) without duplicating its cases.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

vi.mock('../db/connection.js');   // picks up src/db/__mocks__/connection.js
import { query, queryOne } from '../db/connection.js';
// Auth gate is asserted elsewhere; passthrough here so we reach the logic.
vi.mock('../middleware/auth.js', () => ({
  requirePermission: () => (_req, _res, next) => next(),
}));
// Member-count roll-up touches the DB; stub it out so handlers don't error.
const recalcMemberCountsForChain = vi.fn(async () => {});
// The pure SQL fragments (liveMemberSql, used by the workbench's member query) stay real.
vi.mock('../contexts/memberCounts.js', async (orig) => ({
  ...(await orig()),
  recalcMemberCountsForChain: (...a) => recalcMemberCountsForChain(...a),
}));
// Plugin runner — never actually queue/execute a run.
const enqueueRun = vi.fn();
vi.mock('../contexts/plugins/runner.js', () => ({
  enqueueRun: (...a) => enqueueRun(...a),
}));

// Organisation knowledge (featureFlags.js) on, unless a test switches it off —
// read from a variable so it never takes one of the staged queryOne answers.
let orgKnowledge = true;
vi.mock('../featureFlags.js', async (orig) => ({
  ...(await orig()),
  orgKnowledgeEnabled: async () => orgKnowledge,
}));

const { OWNER_JOIN, OWNER_COLUMNS } = await import('./contexts/read.js');
const { default: router } = await import('./contexts.js');
const app = mountRouter(router);

const ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const ID2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const ID3 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

beforeEach(() => {
  orgKnowledge = true;
  query.mockReset();
  queryOne.mockReset();
  recalcMemberCountsForChain.mockReset();
  enqueueRun.mockReset();
});

// ─── GET /contexts (list roots) ──────────────────────────────────────
describe('GET /contexts', () => {
  it('returns the root contexts', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: ID, displayName: 'Root' }] })
      .mockResolvedValueOnce({ rows: [{ of: ID, id: ID2, targetType: 'Resource', displayName: 'Root', totalMemberCount: 3 }] });
    const res = await request(app).get('/api/contexts');
    expect(res.status).toBe(200);
    // Each root says which trees hold the same unit as another kind of member.
    expect(res.body).toEqual({ data: [{ id: ID, displayName: 'Root', sameUnitAs: [{ id: ID2, targetType: 'Resource', displayName: 'Root', totalMemberCount: 3 }] }], total: 1 });
    expect(query.mock.calls[1][0]).toContain('SameUnitAs');
    expect(query.mock.calls[1][1]).toEqual([[ID]]);
  });

  it('a search lists the matches without their linked trees', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/contexts?search=Root');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('applies targetType / variant / contextType / scopeSystemId filters', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .get('/api/contexts?targetType=Principal&variant=manual&contextType=Department&scopeSystemId=7');
    expect(res.status).toBe(200);
    // Four filters + the IS NULL clause should be present in the WHERE.
    const sql = query.mock.calls[0][0];
    expect(sql).toContain('targetType');
    expect(query.mock.calls[0][1]).toEqual(['Principal', 'manual', 'Department', 7]);
  });

  it('ignores invalid filter values', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/contexts?targetType=Bogus&variant=nope&scopeSystemId=abc');
    expect(query.mock.calls[0][1]).toEqual([]);
  });

  it('500 when the query rejects', async () => {
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/api/contexts');
    expect(res.status).toBe(500);
  });

  // The owner is resolved in the query, not by the browser: 1,500 logical
  // applications each firing their own lookup is a thousand round-trips on real
  // data. The resolution itself is pinned against a real database in
  // contract-tests/contexts-routes.contract.test.js.
  it('resolves the owner in the query and hands the principal back with the row', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: ID, ownerUserId: 'IIQ-4711', ownerPrincipalId: ID2, ownerDisplayName: 'Leo M. Cohen' }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get('/api/contexts');
    expect(query.mock.calls[0][0]).toContain(OWNER_JOIN);
    expect(query.mock.calls[0][0]).toContain(OWNER_COLUMNS);
    expect(res.body.data[0]).toMatchObject({ ownerPrincipalId: ID2, ownerDisplayName: 'Leo M. Cohen', ownerUserId: 'IIQ-4711' });
  });

  // A logical application sits under its catalogue, so a search that only
  // looked at the roots would never find the one with this CMDB reference.
  it('a search looks at every level, capped, and returns the parent', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/contexts?search=Payroll&contextType=Application');
    const [sql, params] = query.mock.calls[0];
    expect(sql).not.toContain('"parentContextId" IS NULL');
    expect(sql).toContain('c."parentContextId", c."extendedAttributes"');
    expect(sql).toMatch(/LIMIT 1000\s*$/);
    expect(params).toEqual(['Application', '%Payroll%']);
  });

  it('a normal search matches name / description / external id, not the attributes', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: ID, displayName: 'Payroll', extendedAttributes: { cmdb: 'CI001' } }] });
    const res = await request(app).get('/api/contexts?search=CI001');
    const sql = query.mock.calls[0][0];
    expect(sql).toContain('c."externalId" ILIKE $1');
    expect(sql).not.toContain('ia_search_text');
    expect(res.body.data[0].matchedOn).toBeUndefined();
  });

  it('an extended search finds a CMDB reference in extendedAttributes and says where', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: ID, displayName: 'Payroll', extendedAttributes: { 'CMDB Reference': 'CI0012345' } }] });
    const res = await request(app).get('/api/contexts?search=ci0012345&extendedSearch=true');
    expect(query.mock.calls[0][0]).toContain('public.ia_search_text(ARRAY[c."id"::text');
    expect(res.body).toEqual({
      data: [{ id: ID, displayName: 'Payroll', extendedAttributes: { 'CMDB Reference': 'CI0012345' }, matchedOn: ['CMDB Reference'] }],
      total: 1,
    });
  });

  it('without a search the list stays roots-only and unlimited', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/contexts?extendedSearch=true');
    const sql = query.mock.calls[0][0];
    expect(sql).toContain('c."parentContextId" IS NULL');
    expect(sql).not.toContain('LIMIT 1000');
    expect(sql).not.toContain('c."extendedAttributes"');
  });

  // The tree selector groups roots by template, so the list must carry the
  // category and filter on it; the matrix's "By Manager Hierarchy" sort lists
  // roots by the plugin that produced them.
  it('returns contextCategory and filters on a valid ?contextCategory', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: ID, contextCategory: 'LogicalApplication' }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get('/api/contexts?contextCategory=LogicalApplication');
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('c."contextCategory",');
    expect(sql).toContain('c."contextCategory" = $1');
    expect(params).toEqual(['LogicalApplication']);
    expect(res.body.data[0].contextCategory).toBe('LogicalApplication');
  });

  it('ignores a ?contextCategory outside the four templates', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/contexts?contextCategory=Department');
    const [sql, params] = query.mock.calls[0];
    expect(sql).not.toContain('"contextCategory" =');
    expect(params).toEqual([]);
  });

  it('filters on the producing plugin with ?sourceAlgorithm', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/contexts?sourceAlgorithm=manager-hierarchy');
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('a.name = $1');
    expect(params).toEqual(['manager-hierarchy']);
  });
});

// ─── GET /contexts/tree ──────────────────────────────────────────────
describe('GET /contexts/tree', () => {
  it('returns [] when there are no rows', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get('/api/contexts/tree');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('nests children under parents and sorts by totalMemberCount', async () => {
    query.mockResolvedValueOnce({ rows: [
      { id: ID, parentContextId: null, displayName: 'Root', totalMemberCount: 5 },
      { id: ID2, parentContextId: ID, displayName: 'Child B', totalMemberCount: 1 },
      { id: ID3, parentContextId: ID, displayName: 'Child A', totalMemberCount: 9 },
    ] });
    const res = await request(app).get('/api/contexts/tree');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].id).toBe(ID);
    // Larger subtree (Child A, 9) bubbles before Child B (1).
    expect(res.body[0].children.map(c => c.id)).toEqual([ID3, ID2]);
  });

  it('400 when the root id is malformed', async () => {
    const res = await request(app).get('/api/contexts/tree?root=not-a-uuid');
    expect(res.status).toBe(400);
  });

  it('returns the requested subtree when root is valid', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: ID, parentContextId: null, displayName: 'R', totalMemberCount: 0 }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/contexts/tree?root=${ID}`);
    expect(res.status).toBe(200);
    expect(res.body[0].id).toBe(ID);
    expect(res.body[0].sameUnitAs).toEqual([]);
    expect(query.mock.calls[0][1]).toEqual([ID]);
  });

  it('500 when the query rejects', async () => {
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/api/contexts/tree');
    expect(res.status).toBe(500);
  });
});

// ─── GET /contexts/:id ───────────────────────────────────────────────
describe('GET /contexts/:id', () => {
  it('400 on a malformed id', async () => {
    const res = await request(app).get('/api/contexts/not-a-uuid');
    expect(res.status).toBe(400);
  });

  it('404 when the context is not found', async () => {
    queryOne.mockResolvedValueOnce(null); // attr lookup
    const res = await request(app).get(`/api/contexts/${ID}`);
    expect(res.status).toBe(404);
  });

  it('returns attributes, members, sub-contexts and roles', async () => {
    queryOne.mockResolvedValueOnce({ id: ID, targetType: 'Identity', displayName: 'X', contextCategory: 'OrganizationalUnit' }); // attr
    query.mockResolvedValueOnce({ rows: [{ id: 'm1', displayName: 'Member' }] }); // loadMembers data
    query.mockResolvedValueOnce({ rows: [{ id: ID2, displayName: 'Sub' }] }); // subs
    query.mockResolvedValueOnce({ rows: [{ id: ID3, role: 'Accountable', principalId: 'p1', identityId: null, displayName: 'Boss', addedBy: 'algorithm' }] }); // roles
    const res = await request(app).get(`/api/contexts/${ID}`);
    expect(res.status).toBe(200);
    expect(res.body.attributes).toMatchObject({ id: ID, contextCategory: 'OrganizationalUnit' });
    expect(res.body.members).toEqual([{ id: 'm1', displayName: 'Member', overridden: null, tags: [] }]);
    expect(res.body.attributes.overriddenMemberCount).toBe(0);
    // An organizational unit without a work type is formal structure (contexts/unitKinds.js).
    expect(res.body.attributes.unitFamily).toBe('formal');
    expect(res.body.subContexts).toEqual([{ id: ID2, displayName: 'Sub' }]);
    expect(res.body.roles).toEqual([{ id: ID3, role: 'Accountable', principalId: 'p1', identityId: null, displayName: 'Boss', addedBy: 'algorithm' }]);
    expect(query.mock.calls[2][0]).toContain('FROM "ContextRoles" r');
    expect(query.mock.calls[2][1]).toEqual([ID]);
    // The detail header is where the owner is shown, so the detail query must
    // resolve it too — not only the roots list.
    expect(queryOne.mock.calls[0][0]).toContain(OWNER_JOIN);
    expect(queryOne.mock.calls[0][0]).toContain(OWNER_COLUMNS);
  });

  it('returns empty members for an unknown targetType (no member table)', async () => {
    queryOne.mockResolvedValueOnce({ id: ID, targetType: 'Mystery' }); // attr
    query.mockResolvedValueOnce({ rows: [] }); // subs (loadMembers short-circuits)
    query.mockResolvedValueOnce({ rows: [] }); // roles
    const res = await request(app).get(`/api/contexts/${ID}`);
    expect(res.status).toBe(200);
    expect(res.body.members).toEqual([]);
    expect(res.body.roles).toEqual([]);
  });

  it('500 when the attr query rejects', async () => {
    queryOne.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get(`/api/contexts/${ID}`);
    expect(res.status).toBe(500);
  });

  it('a context of an uploaded list carries where it came from: its first and latest upload', async () => {
    queryOne.mockResolvedValueOnce({ id: ID, targetType: 'Mystery', scopeSystemId: 3, scopeSystemType: 'Upload' });
    query.mockResolvedValueOnce({ rows: [
      { which: 'first', fileName: 'klanten.xlsx', uploadedBy: 'a@x.nl', uploadedAt: '2026-10-01T10:00:00.000Z' },
      { which: 'last', fileName: 'klanten-v2.xlsx', uploadedBy: 'b@x.nl', uploadedAt: '2026-10-20T10:00:00.000Z' },
    ] });
    query.mockResolvedValueOnce({ rows: [] }); // subs
    query.mockResolvedValueOnce({ rows: [] }); // roles
    const res = await request(app).get(`/api/contexts/${ID}`);
    expect(res.status).toBe(200);
    expect(res.body.attributes).toMatchObject({
      uploadedFrom: 'klanten.xlsx', uploadedBy: 'a@x.nl', uploadedAt: '2026-10-01T10:00:00.000Z',
      lastUploadFile: 'klanten-v2.xlsx', lastUploadBy: 'b@x.nl', lastUploadAt: '2026-10-20T10:00:00.000Z',
    });
    expect(query.mock.calls[0][0]).toContain('FROM "ContextUploads"');
    expect(query.mock.calls[0][1]).toEqual([3]);
    expect(queryOne.mock.calls[0][0]).toContain('s."systemType" AS "scopeSystemType"');
  });

  it('a context of any other source does not look for uploads', async () => {
    queryOne.mockResolvedValueOnce({ id: ID, targetType: 'Mystery', scopeSystemId: 3, scopeSystemType: 'EntraID' });
    query.mockResolvedValue({ rows: [] });
    const res = await request(app).get(`/api/contexts/${ID}`);
    expect(res.status).toBe(200);
    expect(res.body.attributes.uploadedFrom).toBeUndefined();
    expect(query.mock.calls.some(c => c[0].includes('ContextUploads'))).toBe(false);
  });
});

// ─── GET /contexts/:id/members ───────────────────────────────────────
describe('GET /contexts/:id/members', () => {
  it('400 on a malformed id', async () => {
    const res = await request(app).get('/api/contexts/nope/members');
    expect(res.status).toBe(400);
  });

  it('404 when the context is not found', async () => {
    queryOne.mockResolvedValueOnce(null); // targetType lookup
    const res = await request(app).get(`/api/contexts/${ID}/members`);
    expect(res.status).toBe(404);
  });

  it('returns paginated members with total', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal' }); // targetType lookup
    query.mockResolvedValueOnce({ rows: [{ id: 'm1', displayName: 'P' }] }); // data rows
    queryOne.mockResolvedValueOnce({ current: 1, overridden: 0 }); // count
    const res = await request(app).get(`/api/contexts/${ID}/members?limit=10&offset=0`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [{ id: 'm1', displayName: 'P', overridden: null, tags: [] }], total: 1, overriddenCount: 0 });
  });

  it('while organisation knowledge is off: plain membership — every member, none marked former, no claim facts', async () => {
    orgKnowledge = false;
    queryOne.mockResolvedValueOnce({ targetType: 'Principal', contextCategory: 'OrganizationalUnit' });
    query.mockResolvedValueOnce({ rows: [
      { id: 'm1', displayName: 'Stays', overrideClaimId: null },
      { id: 'm2', displayName: 'Marked former', overrideClaimId: 'c1', overrideSource: 'Upload', overrideBy: 'a', overrideAt: 'now' },
    ] });
    queryOne.mockResolvedValueOnce({ current: 1, overridden: 1 });
    const res = await request(app).get(`/api/contexts/${ID}/members`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: [{ id: 'm1', displayName: 'Stays', overridden: null, tags: [] }, { id: 'm2', displayName: 'Marked former', overridden: null, tags: [] }],
      total: 2, overriddenCount: 0,
    });
    // The page is read WITHOUT the "not marked former" filter, and no claim facts are read.
    expect(query.mock.calls[0][0]).not.toContain('AND o.id IS NULL');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('honours search + include=descendants', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Identity' });
    query.mockResolvedValueOnce({ rows: [] });
    queryOne.mockResolvedValueOnce({ current: 0, overridden: 0 });
    const res = await request(app).get(`/api/contexts/${ID}/members?search=foo&include=descendants`);
    expect(res.status).toBe(200);
    // search param is appended → data query carries the %foo% bind.
    expect(query.mock.calls[0][1]).toContain('%foo%');
  });

  it('treats LIKE wildcards in search as literal characters (SEC-2026-09 L-14)', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Identity' });
    query.mockResolvedValueOnce({ rows: [] });
    queryOne.mockResolvedValueOnce({ current: 0, overridden: 0 });
    const res = await request(app).get(`/api/contexts/${ID}/members?search=${encodeURIComponent('j_doe%')}`);
    expect(res.status).toBe(200);
    const [sql, params] = query.mock.calls[0];
    expect(params).toContain('%j\\_doe\\%%');
    expect(params).not.toContain('%j_doe%%');
    expect(sql).toContain(`m."displayName" ILIKE $${params.indexOf('%j\\_doe\\%%') + 1} ESCAPE '\\'`);
  });

  it('500 when the data query rejects', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal' });
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get(`/api/contexts/${ID}/members`);
    expect(res.status).toBe(500);
  });

  // uuid = uuid, so the ContextMembers / entity indexes stay usable. A text cast
  // on both sides forced a nested loop over every entity × every member.
  it.each([
    ['Resource', 'Resources'],
    ['Principal', 'Principals'],
    ['Identity', 'Identities'],
  ])('joins %s members on the typed id in both the page and the count query', async (targetType, table) => {
    queryOne.mockResolvedValueOnce({ targetType });
    query.mockResolvedValueOnce({ rows: [] });
    queryOne.mockResolvedValueOnce({ current: 0, overridden: 0 });
    const res = await request(app).get(`/api/contexts/${ID}/members?limit=50&offset=50000`);
    expect(res.status).toBe(200);
    const dataSql = query.mock.calls[0][0];
    const countSql = queryOne.mock.calls[1][0];
    for (const sql of [dataSql, countSql]) {
      expect(sql).toContain(`JOIN "${table}" m ON m.id = cm."memberId"`);
      // The join and filter stay on the typed id (an index); a cast in the select list is no join.
      expect(sql).not.toMatch(/(m\.id|"memberId")::text/);
    }
    expect(dataSql).toContain('LIMIT 50 OFFSET 50000');
  });

  // The members table shows email / job title / type / status — the page query
  // must select them, or every row reads "-" (it once returned the name only).
  it.each([
    ['Principal', 'm.email, m."jobTitle", m."principalType", m."accountEnabled"'],
    ['Identity', 'm.email, m."jobTitle", m.department'],
    ['Resource', 'm."resourceType", m.description, m.enabled'],
  ])('selects the shown columns for %s members', async (targetType, columns) => {
    queryOne.mockResolvedValueOnce({ targetType });
    query.mockResolvedValueOnce({ rows: [] });
    queryOne.mockResolvedValueOnce({ current: 0, overridden: 0 });
    await request(app).get(`/api/contexts/${ID}/members?include=descendants`);
    expect(query.mock.calls[0][0]).toContain(`m.id, m."displayName", ${columns},`);
  });

  it('gives resource members their holder count and owner, without their raw attributes', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Resource' });
    query.mockImplementation(async (sql) => {
      if (sql.includes('FROM "ContextMembers" cm')) {
        return { rows: [{ id: ID2, displayName: 'ENT_A', resourceType: 'Entitlement', extendedAttributes: { ownerName: 'Gone Person' } }] };
      }
      if (sql.includes('AS "holderCount"')) return { rows: [{ id: ID2, holderCount: 7 }] };
      return { rows: [] }; // owner links
    });
    queryOne.mockResolvedValueOnce({ current: 1, overridden: 0 });
    const res = await request(app).get(`/api/contexts/${ID}/members`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{
      id: ID2, displayName: 'ENT_A', resourceType: 'Entitlement',
      holderCount: 7, businessRoles: [], ownerDisplayName: 'Gone Person', ownerEmployeeId: null, ownerEmail: null,
      ownerPrincipalId: null, overridden: null, tags: [],
    }]);
    // Page, holders, owner links, business roles — no read per row, and no reference read without an ownerId.
    expect(query).toHaveBeenCalledTimes(4);
  });

  it('adds nothing to members that are not resources', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal' });
    query.mockResolvedValueOnce({ rows: [{ id: 'm1', displayName: 'P' }] });
    queryOne.mockResolvedValueOnce({ current: 1, overridden: 0 });
    const res = await request(app).get(`/api/contexts/${ID}/members`);
    expect(res.body.data).toEqual([{ id: 'm1', displayName: 'P', overridden: null, tags: [] }]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('leaves a member a decision marked former out of the current members, and says how many', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal' });
    query.mockResolvedValueOnce({ rows: [{ id: 'm1', displayName: 'Bea Bakker', overrideClaimId: null }] });
    queryOne.mockResolvedValueOnce({ current: 11, overridden: 1 });
    const res = await request(app).get(`/api/contexts/${ID}/members`);
    expect(res.body).toEqual({ data: [{ id: 'm1', displayName: 'Bea Bakker', overridden: null, tags: [] }], total: 11, overriddenCount: 1 });
    const [sql] = query.mock.calls[0];
    expect(sql).toContain('LEFT JOIN "ContextMemberOverrides" o ON o."contextId" = cm."contextId" AND o."memberId" = cm."memberId"');
    expect(sql).toMatch(/AND o\.id IS NULL\s+\) page\s+ORDER BY "displayName" ASC, "id" ASC/);
    expect(queryOne.mock.calls[1][0]).toContain('COUNT(*) FILTER (WHERE o.id IS NOT NULL)::int AS overridden');
  });

  it('?includeOverridden=true lists them too, each with the decision, and counts them in the total', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal' });
    query.mockResolvedValueOnce({ rows: [
      { id: 'm1', displayName: 'Bea Bakker', overrideClaimId: null },
      { id: 'm2', displayName: 'Led Ledeboer', overrideClaimId: 'cl-1', overrideSource: 'Klanten (upload)', overrideBy: 'analyst@example.test', overrideAt: '2026-10-23T10:00:00.000Z' },
    ] });
    queryOne.mockResolvedValueOnce({ current: 11, overridden: 1 });
    const res = await request(app).get(`/api/contexts/${ID}/members?includeOverridden=true`);
    expect(res.body.total).toBe(12);
    expect(res.body.overriddenCount).toBe(1);
    expect(res.body.data[1]).toEqual({ id: 'm2', displayName: 'Led Ledeboer',
      overridden: { by: 'analyst@example.test', at: '2026-10-23T10:00:00.000Z', overrides: 'Klanten (upload)', claimId: 'cl-1' }, tags: [] });
    expect(query.mock.calls[0][0]).not.toContain('o.id IS NULL');
  });

  it('on a unit of accounts the members are as the source lists them: no claims are read (that is GET …/people)', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal', contextCategory: 'OrganizationalUnit' });
    query.mockResolvedValueOnce({ rows: [{ id: ID2, displayName: 'Jan Smit' }, { id: ID3, displayName: 'Piet de Vries' }] });
    queryOne.mockResolvedValueOnce({ current: 2, overridden: 0 });
    const res = await request(app).get(`/api/contexts/${ID}/members`);
    expect(query).toHaveBeenCalledTimes(1);
    expect(res.body.data.map(m => [m.displayName, m.interview])).toEqual([['Jan Smit', undefined], ['Piet de Vries', undefined]]);
  });

  // Every kind of member has a uuid id, so the join compares uuid with uuid and
  // keeps both indexes usable; a text cast on either side hides them.
  it.each([
    ['Identity', 'Identities'], ['Resource', 'Resources'], ['Principal', 'Principals'],
  ])('joins %s members on their uuid, without a text cast', async (targetType, table) => {
    queryOne.mockResolvedValueOnce({ targetType });
    query.mockResolvedValueOnce({ rows: [] });
    queryOne.mockResolvedValueOnce({ current: 0, overridden: 0 });
    await request(app).get(`/api/contexts/${ID}/members`);
    expect(query.mock.calls[0][0]).toContain(`JOIN "${table}" m ON m.id = cm."memberId"`);
    expect(query.mock.calls[0][0]).not.toContain('::text = cm.');
  });

  // Contexts are generated views of current state: a soft-deleted principal or
  // resource drops out of the page AND the total. Identities have no tombstone
  // column, so their queries must not reference one.
  it.each([
    ['Principal', true],
    ['Resource', true],
    ['Identity', false],
  ])('filters soft-deleted %s members out of the page and the total: %s', async (targetType, live) => {
    queryOne.mockResolvedValueOnce({ targetType });
    query.mockResolvedValueOnce({ rows: [] });
    queryOne.mockResolvedValueOnce({ total: 0 });
    await request(app).get(`/api/contexts/${ID}/members`);
    for (const sql of [query.mock.calls[0][0], queryOne.mock.calls[1][0]]) {
      if (live) expect(sql).toContain(`cm."memberType" = '${targetType}' AND m."deletedAt" IS NULL`);
      else expect(sql).not.toContain('deletedAt');
    }
  });
});

// ─── POST /contexts (create — happy path beyond contexts.test.js) ────
describe('POST /contexts', () => {
  it('201 with a valid parent of the same targetType', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal' }); // parent lookup
    query.mockResolvedValueOnce({}); // INSERT
    queryOne.mockResolvedValueOnce({ id: 'new', displayName: 'Eng' }); // SELECT back
    const res = await request(app).post('/api/contexts').send({
      targetType: 'Principal', contextType: 'Department', displayName: 'Eng', parentContextId: ID,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 'new' });
  });

  it('500 when the INSERT rejects', async () => {
    query.mockRejectedValueOnce(new Error('boom')); // INSERT
    const res = await request(app).post('/api/contexts').send({
      targetType: 'Principal', contextType: 'Department', displayName: 'Eng',
    });
    expect(res.status).toBe(500);
  });

  // The template (contextCategory) is the last bound value of the INSERT.
  const insertedCategory = () => query.mock.calls[0][1].at(-1);

  it('stores the given contextCategory', async () => {
    query.mockResolvedValueOnce({});
    queryOne.mockResolvedValueOnce({ id: 'new' });
    const res = await request(app).post('/api/contexts').send({
      targetType: 'Resource', contextType: 'Application', displayName: 'Payroll', contextCategory: 'LogicalApplication',
    });
    expect(res.status).toBe(201);
    expect(query.mock.calls[0][0]).toContain('"contextCategory"');
    expect(insertedCategory()).toBe('LogicalApplication');
  });

  it('defaults the contextCategory to the parent\'s when a parent is given', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal', contextCategory: 'OrganizationalUnit' }); // parent
    query.mockResolvedValueOnce({});
    queryOne.mockResolvedValueOnce({ id: 'new' });
    const res = await request(app).post('/api/contexts').send({
      targetType: 'Principal', contextType: 'Department', displayName: 'Eng', parentContextId: ID,
    });
    expect(res.status).toBe(201);
    expect(insertedCategory()).toBe('OrganizationalUnit');
  });

  it('a given contextCategory wins over the parent\'s', async () => {
    queryOne.mockResolvedValueOnce({ targetType: 'Principal', contextCategory: 'OrganizationalUnit' });
    query.mockResolvedValueOnce({});
    queryOne.mockResolvedValueOnce({ id: 'new' });
    await request(app).post('/api/contexts').send({
      targetType: 'Principal', contextType: 'Location', displayName: 'Utrecht', parentContextId: ID, contextCategory: 'Segment',
    });
    expect(insertedCategory()).toBe('Segment');
  });

  it('stores null (Other) without a parent or a category', async () => {
    query.mockResolvedValueOnce({});
    queryOne.mockResolvedValueOnce({ id: 'new' });
    await request(app).post('/api/contexts').send({ targetType: 'Principal', contextType: 'Department', displayName: 'Eng' });
    expect(insertedCategory()).toBeNull();
  });

  it('400 on a contextCategory outside the four templates, nothing written', async () => {
    const res = await request(app).post('/api/contexts').send({
      targetType: 'Principal', contextType: 'Department', displayName: 'Eng', contextCategory: 'Department',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/OrganizationalUnit, LogicalApplication, Tag, Segment/);
    expect(query).not.toHaveBeenCalled();
  });
});

// ─── PATCH /contexts/:id ─────────────────────────────────────────────
describe('PATCH /contexts/:id', () => {
  it('400 on a malformed id', async () => {
    const res = await request(app).patch('/api/contexts/nope').send({ displayName: 'X' });
    expect(res.status).toBe(400);
  });

  it('404 when the context is not found', async () => {
    queryOne.mockResolvedValueOnce(null);
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ displayName: 'X' });
    expect(res.status).toBe(404);
  });

  it('400 when the context is synced (read-only)', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'synced', targetType: 'Identity' });
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ displayName: 'X' });
    expect(res.status).toBe(400);
  });

  it('400 when no updatable fields are supplied', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity' });
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ foo: 'bar' });
    expect(res.status).toBe(400);
  });

  it('renames a manual context', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'Old', parentContextId: null });
    query.mockResolvedValueOnce({}); // UPDATE
    queryOne.mockResolvedValueOnce({ id: ID, displayName: 'New' }); // SELECT back
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ displayName: 'New' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ displayName: 'New' });
  });

  it('marks a generated context userRenamed when the name diverges', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'generated', targetType: 'Identity', displayName: 'Old', parentContextId: null });
    query.mockResolvedValueOnce({});
    queryOne.mockResolvedValueOnce({ id: ID, displayName: 'Renamed' });
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ displayName: 'Renamed' });
    expect(res.status).toBe(200);
    expect(query.mock.calls[0][0]).toContain('userRenamed');
  });

  it('400 when parentContextId is not a uuid', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'X', parentContextId: null });
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ parentContextId: 'nope' });
    expect(res.status).toBe(400);
  });

  it('400 when parenting a context to itself', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'X', parentContextId: null });
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ parentContextId: ID });
    expect(res.status).toBe(400);
  });

  it('400 when the proposed parent does not exist', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'X', parentContextId: null });
    queryOne.mockResolvedValueOnce(null); // parent lookup
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ parentContextId: ID2 });
    expect(res.status).toBe(400);
  });

  it('400 when the proposed parent has a different targetType', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'X', parentContextId: null });
    queryOne.mockResolvedValueOnce({ targetType: 'Resource' }); // parent of a different type
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ parentContextId: ID2 });
    expect(res.status).toBe(400);
  });

  it('400 when the reparent would create a cycle', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'X', parentContextId: null });
    queryOne.mockResolvedValueOnce({ targetType: 'Identity' }); // parent lookup OK
    // wouldCreateCycle() runs a single ancestor-walk query; a non-empty result
    // means the proposed parent is a descendant of this node → reparent loops.
    query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ parentContextId: ID2 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/cycle/i);
  });

  it('reparents to null and recalculates member counts', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'X', parentContextId: ID2 });
    query.mockResolvedValueOnce({}); // UPDATE
    queryOne.mockResolvedValueOnce({ id: ID }); // SELECT back
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ parentContextId: null });
    expect(res.status).toBe(200);
    // old parent chain recalculated (new is null).
    expect(recalcMemberCountsForChain).toHaveBeenCalledWith(ID2);
  });

  it('500 when the UPDATE rejects', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'X', parentContextId: null });
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ displayName: 'Y' });
    expect(res.status).toBe(500);
  });

  it('changes the template (contextCategory), null included', async () => {
    for (const contextCategory of ['Segment', null]) {
      query.mockReset(); queryOne.mockReset();
      queryOne.mockResolvedValueOnce({ variant: 'generated', targetType: 'Identity', displayName: 'X', parentContextId: null });
      query.mockResolvedValueOnce({});
      queryOne.mockResolvedValueOnce({ id: ID, contextCategory });
      const res = await request(app).patch(`/api/contexts/${ID}`).send({ contextCategory });
      expect(res.status).toBe(200);
      expect(query.mock.calls[0][0]).toContain('"contextCategory" = $1');
      expect(query.mock.calls[0][1]).toEqual([contextCategory, ID]);
    }
  });

  it('400 on a contextCategory outside the four templates, nothing written', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity', displayName: 'X', parentContextId: null });
    const res = await request(app).patch(`/api/contexts/${ID}`).send({ contextCategory: 'Team' });
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});

// ─── POST /contexts/:id/sync ─────────────────────────────────────────
describe('POST /contexts/:id/sync', () => {
  it('400 on a malformed id', async () => {
    const res = await request(app).post('/api/contexts/nope/sync');
    expect(res.status).toBe(400);
  });

  it('404 when the context is not found', async () => {
    queryOne.mockResolvedValueOnce(null);
    const res = await request(app).post(`/api/contexts/${ID}/sync`);
    expect(res.status).toBe(404);
  });

  it('400 when the context is not a generated tree', async () => {
    queryOne.mockResolvedValueOnce({ id: ID, variant: 'manual', algorithmName: null });
    const res = await request(app).post(`/api/contexts/${ID}/sync`);
    expect(res.status).toBe(400);
  });

  it('202 and queues a run for a generated tree with an instance key', async () => {
    queryOne.mockResolvedValueOnce({
      id: ID, variant: 'generated', algorithmName: 'manager-hierarchy',
      sourceInstanceKey: 'key-1', sourceAlgorithmId: ID2, scopeSystemId: 3, sourceRunId: null,
    });
    enqueueRun.mockResolvedValueOnce('run-123');
    const res = await request(app).post(`/api/contexts/${ID}/sync`);
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ runId: 'run-123', instanceKey: 'key-1' });
  });

  it('mints an instance key + replays run parameters when missing', async () => {
    queryOne.mockResolvedValueOnce({
      id: ID, variant: 'generated', algorithmName: 'manager-hierarchy',
      sourceInstanceKey: null, sourceAlgorithmId: ID2, scopeSystemId: null, sourceRunId: ID3,
    });
    queryOne.mockResolvedValueOnce({ parameters: { rootName: 'Org' } }); // run params replay
    query.mockResolvedValueOnce({}); // UPDATE sourceInstanceKey
    enqueueRun.mockResolvedValueOnce('run-456');
    const res = await request(app).post(`/api/contexts/${ID}/sync`);
    expect(res.status).toBe(202);
    expect(res.body.runId).toBe('run-456');
    expect(res.body.instanceKey).toBeTruthy();
  });

  it('500 when the lookup rejects', async () => {
    queryOne.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).post(`/api/contexts/${ID}/sync`);
    expect(res.status).toBe(500);
  });
});

// ─── DELETE /contexts/:id ────────────────────────────────────────────
describe('DELETE /contexts/:id', () => {
  it('400 on a malformed id', async () => {
    const res = await request(app).delete('/api/contexts/nope');
    expect(res.status).toBe(400);
  });

  it('404 when the context is not found', async () => {
    queryOne.mockResolvedValueOnce(null);
    const res = await request(app).delete(`/api/contexts/${ID}`);
    expect(res.status).toBe(404);
  });

  it('400 when the context is synced', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'synced' });
    const res = await request(app).delete(`/api/contexts/${ID}`);
    expect(res.status).toBe(400);
  });

  it('204 when deleting a manual context', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual' });
    query.mockResolvedValueOnce({}); // DELETE
    const res = await request(app).delete(`/api/contexts/${ID}`);
    expect(res.status).toBe(204);
  });

  it('500 when the DELETE rejects', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'generated' });
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).delete(`/api/contexts/${ID}`);
    expect(res.status).toBe(500);
  });
});

// ─── POST /contexts/:id/members ──────────────────────────────────────
describe('POST /contexts/:id/members', () => {
  it('400 on a malformed id', async () => {
    const res = await request(app).post('/api/contexts/nope/members').send({ memberId: ID });
    expect(res.status).toBe(400);
  });

  it('404 when the context is not found', async () => {
    queryOne.mockResolvedValueOnce(null);
    const res = await request(app).post(`/api/contexts/${ID}/members`).send({ memberId: ID2 });
    expect(res.status).toBe(404);
  });

  it('400 when the context is synced', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'synced', targetType: 'Identity' });
    const res = await request(app).post(`/api/contexts/${ID}/members`).send({ memberId: ID2 });
    expect(res.status).toBe(400);
  });

  it('400 when memberId is missing or not a uuid', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity' });
    const res = await request(app).post(`/api/contexts/${ID}/members`).send({ memberId: 'nope' });
    expect(res.status).toBe(400);
  });

  it('201 when adding a member', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity' });
    query.mockResolvedValueOnce({}); // INSERT
    const res = await request(app).post(`/api/contexts/${ID}/members`).send({ memberId: ID2 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ contextId: ID, memberId: ID2, memberType: 'Identity' });
    expect(recalcMemberCountsForChain).toHaveBeenCalledWith(ID);
  });

  it('500 when the INSERT rejects', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual', targetType: 'Identity' });
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).post(`/api/contexts/${ID}/members`).send({ memberId: ID2 });
    expect(res.status).toBe(500);
  });
});

// ─── DELETE /contexts/:id/members/:memberId ──────────────────────────
describe('DELETE /contexts/:id/members/:memberId', () => {
  it('400 on a malformed id', async () => {
    const res = await request(app).delete(`/api/contexts/nope/members/${ID2}`);
    expect(res.status).toBe(400);
  });

  it('404 when the context is not found', async () => {
    queryOne.mockResolvedValueOnce(null);
    const res = await request(app).delete(`/api/contexts/${ID}/members/${ID2}`);
    expect(res.status).toBe(404);
  });

  it('400 when the context is synced', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'synced' });
    const res = await request(app).delete(`/api/contexts/${ID}/members/${ID2}`);
    expect(res.status).toBe(400);
  });

  it('204 when removing a member', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual' });
    query.mockResolvedValueOnce({}); // DELETE
    const res = await request(app).delete(`/api/contexts/${ID}/members/${ID2}`);
    expect(res.status).toBe(204);
    expect(recalcMemberCountsForChain).toHaveBeenCalledWith(ID);
  });

  it('500 when the DELETE rejects', async () => {
    queryOne.mockResolvedValueOnce({ variant: 'manual' });
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).delete(`/api/contexts/${ID}/members/${ID2}`);
    expect(res.status).toBe(500);
  });
});

// ─── PATCH /contexts/:id/members/:memberId/move ──────────────────────
describe('PATCH /contexts/:id/members/:memberId/move', () => {
  it('400 on a malformed toContextId', async () => {
    const res = await request(app).patch(`/api/contexts/${ID}/members/${ID2}/move`).send({ toContextId: 'nope' });
    expect(res.status).toBe(400);
  });

  it('400 when source and target are the same', async () => {
    const res = await request(app).patch(`/api/contexts/${ID}/members/${ID2}/move`).send({ toContextId: ID });
    expect(res.status).toBe(400);
  });

  // A node is in the manager hierarchy by the plugin that produced it; its
  // contextType is a template choice the move must not depend on.
  const mhNode = (extra = {}) => ({ targetType: 'Principal', sourceAlgorithmName: 'manager-hierarchy', ...extra });

  it('404 when a context is not found', async () => {
    queryOne.mockResolvedValueOnce(null); // from
    queryOne.mockResolvedValueOnce(mhNode()); // to
    const res = await request(app).patch(`/api/contexts/${ID}/members/${ID2}/move`).send({ toContextId: ID3 });
    expect(res.status).toBe(404);
  });

  it('400 when either node was not produced by the manager-hierarchy plugin', async () => {
    for (const [from, to] of [
      [{ sourceAlgorithmName: 'department-tree' }, mhNode()],
      [mhNode(), { sourceAlgorithmName: null }],
    ]) {
      queryOne.mockReset();
      queryOne.mockResolvedValueOnce({ targetType: 'Principal', ...from });
      queryOne.mockResolvedValueOnce({ targetType: 'Principal', externalId: ID, ...to });
      const res = await request(app).patch(`/api/contexts/${ID}/members/${ID2}/move`).send({ toContextId: ID3 });
      expect(res.status).toBe(400);
      expect(query).not.toHaveBeenCalled();
    }
  });

  it('looks the nodes up by their source algorithm, not their contextType', async () => {
    queryOne.mockResolvedValueOnce(mhNode());
    queryOne.mockResolvedValueOnce(mhNode({ externalId: ID }));
    queryOne.mockResolvedValueOnce({ managerId: ID });
    query.mockResolvedValue({});
    await request(app).patch(`/api/contexts/${ID2}/members/${ID3}/move`).send({ toContextId: ID });
    for (const call of queryOne.mock.calls.slice(0, 2)) {
      expect(call[0]).toContain('LEFT JOIN "ContextAlgorithms" a ON c."sourceAlgorithmId" = a.id');
      expect(call[0]).toContain('a.name AS "sourceAlgorithmName"');
      expect(call[0]).not.toContain('contextType');
    }
    expect(queryOne.mock.calls[0][1]).toEqual([ID2]);
    expect(queryOne.mock.calls[1][1]).toEqual([ID]);
  });

  it('moves a member and sets a manager override', async () => {
    queryOne.mockResolvedValueOnce(mhNode()); // from
    queryOne.mockResolvedValueOnce(mhNode({ externalId: ID })); // to (manager id)
    queryOne.mockResolvedValueOnce({ managerId: 'someone-else' }); // principal's current manager → override path
    query.mockResolvedValue({}); // override upsert + member delete/insert
    const res = await request(app).patch(`/api/contexts/${ID2}/members/${ID3}/move`).send({ toContextId: ID });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ from: ID2, to: ID, memberId: ID3, managerPrincipalId: ID });
    expect(recalcMemberCountsForChain).toHaveBeenCalledWith(ID2);
    expect(recalcMemberCountsForChain).toHaveBeenCalledWith(ID);
  });

  it('clears the override when dropped back on the source manager', async () => {
    queryOne.mockResolvedValueOnce(mhNode()); // from
    queryOne.mockResolvedValueOnce(mhNode({ externalId: ID })); // to
    queryOne.mockResolvedValueOnce({ managerId: ID }); // matches target manager → clear override
    query.mockResolvedValue({});
    const res = await request(app).patch(`/api/contexts/${ID2}/members/${ID3}/move`).send({ toContextId: ID });
    expect(res.status).toBe(200);
    // DELETE FROM ManagerHierarchyOverrides should be issued.
    const deletedOverride = query.mock.calls.some(c => /ManagerHierarchyOverrides/.test(c[0]) && /DELETE/.test(c[0]));
    expect(deletedOverride).toBe(true);
  });

  it('500 when the move queries reject', async () => {
    queryOne.mockResolvedValueOnce(mhNode());
    queryOne.mockResolvedValueOnce(mhNode({ externalId: ID }));
    queryOne.mockRejectedValueOnce(new Error('boom')); // principal lookup rejects
    const res = await request(app).patch(`/api/contexts/${ID2}/members/${ID3}/move`).send({ toContextId: ID });
    expect(res.status).toBe(500);
  });
});
