// Unit tests for routes/resources.js — list filter-building + detail branching,
// DB mocked. The real SQL is covered by resources.contract.test.js; here we pin
// the handler logic (response shape, the resourceType filter branch, 400/404).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

// db.query backs the list (data + count, native $N) and the optional-data reads
// in GET /resources/:id (RiskScores, history, context counts). db.queryOne backs
// the history/context counts. getPool() is only handed to mocked helpers.
const mockDb = { query: vi.fn(), queryOne: vi.fn() };
vi.mock('../db/connection.js', () => ({
  getPool: async () => ({}),
  query: (...a) => mockDb.query(...a),
  queryOne: (...a) => mockDb.queryOne(...a),
}));

// timedQuery is used by GET /resources/:id; forward its (sql, values) to a spy.
const timedQuery = vi.fn();
vi.mock('../perf/sqlTimer.js', () => ({
  timedQuery: (_p, _l, _r, sql, values) => timedQuery(sql, values),
  getQueryTimings: () => [],
}));

vi.mock('../db/columnCache.js', () => ({
  getResourceColumns: async () => [{ name: 'displayName' }, { name: 'resourceType' }],
  getResourceColumnValues: vi.fn(),
}));
// parseTags is a pure helper re-exported from ./tags/shared.js — use the real
// one so the tag-parsing assertion reflects production behaviour.
vi.mock('./tags.js', async () => {
  const { parseTags } = await vi.importActual('./tags/shared.js');
  return {
    ensureTagTables: async () => {},
    buildFilterWhere: () => '',
    parseTags,
  };
});

const { default: router } = await import('./resources.js');
const app = mountRouter(router);

const VALID_ID = '11111111-1111-1111-1111-111111111111';

beforeEach(() => {
  timedQuery.mockReset();
  mockDb.query.mockReset();
  mockDb.query.mockResolvedValue({ rows: [] });
  mockDb.queryOne.mockReset();
});

describe('GET /resources — list', () => {
  // The list fires the data query then (page 1) the COUNT query, both via db.query.
  const stageList = (dataRows, total) => {
    mockDb.query.mockReset();
    mockDb.query
      .mockResolvedValueOnce({ rows: dataRows })
      .mockResolvedValueOnce({ rows: [{ total }] });
  };
  const listSql = () => mockDb.query.mock.calls[0][0];   // the data query text

  it('returns { data, total } with parsed tags and backward-compat aliases', async () => {
    stageList(
      [{ id: 'r1', displayName: 'Eng', description: 'd', resourceType: 'Group', extendedAttributes: null, tagString: null }],
      1,
    );
    const res = await request(app).get('/api/resources');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ id: 'r1', groupId: 'r1', groupTypeCalculated: 'Group', tags: [] });
  });

  it('an extended search matches every attribute and says which one', async () => {
    stageList(
      [{ id: 'r1', displayName: 'SAP users', resourceType: 'Group', extendedAttributes: { onPremisesSamAccountName: 'GG-SAP-PRD' }, tagString: null }],
      1,
    );
    const res = await request(app).get('/api/resources?search=gg-sap&extendedSearch=true');
    expect(listSql()).toContain('public.ia_search_text(ARRAY[r."id"::text');
    expect(res.body.data[0].matchedOn).toEqual(['onPremisesSamAccountName']);
  });

  it('a normal search also matches the external id, and stamps no matchedOn', async () => {
    stageList([{ id: 'r1', displayName: 'Eng', extendedAttributes: null, tagString: null }], 1);
    const res = await request(app).get('/api/resources?search=Eng');
    expect(listSql()).toContain('r."externalId" ILIKE $1');
    expect(res.body.data[0]).not.toHaveProperty('matchedOn');
  });

  it('filters by resourceType when supplied', async () => {
    await request(app).get('/api/resources?resourceType=Group');
    expect(listSql()).toContain('r."resourceType" =');
    // The value is bound positionally (not inlined) — it appears in the params.
    expect(mockDb.query.mock.calls[0][1]).toContain('Group');
  });

  it('excludes BusinessRole resources when no resourceType filter is given', async () => {
    await request(app).get('/api/resources');
    expect(listSql()).toContain(`r."resourceType" NOT IN ('BusinessRole')`);
  });

  it('includes BusinessRole resources when ?includeBusinessRoles=true (governance export)', async () => {
    await request(app).get('/api/resources?includeBusinessRoles=true');
    expect(listSql()).not.toContain(`r."resourceType" NOT IN ('BusinessRole')`);
  });

  it('selects the governanceResource flag so business roles are identifiable', async () => {
    await request(app).get('/api/resources?includeBusinessRoles=true');
    expect(listSql()).toContain('"governanceResource"');
  });
});

describe('GET /resources — added columns (?columns=)', () => {
  it('selects a real column and a member count, and returns them under row.columns', async () => {
    mockDb.query.mockReset();
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ id: 'r1', displayName: 'Eng', resourceType: 'Group', extendedAttributes: null, tagString: null, _lc0: 'Group', _lc1: 7 }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const cols = encodeURIComponent(JSON.stringify(['resourceType', 'rel.members', 'notAColumn']));
    const res = await request(app).get(`/api/resources?columns=${cols}`);
    expect(res.status).toBe(200);
    const sql = mockDb.query.mock.calls[0][0];
    expect(sql).toContain('r."resourceType" AS "_lc0"');
    expect(sql).toMatch(/"ResourceAssignments" ra[\s\S]*AS "_lc1"/);
    expect(sql).not.toContain('notAColumn');
    expect(res.body.data[0].columns).toEqual({ resourceType: 'Group', 'rel.members': 7 });
  });

  it('?sort= on a field that is not an own sort key selects it and orders both selects by its alias', async () => {
    mockDb.query.mockReset();
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ id: 'r1', displayName: 'Eng', resourceType: 'Group', extendedAttributes: null, tagString: null, _lc0: 'Finance' }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/resources?sort=' + encodeURIComponent('ext.costCenter') + '&dir=desc');
    expect(res.status).toBe(200);
    const sql = mockDb.query.mock.calls[0][0];
    expect(sql).toContain('AS "_lc0"');
    expect(sql.match(/ORDER BY "_lc0" DESC NULLS LAST, "id" ASC/g)).toHaveLength(2);
    expect(res.body.data[0].columns).toEqual({ 'ext.costCenter': 'Finance' });
  });
});

describe('GET /resources?sort=tags', () => {
  it('selects the tag names only to sort on them, and does not answer them', async () => {
    mockDb.query.mockReset();
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ id: 'r1', displayName: 'Eng', extendedAttributes: null, tagString: null, _tagSort: 'Finance' }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/resources?sort=tags&dir=desc');
    expect(res.status).toBe(200);
    const sql = mockDb.query.mock.calls[0][0];
    expect(sql).toMatch(/tcm\."memberType" = 'Resource' AND tcm\."memberId" = r\.id\) AS "_tagSort"/);
    expect(sql.match(/ORDER BY "_tagSort" DESC NULLS LAST, "id" ASC/g)).toHaveLength(2);
    expect(res.body.data[0]).not.toHaveProperty('_tagSort');
  });

  it('reads no tag names for another sort', async () => {
    mockDb.query.mockReset();
    mockDb.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ total: 0 }] });
    await request(app).get('/api/resources?sort=displayName');
    expect(mockDb.query.mock.calls[0][0]).not.toContain('_tagSort');
  });
});

describe('GET /resources/:id — detail', () => {
  it('400 on a malformed id', async () => {
    const res = await request(app).get('/api/resources/not-a-uuid');
    expect(res.status).toBe(400);
    expect(timedQuery).not.toHaveBeenCalled();
  });

  it('404 when the resource does not exist', async () => {
    timedQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/resources/${VALID_ID}`);
    expect(res.status).toBe(404);
  });
});

// Audit finding Q2: optional-data reads (RiskScores, tags, counts, history) are
// each wrapped in try/catch. They must swallow ONLY a missing table/column/view
// and let every other error surface — otherwise a real failure silently returns
// a 200 with empty/zero data, masking the outage.
describe('GET /resources/:id — optional-data error handling (Q2 de-masking)', () => {
  // A resource row (passes the 404 gate) + cnt:0 for every count query.
  const okRow = { rows: [{ id: VALID_ID, displayName: 'Eng', cnt: 0, assignmentType: 'Direct' }] };
  beforeEach(() => {
    timedQuery.mockReset();
    timedQuery.mockResolvedValue(okRow);
    mockDb.query.mockReset();
    mockDb.query.mockResolvedValue({ rows: [] });   // RiskScores
    mockDb.queryOne.mockReset();
    mockDb.queryOne.mockResolvedValue({ cnt: 0 });   // history + context counts
  });

  it('degrades to 200 when an optional table/view is absent (missing-schema code)', async () => {
    mockDb.query.mockRejectedValueOnce({ code: '42P01' }); // RiskScores table missing
    const res = await request(app).get(`/api/resources/${VALID_ID}`);
    expect(res.status).toBe(200);
  });

  it('surfaces a 500 when an optional read fails for a non-schema reason', async () => {
    mockDb.query.mockRejectedValueOnce(new Error('connection reset')); // real failure
    const res = await request(app).get(`/api/resources/${VALID_ID}`);
    expect(res.status).toBe(500);
  });

  it('counts only Resource-typed context memberships, matching the contexts list', async () => {
    mockDb.queryOne.mockResolvedValue({ cnt: 3 });
    const res = await request(app).get(`/api/resources/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.contextCount).toBe(3);
    const ctxSql = mockDb.queryOne.mock.calls.map(([sql]) => sql).find(sql => sql.includes('"ContextMembers"'));
    expect(ctxSql).toContain(`"memberType" = 'Resource'`);
  });

  it('counts only live members, business roles and parents (soft-deleted = history)', async () => {
    await request(app).get(`/api/resources/${VALID_ID}`);
    const sqls = timedQuery.mock.calls.map(([sql]) => sql);
    const breakdown = sqls.find((s) => s.includes('GROUP BY ra."assignmentType"'));
    expect(breakdown).toContain('ra."deletedAt" IS NULL');
    expect(breakdown).toContain('p."deletedAt" IS NOT NULL');
    expect(sqls.find((s) => s.includes('br."resourceType" = \'BusinessRole\''))).toContain('br."deletedAt" IS NULL');
    expect(sqls.find((s) => s.includes('INNER JOIN "Resources" pr'))).toContain('pr."deletedAt" IS NULL');
  });
});

describe('GET /resources/:id/contexts', () => {
  beforeEach(() => {
    mockDb.query.mockReset();
    mockDb.query.mockResolvedValue({ rows: [] });
  });

  it('400 on a malformed id', async () => {
    const res = await request(app).get('/api/resources/not-a-uuid/contexts');
    expect(res.status).toBe(400);
    expect(mockDb.query).not.toHaveBeenCalled();
  });

  it('returns the contexts via the shared ContextMembers join', async () => {
    mockDb.query.mockResolvedValue({
      rows: [{ id: 'c1', displayName: 'M365', contextType: 'group-category', targetType: 'Resource', variant: 'generated' }],
    });
    const res = await request(app).get(`/api/resources/${VALID_ID}/contexts`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { id: 'c1', displayName: 'M365', contextType: 'group-category', targetType: 'Resource', variant: 'generated' },
    ]);
    const [sql, values] = mockDb.query.mock.calls[0];
    expect(sql).toContain('FROM "ContextMembers" cm');
    expect(sql).toContain('cm."memberType" = \'Resource\'');
    expect(sql).toContain('cm."memberId"::text = $1');
    expect(values).toEqual([VALID_ID]);
  });

  it('500 when the query fails', async () => {
    mockDb.query.mockRejectedValue(new Error('boom'));
    const res = await request(app).get(`/api/resources/${VALID_ID}/contexts`);
    expect(res.status).toBe(500);
  });
});

describe('GET /resources/:id — lazy-loaded sub-resources', () => {
  it('assignments returns rows', async () => {
    timedQuery.mockResolvedValue({ rows: [{ principalId: 'p1', assignmentType: 'Direct' }] });
    const res = await request(app).get(`/api/resources/${VALID_ID}/assignments`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ principalId: 'p1', assignmentType: 'Direct' }]);
  });
  it('business-roles returns rows', async () => {
    timedQuery.mockResolvedValue({ rows: [{ businessRoleId: 'br1' }] });
    expect((await request(app).get(`/api/resources/${VALID_ID}/business-roles`)).status).toBe(200);
  });
  it('parent-resources returns rows', async () => {
    timedQuery.mockResolvedValue({ rows: [{ parentResourceId: 'pr1' }] });
    expect((await request(app).get(`/api/resources/${VALID_ID}/parent-resources`)).status).toBe(200);
  });
  it('members returns rows from the permission view', async () => {
    timedQuery.mockResolvedValue({ rows: [{ memberId: 'm1' }] });
    const res = await request(app).get(`/api/resources/${VALID_ID}/members`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ memberId: 'm1' }]);
  });
  it('history maps _history rows with a synthesised ValidTo', async () => {
    mockDb.query.mockResolvedValue({ rows: [
      { operation: 'U', changedAt: '2026-02-01', rowData: { displayName: 'B' } },
      { operation: 'I', changedAt: '2026-01-01', rowData: { displayName: 'A' } },
    ] });
    const res = await request(app).get(`/api/resources/${VALID_ID}/history`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].ValidTo).toBeNull();               // newest row
    expect(res.body[1].ValidTo).toBe('2026-02-01');       // prior row's changedAt
  });
  it('history returns [] on query failure', async () => {
    mockDb.query.mockRejectedValue(new Error('boom'));
    const res = await request(app).get(`/api/resources/${VALID_ID}/history`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
  it('rejects a malformed id with 400 on every sub-resource', async () => {
    for (const sub of ['assignments', 'business-roles', 'parent-resources', 'members', 'history']) {
      expect((await request(app).get(`/api/resources/not-a-uuid/${sub}`)).status).toBe(400);
    }
  });
  it('surfaces a sub-resource query failure as 500', async () => {
    timedQuery.mockRejectedValue(new Error('boom'));
    expect((await request(app).get(`/api/resources/${VALID_ID}/assignments`)).status).toBe(500);
  });
  // Soft-deleted rows are history: the lists keep them but flag them and sort
  // them last. SQL-blind mock, so this only pins the shape — the real behaviour
  // is in resourceAndRoleDetailHistory.contract.test.js.
  it.each([
    ['assignments', 'LEAST(ra."deletedAt", h."deletedAt") AS "deletedAt"'],
    ['business-roles', 'br."deletedAt" AS "deletedAt"'],
    ['parent-resources', 'pr."deletedAt" AS "deletedAt"'],
  ])('%s flags history with deleted + deletedAt, current rows first', async (sub, deletedAtExpr) => {
    timedQuery.mockResolvedValue({ rows: [] });
    await request(app).get(`/api/resources/${VALID_ID}/${sub}`);
    const [sql] = timedQuery.mock.calls[0];
    expect(sql).toContain('AS "deleted"');
    expect(sql).toContain(deletedAtExpr);
    expect(sql).toMatch(/ORDER BY "deleted",/);
  });
});

describe('GET /resource-columns', () => {
  it('schema=true returns column-name objects incl. the virtual __resourceTag and __system', async () => {
    const res = await request(app).get('/api/resource-columns?schema=true');
    expect(res.status).toBe(200);
    expect(res.body.some((c) => c.column === 'displayName')).toBe(true);
    expect(res.body.some((c) => c.column === '__resourceTag')).toBe(true);
    expect(res.body.find((c) => c.column === '__system').values).toEqual([]);
  });

  it('offers __system valued by system display name', async () => {
    mockDb.query.mockImplementation((sql) => Promise.resolve(
      /FROM "Systems"/.test(String(sql)) ? { rows: [{ displayName: 'Contoso HR' }] } : { rows: [] }
    ));
    const res = await request(app).get('/api/resource-columns');
    expect(res.status).toBe(200);
    expect(res.body.find((c) => c.column === '__system').values).toEqual(['Contoso HR']);
  });
});

describe('GET /resources/:id — missing optional tables are swallowed', () => {
  it('renders the detail with zero counts when every optional query 42P01s', async () => {
    const missing = Object.assign(new Error('undefined table'), { code: '42P01' });
    timedQuery.mockImplementation((sql) =>
      /FROM "Resources" WHERE id/.test(sql)
        ? Promise.resolve({ rows: [{ id: VALID_ID, displayName: 'R' }] }) // attributes succeed
        : Promise.reject(missing));                                       // tags/member(+fallback)/ap/parent
    mockDb.query.mockRejectedValue(missing);     // risk-score merge
    mockDb.queryOne.mockRejectedValue(missing);  // history + context counts
    const res = await request(app).get(`/api/resources/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      memberCount: 0, accessPackageCount: 0, parentResourceCount: 0,
      historyCount: 0, hasHistory: false, contextCount: 0, tags: [],
    });
    expect(res.body.assignmentByType).toEqual({ Direct: 0, Indirect: 0, Eligible: 0 });
  });
});

describe('GET /resources/:id — owners', () => {
  const row = (extendedAttributes) => ({ rows: [{ id: VALID_ID, displayName: 'Eng', cnt: 0, extendedAttributes }] });
  beforeEach(() => {
    mockDb.queryOne.mockResolvedValue({ cnt: 0 });
  });

  it('returns the linked owners of the resource, one entry per person', async () => {
    timedQuery.mockResolvedValue(row(null));
    mockDb.query.mockImplementation(async (sql) => (sql.includes('"parentResourceId" = ANY')
      ? { rows: [{ id: VALID_ID, ownerId: 'p1', ownerName: 'Ada', ownerEmail: 'ada@x' }] }
      : { rows: [] }));
    const res = await request(app).get(`/api/resources/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.owners).toEqual([{ principalId: 'p1', displayName: 'Ada', email: 'ada@x', via: 'link' }]);
    const linked = mockDb.query.mock.calls.find(([sql]) => sql.includes('"parentResourceId" = ANY'));
    expect(linked[1]).toEqual([[VALID_ID]]);
  });

  it('reads the owner the source named from the resource\'s own attributes', async () => {
    timedQuery.mockResolvedValue(row({ ownerId: 'spt-1', ownerName: 'Grace Hopper' }));
    const res = await request(app).get(`/api/resources/${VALID_ID}`);
    expect(res.body.owners).toEqual([{ principalId: null, displayName: 'Grace Hopper', email: null, via: 'source' }]);
  });

  it('is an empty list for a resource nobody owns, and when the tables are missing', async () => {
    timedQuery.mockResolvedValue(row(null));
    expect((await request(app).get(`/api/resources/${VALID_ID}`)).body.owners).toEqual([]);
    mockDb.query.mockImplementation(async (sql) => {
      if (sql.includes('"parentResourceId" = ANY')) throw Object.assign(new Error('undefined table'), { code: '42P01' });
      return { rows: [] };
    });
    const res = await request(app).get(`/api/resources/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.owners).toEqual([]);
  });

  it('surfaces a 500 when the owner read fails for a non-schema reason', async () => {
    timedQuery.mockResolvedValue(row(null));
    mockDb.query.mockImplementation(async (sql) => {
      if (sql.includes('"parentResourceId" = ANY')) throw new Error('connection reset');
      return { rows: [] };
    });
    expect((await request(app).get(`/api/resources/${VALID_ID}`)).status).toBe(500);
  });
});
