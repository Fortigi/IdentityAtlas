// Coverage unit tests for routes/permissions.js — DB fully mocked.
// Exercises /permissions (filters, userLimit, context filters, effective-access,
// empty/error paths), /user-columns, /sync-log, /groups-with-nested,
// /group/:id/nested-groups. Complements permissions.test.js (which only covers
// the access-package flatten); no overlapping cases here.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../test-utils/routeTestKit.js';
import { GROUP_RESOURCE_TYPES } from '../lib/groupResourceTypes.js';
import { sqlInList } from '../lib/ownershipTypes.js';

// The group types are declared once (lib/groupResourceTypes.js); assert against that list.
const NOT_A_GROUP = `pr."resourceType" NOT IN ${sqlInList(GROUP_RESOURCE_TYPES)}`;
const CONTAINS_BETWEEN_GROUPS = `rr."relationshipType" = 'Contains'\n       AND pr."resourceType" IN ${sqlInList(GROUP_RESOURCE_TYPES)} AND cr."resourceType" IN ${sqlInList(GROUP_RESOURCE_TYPES)}`;

process.env.USE_SQL = 'true';

// Every caller in this router now goes through native timedQuery (#663). It
// pulls the next queued result from stageQuery and normalises .recordset → .rows
// so staging with the `rs()` helper still feeds a handler that reads either shape.
const stageQuery = vi.fn();
vi.mock('../perf/sqlTimer.js', () => ({
  timedQuery: async (_p, _l, _r, text, params) => {
    const r = await stageQuery(text, params);
    if (r == null) return r;
    const arr = r.rows ?? r.recordset ?? [];
    return { ...r, rows: arr, recordset: arr };
  },
  getQueryTimings: () => [],
}));

// db.getPool() → pool whose .query() runs the Principals table-check in
// /permissions. db.query() is used for context-filter + effective-access paths.
const dbQuery = vi.fn();
const poolRequestQuery = vi.fn();
vi.mock('../db/connection.js', () => ({
  getPool: async () => ({
    query: async (...a) => {
      const r = await poolRequestQuery(...a);
      if (r == null) return r;
      const arr = r.rows ?? r.recordset ?? [];
      return { ...r, rows: arr, recordset: arr };
    },
  }),
  query: (...a) => dbQuery(...a),
  queryOne: vi.fn(),
}));

vi.mock('./tags.js', () => ({ ensureTagTables: async () => {} }));
vi.mock('./categories.js', () => ({ ensureCategoryTables: async () => {} }));
vi.mock('../mock/data.js', () => ({ permissionAssignments: [] }));

const getPrincipalOrUserColumns = vi.fn(async () => []);
const getResourceColumns = vi.fn(async () => []);
const getPrincipalOrUserColumnValues = vi.fn(async () => ({}));
vi.mock('../db/columnCache.js', () => ({
  getGroupColumns: vi.fn(async () => []),
  getResourceColumns: (...a) => getResourceColumns(...a),
  getPrincipalOrUserColumns: (...a) => getPrincipalOrUserColumns(...a),
  getPrincipalOrUserColumnValues: (...a) => getPrincipalOrUserColumnValues(...a),
}));

const parseAndResolveContextFilters = vi.fn(async () => []);
const buildContextFilterSql = vi.fn(() => ({
  principalClauses: [], resourceClauses: [],
  innerPrincipalClauses: [], innerResourceClauses: [], bindings: {},
}));
vi.mock('../contexts/contextFilters.js', () => ({
  parseAndResolveContextFilters: (...a) => parseAndResolveContextFilters(...a),
  buildContextFilterSql: (...a) => buildContextFilterSql(...a),
}));

const expandCapabilityDown = vi.fn(async () => null);
const effectiveAccessForNodes = vi.fn(async () => ({ rows: [] }));
vi.mock('../effectiveAccess/engine.js', () => ({
  expandCapabilityDown: (...a) => expandCapabilityDown(...a),
  effectiveAccessForNodes: (...a) => effectiveAccessForNodes(...a),
}));

// matrix/shared.js turns a matrix filter into a resource-scope render closure —
// its own suite covers that. Here we stub it so the nested-groups POST path
// receives a deterministic resource subquery and we can assert the nesting query
// embeds it. parseFilter stays trivially truthy/null so the "filter present?"
// branch works. `resource` is a closure (per-query binder) returning `{ sql }`.
const buildSubqueriesMock = vi.fn(async () => ({
  resource: () => ({ sql: '(SELECT id FROM "Resources" WHERE "resourceType"::text IN ($1))' }),
  subject: () => ({ sql: null }),
  hasResource: true,
  hasSubject: false,
  warnings: [],
}));
vi.mock('./matrix/shared.js', () => ({
  parseFilter: (body) => (body && body.filter ? body.filter : null),
  buildSubqueries: (...a) => buildSubqueriesMock(...a),
}));

const { default: router } = await import('./permissions.js');
const { TOTAL_USERS_SQL } = await import('./permissions/gridQuery.js');
const app = mountRouter(router);

const rs = (recordset) => ({ recordset });
const PRINCIPALS_EXISTS = rs([{ principalsExists: true }]);

beforeEach(() => {
  stageQuery.mockReset();
  dbQuery.mockReset();
  poolRequestQuery.mockReset();
  getPrincipalOrUserColumns.mockReset().mockResolvedValue([]);
  getResourceColumns.mockReset().mockResolvedValue([]);
  getPrincipalOrUserColumnValues.mockReset().mockResolvedValue({});
  parseAndResolveContextFilters.mockReset().mockResolvedValue([]);
  buildContextFilterSql.mockReset().mockReturnValue({
    principalClauses: [], resourceClauses: [],
    innerPrincipalClauses: [], innerResourceClauses: [], bindings: {},
  });
  expandCapabilityDown.mockReset().mockResolvedValue(null);
  effectiveAccessForNodes.mockReset().mockResolvedValue({ rows: [] });
  buildSubqueriesMock.mockClear();
});

// ─── GET /api/permissions ──────────────────────────────────────────────────
describe('GET /api/permissions', () => {
  it('returns empty data when Principals table is absent', async () => {
    poolRequestQuery.mockResolvedValueOnce(rs([{ principalsExists: null }]));
    const res = await request(app).get('/api/permissions');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [], totalUsers: 0, managedByPackages: [] });
  });

  it('no-limit happy path returns data + totals + AP mapping', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    getPrincipalOrUserColumns.mockResolvedValue([{ name: 'department' }, { name: 'displayName' }]);
    getResourceColumns.mockResolvedValue([{ name: 'displayName' }]);
    stageQuery
      .mockResolvedValueOnce(rs([{ memberId: 'u1', resourceId: 'r1', membershipType: 'Direct' }])) // main
      .mockResolvedValueOnce(rs([{ totalUsers: 42 }]))                                              // total
      .mockResolvedValueOnce(rs([{ memberId: 'u1', resourceId: 'r1', groupId: 'r1', accessPackageIds: 'ap1,ap2' }])); // AP

    const res = await request(app).get('/api/permissions');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.totalUsers).toBe(42);
    expect(res.body.managedByPackages).toEqual([
      { memberId: 'u1', resourceId: 'r1', groupId: 'r1', accessPackageIds: ['ap1', 'ap2'] },
    ]);
    // The slider max counts live (not soft-deleted) user accounts only.
    expect(stageQuery.mock.calls[1][0]).toBe(TOTAL_USERS_SQL);
  });

  it('swallows a missing AP view (42P01) and still returns data', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    stageQuery
      .mockResolvedValueOnce(rs([{ memberId: 'u1' }]))     // main
      .mockResolvedValueOnce(rs([{ totalUsers: 1 }]))      // total
      .mockRejectedValueOnce(Object.assign(new Error('missing'), { code: '42P01' })); // AP view absent
    const res = await request(app).get('/api/permissions');
    expect(res.status).toBe(200);
    expect(res.body.managedByPackages).toEqual([]);
  });

  it('applies user + group filters (validated against discovered columns)', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    getPrincipalOrUserColumns.mockResolvedValue([{ name: 'department' }]);
    getResourceColumns.mockResolvedValue([{ name: 'displayName' }]);
    stageQuery
      .mockResolvedValueOnce(rs([]))                 // main
      .mockResolvedValueOnce(rs([{ totalUsers: 0 }])) // total
      .mockResolvedValueOnce(rs([]));                // AP
    const filters = JSON.stringify({ department: 'HR', resourceDisplayName: 'Eng', bogusField: 'x', empty: '' });
    const res = await request(app).get('/api/permissions?filters=' + encodeURIComponent(filters));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('ignores malformed filters JSON', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    stageQuery
      .mockResolvedValueOnce(rs([]))
      .mockResolvedValueOnce(rs([{ totalUsers: 0 }]))
      .mockResolvedValueOnce(rs([]));
    const res = await request(app).get('/api/permissions?filters=%7Bnot-json');
    expect(res.status).toBe(200);
  });

  it('userLimit top-N branch returns data + AP mapping', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    stageQuery
      .mockResolvedValueOnce(rs([{ memberId: 'u9', resourceId: 'r9' }])) // main (limited)
      .mockResolvedValueOnce(rs([{ totalUsers: 7 }]))                    // total
      .mockResolvedValueOnce(rs([{ memberId: 'u9', resourceId: 'r9', groupId: 'r9', accessPackageIds: null }])); // AP
    const res = await request(app).get('/api/permissions?userLimit=25');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.managedByPackages[0].accessPackageIds).toEqual([]);
    expect(stageQuery.mock.calls[1][0]).toBe(TOTAL_USERS_SQL);
  });

  it('top-N user-tag pre-filter resolves only live principals (empty → empty grid)', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    stageQuery.mockResolvedValueOnce(rs([]));   // tag resolve: no live user carries the tag
    const filters = encodeURIComponent(JSON.stringify({ __userTag: 'VIP' }));
    const res = await request(app).get(`/api/permissions?userLimit=5&filters=${filters}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [], totalUsers: 0, managedByPackages: [] });
    expect(stageQuery).toHaveBeenCalledTimes(1);
    expect(stageQuery.mock.calls[0][0]).toMatch(/WHERE u\."deletedAt" IS NULL\s+LIMIT/);
  });

  it('500s when the main query rejects with a non-schema error', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    stageQuery.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/api/permissions');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
  });

  it('effective-access path returns engine rows for a Resource context', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    parseAndResolveContextFilters.mockResolvedValue([
      { id: 'ctx-1', includeChildren: false, targetType: 'Resource' },
    ]);
    // member-id lookup, then the formatted eff query, then totals.
    dbQuery
      .mockResolvedValueOnce({ rows: [{ memberId: 'node-1' }] })                 // memberIds
      .mockResolvedValueOnce({ rows: [{ resourceId: 'r1', memberId: 'u1' }] })   // fmt rows
      .mockResolvedValueOnce({ rows: [{ totalUsers: 5 }] });                     // totals
    effectiveAccessForNodes.mockResolvedValue({
      rows: [{ resourceId: 'r1', principalId: 'u1', membershipType: 'Direct', displayName: 'Eng', resourceType: 'AzureRole' }],
    });
    const res = await request(app).get('/api/permissions?contextFilters=%5B%5D');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ resourceId: 'r1', memberId: 'u1' }]);
    expect(res.body.totalUsers).toBe(5);
    expect(dbQuery.mock.calls[2][0]).toBe(TOTAL_USERS_SQL);
  });

  it('effective-access path with includeChildren falls through when no engine rows', async () => {
    poolRequestQuery.mockResolvedValueOnce(PRINCIPALS_EXISTS);
    parseAndResolveContextFilters.mockResolvedValue([
      { id: 'ctx-1', includeChildren: true, targetType: 'Resource' },
    ]);
    dbQuery.mockResolvedValueOnce({ rows: [{ memberId: 'node-1' }] }); // memberIds
    effectiveAccessForNodes.mockResolvedValue({ rows: [] });            // no scope nodes → fall through
    stageQuery
      .mockResolvedValueOnce(rs([]))                  // main
      .mockResolvedValueOnce(rs([{ totalUsers: 0 }])) // total
      .mockResolvedValueOnce(rs([]));                 // AP
    const res = await request(app).get('/api/permissions?contextFilters=%5B%5D');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});

// ─── GET /api/user-columns ─────────────────────────────────────────────────
describe('GET /api/user-columns', () => {
  it('schema=true returns column-name objects with empty values', async () => {
    getPrincipalOrUserColumns.mockResolvedValue([{ name: 'department' }, { name: 'jobTitle' }]);
    // tag query inside the try — succeeds with no rows.
    stageQuery.mockResolvedValueOnce({ recordset: [] });
    const res = await request(app).get('/api/user-columns?schema=true');
    expect(res.status).toBe(200);
    const cols = res.body.map(c => c.column);
    expect(cols).toContain('department');
    expect(cols).toContain('jobTitle');
  });

  it('returns distinct values + a __userTag virtual column', async () => {
    getPrincipalOrUserColumnValues.mockResolvedValue({ department: ['HR', 'Eng'] });
    stageQuery.mockResolvedValueOnce({ recordset: [{ name: 'VIP' }] });
    const res = await request(app).get('/api/user-columns');
    expect(res.status).toBe(200);
    const byCol = Object.fromEntries(res.body.map(c => [c.column, c.values]));
    expect(byCol.department).toEqual(['HR', 'Eng']);
    expect(byCol.__userTag).toEqual(['VIP']);
  });

  it('returns [] on query failure', async () => {
    getPrincipalOrUserColumnValues.mockRejectedValue(new Error('db down'));
    const res = await request(app).get('/api/user-columns');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

// ─── GET /api/sync-log ─────────────────────────────────────────────────────
describe('GET /api/sync-log', () => {
  it('returns [] when GraphSyncLog table is absent', async () => {
    stageQuery.mockResolvedValueOnce(rs([{ tableExists: null }]));
    const res = await request(app).get('/api/sync-log');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns sync-log rows when the table exists', async () => {
    stageQuery
      .mockResolvedValueOnce(rs([{ tableExists: 'GraphSyncLog' }]))
      .mockResolvedValueOnce(rs([{ Id: 1, SyncType: 'Users', Status: 'Success' }]));
    const res = await request(app).get('/api/sync-log?limit=5');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ Id: 1, SyncType: 'Users', Status: 'Success' }]);
  });

  it('500s when the table-check query rejects', async () => {
    stageQuery.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/api/sync-log');
    expect(res.status).toBe(500);
  });
});

// ─── GET /api/groups-with-nested ───────────────────────────────────────────
describe('GET /api/groups-with-nested', () => {
  it('returns the discovered group ids', async () => {
    stageQuery.mockResolvedValueOnce(rs([{ groupId: 'g1' }, { groupId: 'g2' }]));
    const res = await request(app).get('/api/groups-with-nested');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groupIds: ['g1', 'g2'] });
    // Neither a soft-deleted assignment nor a soft-deleted capability resource
    // may offer an expand affordance.
    const sql = stageQuery.mock.calls[0][0];
    expect(sql).toMatch(/ILIKE '%group%'\s+AND "deletedAt" IS NULL\s+UNION/);
    expect(sql).toContain('AND r."deletedAt" IS NULL');
  });

  it('also offers an expand on a resource with parts (an application), never on a group', async () => {
    stageQuery.mockResolvedValueOnce(rs([]));
    await request(app).get('/api/groups-with-nested');
    const sql = stageQuery.mock.calls[0][0];
    expect(sql).toMatch(/UNION\s+SELECT DISTINCT rr\."parentResourceId"::text AS "groupId"/);
    expect(sql).toContain(`rr."relationshipType" IN ('HasAppRole'`);
    expect(sql).toContain(NOT_A_GROUP);
  });

  it('also offers an expand on a group that sits inside another group (AD nesting as Contains)', async () => {
    stageQuery.mockResolvedValueOnce(rs([]));
    await request(app).get('/api/groups-with-nested');
    const sql = stageQuery.mock.calls[0][0];
    expect(sql).toMatch(/UNION\s+SELECT DISTINCT rr\."childResourceId"::text AS "groupId"\s+FROM "ResourceRelationships" rr/);
    expect(sql).toContain(CONTAINS_BETWEEN_GROUPS);
  });

  it('returns empty groupIds on query failure', async () => {
    stageQuery.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/api/groups-with-nested');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groupIds: [] });
  });
});

// ─── GET /api/group/:groupId/nested-groups ─────────────────────────────────
describe('GET /api/group/:groupId/nested-groups', () => {
  it('returns containment expansion when the group is a scope node', async () => {
    expandCapabilityDown.mockResolvedValue({
      groups: [{ groupId: 'sg1' }], memberships: [{ memberId: 'u1' }],
    });
    const res = await request(app).get('/api/group/abc/nested-groups');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groups: [{ groupId: 'sg1' }], memberships: [{ memberId: 'u1' }] });
  });

  it('falls through to group-membership expansion for a plain group', async () => {
    expandCapabilityDown.mockResolvedValue(null);
    stageQuery
      .mockResolvedValueOnce(rs([])) // no parts (not an application)
      .mockResolvedValueOnce(rs([{ groupId: 'p1', resourceId: 'p1', displayName: 'Parent' }])) // groups
      .mockResolvedValueOnce(rs([{ resourceId: 'p1', memberId: 'u1', membershipType: 'Direct' }])); // members
    const res = await request(app).get('/api/group/abc/nested-groups');
    expect(res.status).toBe(200);
    expect(res.body.groups).toHaveLength(1);
    expect(res.body.memberships).toHaveLength(1);
    // Only live assignments to live resources are followed.
    const [, groupsSql, membersSql] = stageQuery.mock.calls.map(c => c[0]);
    expect(groupsSql).toContain('AND ra."deletedAt" IS NULL');
    expect(groupsSql).toContain('AND r."deletedAt" IS NULL');
    expect(membersSql).toContain('AND ra."deletedAt" IS NULL');
    // Both follow the groups that contain this one too, and only live groups.
    for (const sql of [groupsSql, membersSql]) {
      expect(sql).toMatch(/UNION\s+SELECT rr\."parentResourceId"\s+FROM "ResourceRelationships" rr/);
      expect(sql).toContain(CONTAINS_BETWEEN_GROUPS);
      expect(sql).toContain('pr."deletedAt" IS NULL AND cr."deletedAt" IS NULL');
      expect(sql).toContain('AND rr."childResourceId"::text = $1');
    }
    expect(stageQuery.mock.calls[1][1]).toEqual(['abc']);
    expect(stageQuery.mock.calls[2][1]).toEqual(['abc']);
  });

  it('returns empty shape on query failure', async () => {
    expandCapabilityDown.mockResolvedValue(null);
    stageQuery.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/api/group/abc/nested-groups');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groups: [], memberships: [] });
  });

  it('GET applies no resource clause (no matrix filter in a GET body)', async () => {
    expandCapabilityDown.mockResolvedValue(null);
    stageQuery.mockResolvedValueOnce(rs([])).mockResolvedValueOnce(rs([])).mockResolvedValueOnce(rs([]));
    const res = await request(app).get('/api/group/abc/nested-groups');
    expect(res.status).toBe(200);
    expect(buildSubqueriesMock).not.toHaveBeenCalled();
    expect(stageQuery.mock.calls[1][0]).not.toContain('IN (SELECT id FROM "Resources"');
  });
});

// ─── POST /api/group/:groupId/nested-groups (matrix filter forwarded) ──────
describe('POST /api/group/:groupId/nested-groups', () => {
  it('constrains nested resources (groups + members) to the matrix resource filter', async () => {
    expandCapabilityDown.mockResolvedValue(null);
    stageQuery
      .mockResolvedValueOnce(rs([])) // no parts (not an application)
      .mockResolvedValueOnce(rs([{ groupId: 'p1', resourceId: 'p1', resourceType: 'Group' }])) // groups
      .mockResolvedValueOnce(rs([{ resourceId: 'p1', memberId: 'u1', membershipType: 'Direct' }])); // members
    const res = await request(app)
      .post('/api/group/abc/nested-groups')
      .send({ filter: { resource: { include: [{ kind: 'attribute', field: 'resourceType', values: ['Group'] }] } } });
    expect(res.status).toBe(200);
    expect(buildSubqueriesMock).toHaveBeenCalledTimes(1);
    // Both the resource-list and the member-subquery must carry the IN (subquery).
    expect(stageQuery.mock.calls[1][0]).toContain('AND r.id IN (SELECT id FROM "Resources"');
    expect(stageQuery.mock.calls[2][0]).toContain('AND p."resourceId" IN (SELECT id FROM "Resources"');
    expect(res.body.groups).toHaveLength(1);
    expect(res.body.memberships).toHaveLength(1);
  });

  it('applies no resource clause when the POST body carries no filter', async () => {
    expandCapabilityDown.mockResolvedValue(null);
    stageQuery.mockResolvedValueOnce(rs([])).mockResolvedValueOnce(rs([])).mockResolvedValueOnce(rs([]));
    const res = await request(app).post('/api/group/abc/nested-groups').send({});
    expect(res.status).toBe(200);
    expect(buildSubqueriesMock).not.toHaveBeenCalled();
    expect(stageQuery.mock.calls[1][0]).not.toContain('IN (SELECT id FROM "Resources"');
  });

  it('opens an application to its parts, whatever the matrix resource filter', async () => {
    expandCapabilityDown.mockResolvedValue(null);
    stageQuery
      .mockResolvedValueOnce(rs([
        { groupId: 'r1', resourceId: 'r1', displayName: 'Admin', resourceType: 'AppRole' },
        { groupId: 'r2', resourceId: 'r2', displayName: 'Owners of App', resourceType: 'ServicePrincipalOwnership' },
      ]))
      .mockResolvedValueOnce(rs([{ resourceId: 'r1', groupId: 'r1', memberId: 'u1', membershipType: 'Indirect' }]));
    const res = await request(app)
      .post('/api/group/app1/nested-groups')
      .send({ filter: { resource: { include: [{ kind: 'attribute', field: 'resourceType', values: ['Application'] }] } } });
    expect(res.status).toBe(200);
    expect(res.body.groups.map(g => g.resourceType)).toEqual(['AppRole', 'ServicePrincipalOwnership']);
    expect(res.body.memberships).toEqual([{ resourceId: 'r1', groupId: 'r1', memberId: 'u1', membershipType: 'Indirect' }]);
    // The filter would hide the parts (they are not Applications), so it is not applied.
    expect(buildSubqueriesMock).not.toHaveBeenCalled();
    expect(stageQuery).toHaveBeenCalledTimes(2);
    const [[partsSql, partsParams], [membersSql, membersParams]] = stageQuery.mock.calls;
    expect(partsSql).toContain(`rr."relationshipType" IN ('HasAppRole','DelegatesScope','HasApplicationPermission','HasOwnership','HasAppOwnership')`);
    expect(partsSql).toContain(NOT_A_GROUP);
    expect(partsSql).toContain('pr."deletedAt" IS NULL');
    expect(partsSql).toContain('cr."deletedAt" IS NULL');
    expect(partsParams).toEqual(['app1']);
    expect(membersParams).toEqual([['r1', 'r2']]);
    expect(membersSql).toContain('"vw_ResourceUserPermissionAssignments"');
    expect(membersSql).toContain("!= '#microsoft.graph.group'");
  });

  it('still returns containment expansion for a scope node (filter ignored on that path)', async () => {
    expandCapabilityDown.mockResolvedValue({ groups: [{ groupId: 'sg1' }], memberships: [] });
    const res = await request(app)
      .post('/api/group/abc/nested-groups')
      .send({ filter: { resource: { include: [] } } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groups: [{ groupId: 'sg1' }], memberships: [] });
  });
});
