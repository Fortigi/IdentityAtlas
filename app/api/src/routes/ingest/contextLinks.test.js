// Unit tests for routes/ingest/contextLinks.js — context roles and SameUnitAs
// links sent by a crawler. DB and crawler auth mocked.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

vi.mock('../../db/connection.js');   // picks up src/db/__mocks__/connection.js
import { query, tx } from '../../db/connection.js';
vi.mock('../../middleware/auth.js', () => ({
  requirePermission: () => (_req, _res, next) => next(),
}));
const { mockHasPermission, mockHasSystemAccess } = vi.hoisted(() => ({
  mockHasPermission: vi.fn(),
  mockHasSystemAccess: vi.fn(),
}));
vi.mock('../../middleware/crawlerAuth.js', () => ({
  crawlerHasPermission: mockHasPermission,
  crawlerHasSystemAccess: mockHasSystemAccess,
}));

const {
  default: router, parseLinkEnvelope, parseRoleRecords, parseRelationshipRecords,
  roleInsertSql, RELATIONSHIP_INSERT_SQL, MAX_LINK_RECORDS,
  ROLE_RECONCILE_SQL, roleReconcileParams, parseRoleSyncMode, resolveRoleRecordRefs,
} = await import('./contextLinks.js');
const { deterministicGuid } = await import('../../ingest/normalization.js');
const app = mountRouter(router);

const CTX  = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const CTX2 = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const P1   = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const I1   = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

beforeEach(() => {
  query.mockReset();
  mockHasPermission.mockReset().mockReturnValue(true);
  mockHasSystemAccess.mockReset().mockReturnValue(true);
});

describe('parseLinkEnvelope', () => {
  it('returns the system as a number and the records', () => {
    expect(parseLinkEnvelope({ systemId: '7', records: [] })).toEqual({ systemId: 7, records: [] });
  });

  it.each([
    ['no body', undefined, /JSON object/],
    ['an array body', [], /JSON object/],
    ['no systemId', { records: [] }, /systemId/],
    ['a zero systemId', { systemId: 0, records: [] }, /systemId/],
    ['a fractional systemId', { systemId: 1.5, records: [] }, /systemId/],
    ['records that are not an array', { systemId: 3, records: {} }, /records must be an array/],
  ])('rejects %s', (_label, body, message) => {
    expect(parseLinkEnvelope(body)).toMatchObject({ status: 400, message });
  });

  it('caps the batch at MAX_LINK_RECORDS, and accepts exactly that many', () => {
    expect(parseLinkEnvelope({ systemId: 3, records: new Array(MAX_LINK_RECORDS).fill({}) }).records).toHaveLength(MAX_LINK_RECORDS);
    expect(parseLinkEnvelope({ systemId: 3, records: new Array(MAX_LINK_RECORDS + 1).fill({}) }))
      .toMatchObject({ status: 400, message: /At most 5000/ });
  });
});

describe('parseRoleRecords', () => {
  it('lower-cases the context and keeps the parsed role', () => {
    expect(parseRoleRecords([{ contextId: CTX.toUpperCase(), role: 'Responsible', identityId: I1 }]))
      .toEqual({ rows: [{ contextId: CTX, role: 'Responsible', holderCol: 'identityId', holderId: I1 }] });
  });

  it('names the index of the first bad record', () => {
    const ok = { contextId: CTX, role: 'Accountable', principalId: P1 };
    expect(parseRoleRecords([ok, { role: 'Accountable', principalId: P1 }]))
      .toMatchObject({ status: 400, message: 'records[1]: contextId (uuid) is required' });
    expect(parseRoleRecords([ok, ok, { contextId: CTX, role: 'Owner', principalId: P1 }]))
      .toMatchObject({ status: 400, message: /^records\[2\]: role must be one of/ });
    expect(parseRoleRecords([null])).toMatchObject({ status: 400, message: /^records\[0\]: contextId/ });
  });
});

describe('resolveRoleRecordRefs (external ids → the ids the other endpoints created)', () => {
  // A system prefix with a hyphen in it: splitting idPrefix on the first hyphen
  // would give "odoo" and a different namespace, so these expectations only hold
  // when the known "-context-roles" suffix is stripped.
  const PREFIX = 'odoo-sys7-context-roles';
  const ctxId = deterministicGuid('odoo-sys7-contexts', 'department:4');
  const personId = deterministicGuid('odoo-sys7-identities', 'E0003');

  it('resolves the context and the person, each in its own namespace', () => {
    const [out] = resolveRoleRecordRefs(
      [{ contextExternalId: 'department:4', role: 'Accountable', identityExternalId: 'E0003' }], PREFIX);
    expect(out.contextId).toBe(ctxId);
    expect(out.identityId).toBe(personId);
    expect(out.contextId).not.toBe(deterministicGuid('odoo-contexts', 'department:4'));
    expect(out.identityId).not.toBe(deterministicGuid('odoo-sys7-contexts', 'E0003'));
    expect(parseRoleRecords([out]).rows).toEqual([{ contextId: ctxId, role: 'Accountable', holderCol: 'identityId', holderId: personId }]);
  });

  it('resolves a principal holder into principalId', () => {
    const [out] = resolveRoleRecordRefs([{ contextExternalId: 'x', role: 'Responsible', principalExternalId: 'u1' }], PREFIX);
    expect(out.principalId).toBe(deterministicGuid('odoo-sys7-principals', 'u1'));
    expect(out.identityId).toBeUndefined();
  });

  it('keeps an id the record already names', () => {
    const [out] = resolveRoleRecordRefs([{ contextId: CTX, contextExternalId: 'department:4', role: 'Accountable', identityId: I1 }], PREFIX);
    expect(out.contextId).toBe(CTX);
    expect(out.identityId).toBe(I1);
  });

  it('passes the records through untouched without an idPrefix, and leaves a non-object for the parser to refuse', () => {
    const records = [{ contextExternalId: 'department:4', role: 'Accountable', identityExternalId: 'E0003' }];
    expect(resolveRoleRecordRefs(records, undefined)).toBe(records);
    expect(resolveRoleRecordRefs('nope', PREFIX)).toBe('nope');
    expect(resolveRoleRecordRefs([null], PREFIX)).toEqual([null]);
    expect(parseRoleRecords(resolveRoleRecordRefs(records, undefined))).toMatchObject({ status: 400, message: /records\[0\]: contextId/ });
  });
});

describe('parseRelationshipRecords', () => {
  it('accepts a SameUnitAs link between two contexts', () => {
    expect(parseRelationshipRecords([{ contextId: CTX, relatedContextId: CTX2.toUpperCase(), relationshipType: 'SameUnitAs' }]))
      .toEqual({ rows: [{ contextId: CTX, relatedContextId: CTX2, relationshipType: 'SameUnitAs' }] });
  });

  it('refuses a self-link even when the case differs, and an unknown type', () => {
    expect(parseRelationshipRecords([{ contextId: CTX, relatedContextId: CTX.toUpperCase(), relationshipType: 'SameUnitAs' }]))
      .toMatchObject({ status: 400, message: 'records[0]: A context cannot relate to itself' });
    expect(parseRelationshipRecords([{ contextId: CTX, relatedContextId: CTX2, relationshipType: 'Contains' }]))
      .toMatchObject({ status: 400, message: /^records\[0\]: relationshipType must be one of/ });
  });
});

describe('the insert statements', () => {
  it('join the holder table that matches the holder column, and write sync rows only for owned role-bearing contexts', () => {
    const p = roleInsertSql('principalId');
    expect(p).toContain('"ContextRoles" ("contextId", "principalId", role, "addedBy")');
    expect(p).toContain('JOIN "Principals" h');
    expect(p).toMatch(/'sync'/);
    expect(p).toContain('c."scopeSystemId" = $4');
    expect(p).toContain('c."contextCategory" = ANY($5::text[])');
    expect(p).toContain('ON CONFLICT DO NOTHING');
    const i = roleInsertSql('identityId');
    expect(i).toContain('"identityId", role');
    expect(i).toContain('JOIN "Identities" h');
  });

  it('links only an owned context to one holding a different kind of member', () => {
    expect(RELATIONSHIP_INSERT_SQL).toContain('b."targetType" <> a."targetType"');
    expect(RELATIONSHIP_INSERT_SQL).toContain('a."scopeSystemId" = $4');
    expect(RELATIONSHIP_INSERT_SQL).toMatch(/'sync'/);
    expect(RELATIONSHIP_INSERT_SQL).toContain('ON CONFLICT DO NOTHING');
  });
});

describe('POST /ingest/context-roles', () => {
  const body = {
    systemId: 3,
    records: [
      { contextId: CTX, role: 'Accountable', principalId: P1 },
      { contextId: CTX, role: 'Responsible', identityId: I1 },
    ],
  };

  it('inserts each record with its own parameters and reports inserted vs skipped', async () => {
    query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 });
    const res = await request(app).post('/api/ingest/context-roles').send(body);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ inserted: 1, skipped: 1 });
    expect(query).toHaveBeenCalledTimes(2);
    const [sql1, params1] = query.mock.calls[0];
    expect(sql1).toContain('JOIN "Principals" h');
    expect(params1).toEqual([CTX, P1, 'Accountable', 3, ['OrganizationalUnit', 'LogicalApplication', 'Catalog']]);
    const [sql2, params2] = query.mock.calls[1];
    expect(sql2).toContain('JOIN "Identities" h');
    expect(params2).toEqual([CTX, I1, 'Responsible', 3, ['OrganizationalUnit', 'LogicalApplication', 'Catalog']]);
  });

  it('writes a role named by external ids under the ids they resolve to', async () => {
    query.mockResolvedValueOnce({ rowCount: 1 });
    const res = await request(app).post('/api/ingest/context-roles').send({
      systemId: 3, idPrefix: 'odoo-sys3-context-roles',
      records: [{ contextExternalId: 'department:4', role: 'Accountable', identityExternalId: 'E0003' }],
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ inserted: 1, skipped: 0 });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('JOIN "Identities" h');
    expect(params.slice(0, 4)).toEqual([
      deterministicGuid('odoo-sys3-contexts', 'department:4'), deterministicGuid('odoo-sys3-identities', 'E0003'), 'Accountable', 3,
    ]);
  });

  it('stays additive for a delta, or no syncMode at all: nothing is removed', async () => {
    query.mockResolvedValue({ rowCount: 1 });
    for (const syncMode of [undefined, 'delta']) {
      query.mockClear(); tx.mockClear();
      const res = await request(app).post('/api/ingest/context-roles').send({ ...body, syncMode, scope: { contextType: 'AccessPackageCatalog' } });
      expect(res.body).toEqual({ inserted: 2, skipped: 0 });
      expect(tx).not.toHaveBeenCalled();
      expect(query.mock.calls.some(([sql]) => /DELETE/.test(sql))).toBe(false);
    }
  });

  it('checks the ingest permission and access to the envelope system', async () => {
    query.mockResolvedValue({ rowCount: 1 });
    await request(app).post('/api/ingest/context-roles').send(body);
    expect(mockHasPermission.mock.calls[0][1]).toBe('ingest');
    expect(mockHasSystemAccess.mock.calls[0][1]).toBe(3);
  });

  it('403 without the ingest permission, before reading the body', async () => {
    mockHasPermission.mockReturnValue(false);
    const res = await request(app).post('/api/ingest/context-roles').send({});
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Insufficient permissions');
    expect(query).not.toHaveBeenCalled();
  });

  it('403 for a system the crawler may not write', async () => {
    mockHasSystemAccess.mockReturnValue(false);
    const res = await request(app).post('/api/ingest/context-roles').send(body);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Crawler does not have access to system 3');
    expect(query).not.toHaveBeenCalled();
  });

  it('400 on a bad envelope or a bad record, writing nothing', async () => {
    const noSystem = await request(app).post('/api/ingest/context-roles').send({ records: [] });
    expect(noSystem.status).toBe(400);
    const badRecord = await request(app).post('/api/ingest/context-roles')
      .send({ systemId: 3, records: [body.records[0], { contextId: CTX, role: 'Accountable' }] });
    expect(badRecord.status).toBe(400);
    expect(badRecord.body.error).toMatch(/^records\[1\]: Exactly one of principalId or identityId/);
    expect(query).not.toHaveBeenCalled();
  });

  it('answers an empty batch with zero counts', async () => {
    const res = await request(app).post('/api/ingest/context-roles').send({ systemId: 3, records: [] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ inserted: 0, skipped: 0 });
  });

  it('500 when the database fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).post('/api/ingest/context-roles').send(body);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Failed to ingest context-roles');
    spy.mockRestore();
  });
});

describe('a full role sync (reconcile)', () => {
  const rows = [
    { contextId: CTX, role: 'Accountable', holderCol: 'principalId', holderId: P1 },
    { contextId: CTX2, role: 'Responsible', holderCol: 'identityId', holderId: I1 },
  ];

  it('parses the mode: full needs a contextType, anything else stays additive', () => {
    expect(parseRoleSyncMode({ syncMode: 'full', scope: { contextType: ' AccessPackageCatalog ' } })).toEqual({ full: true, contextType: 'AccessPackageCatalog' });
    expect(parseRoleSyncMode({ syncMode: 'delta' })).toEqual({ full: false });
    expect(parseRoleSyncMode({})).toEqual({ full: false });
    expect(parseRoleSyncMode(undefined)).toEqual({ full: false });
    for (const scope of [undefined, {}, { contextType: '' }, { contextType: '  ' }, { contextType: 7 }]) {
      expect(parseRoleSyncMode({ syncMode: 'full', scope })).toMatchObject({ status: 400, message: /scope\.contextType/ });
    }
  });

  it('removes only sync rows on the system’s own synced contexts of that type that the batch no longer states', () => {
    expect(ROLE_RECONCILE_SQL).toContain(`r."addedBy" = 'sync'`);
    expect(ROLE_RECONCILE_SQL).toContain(`c.variant = 'synced' AND c."scopeSystemId" = $1 AND c."contextType" = $2`);
    expect(ROLE_RECONCILE_SQL).toContain('k."contextId" = r."contextId" AND k.role = r.role');
    expect(ROLE_RECONCILE_SQL).toContain(`CASE k.col WHEN 'principalId' THEN r."principalId" ELSE r."identityId" END`);
  });

  it('passes the batch as parallel arrays, one entry per row', () => {
    expect(roleReconcileParams(3, 'AccessPackageCatalog', rows)).toEqual([
      3, 'AccessPackageCatalog', [CTX, CTX2], ['Accountable', 'Responsible'], ['principalId', 'identityId'], [P1, I1],
    ]);
    expect(roleReconcileParams(3, 'X', [])).toEqual([3, 'X', [], [], [], []]);
  });

  it('reconciles first, then adds, in one transaction, and reports what it removed', async () => {
    query.mockResolvedValueOnce({ rowCount: 4 }).mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 });
    const res = await request(app).post('/api/ingest/context-roles').send({
      systemId: 3, syncMode: 'full', scope: { contextType: 'AccessPackageCatalog' },
      records: [
        { contextId: CTX, role: 'Accountable', principalId: P1 },
        { contextId: CTX2, role: 'Responsible', identityId: I1 },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ inserted: 1, skipped: 1, removed: 4 });
    expect(tx).toHaveBeenCalledTimes(1);
    expect(query.mock.calls.map(([sql]) => sql.trim().split(/\s+/)[0])).toEqual(['DELETE', 'INSERT', 'INSERT']);
    expect(query.mock.calls[0][1]).toEqual(roleReconcileParams(3, 'AccessPackageCatalog', rows));
  });

  it('an empty full batch removes every sync role of that type, and adds nothing', async () => {
    query.mockResolvedValueOnce({ rowCount: 2 });
    const res = await request(app).post('/api/ingest/context-roles')
      .send({ systemId: 3, syncMode: 'full', scope: { contextType: 'AccessPackageCatalog' }, records: [] });
    expect(res.body).toEqual({ inserted: 0, skipped: 0, removed: 2 });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('400 for a full sync without a contextType, writing nothing', async () => {
    const res = await request(app).post('/api/ingest/context-roles').send({ systemId: 3, syncMode: 'full', records: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('a full role sync needs scope.contextType');
    expect(query).not.toHaveBeenCalled();
  });

  it('500 when the reconcile fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).post('/api/ingest/context-roles')
      .send({ systemId: 3, syncMode: 'full', scope: { contextType: 'AccessPackageCatalog' }, records: [] });
    expect(res.status).toBe(500);
    spy.mockRestore();
  });
});

describe('POST /ingest/context-relationships', () => {
  it('inserts the link with the envelope system as the owner check', async () => {
    query.mockResolvedValueOnce({ rowCount: 1 });
    const res = await request(app).post('/api/ingest/context-relationships')
      .send({ systemId: 2, records: [{ contextId: CTX, relatedContextId: CTX2, relationshipType: 'SameUnitAs' }] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ inserted: 1, skipped: 0 });
    expect(query).toHaveBeenCalledWith(RELATIONSHIP_INSERT_SQL, [CTX, CTX2, 'SameUnitAs', 2]);
  });

  it('counts a link that did not land as skipped', async () => {
    query.mockResolvedValueOnce({});
    const res = await request(app).post('/api/ingest/context-relationships')
      .send({ systemId: 2, records: [{ contextId: CTX, relatedContextId: CTX2, relationshipType: 'SameUnitAs' }] });
    expect(res.body).toEqual({ inserted: 0, skipped: 1 });
  });

  it('500 when the database fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).post('/api/ingest/context-relationships')
      .send({ systemId: 2, records: [{ contextId: CTX, relatedContextId: CTX2, relationshipType: 'SameUnitAs' }] });
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Failed to ingest context-relationships');
    expect(spy.mock.calls[0][0]).toBe('POST ingest/context-relationships failed:');
    spy.mockRestore();
  });

  it('400 on a self-link', async () => {
    const res = await request(app).post('/api/ingest/context-relationships')
      .send({ systemId: 2, records: [{ contextId: CTX, relatedContextId: CTX, relationshipType: 'SameUnitAs' }] });
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('insertRoleRows / insertRelationshipRows (in-process writers)', () => {
  it('add the rows for the given system under the endpoints\' SQL and count what landed', async () => {
    const { insertRoleRows, insertRelationshipRows } = await import('./contextLinks.js');
    query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 });
    const roles = await insertRoleRows([
      { contextId: CTX, role: 'Responsible', holderCol: 'principalId', holderId: P1 },
      { contextId: CTX2, role: 'Responsible', holderCol: 'principalId', holderId: P1 },
    ], 9);
    expect(roles).toEqual({ inserted: 1, skipped: 1 });
    expect(query.mock.calls[0]).toEqual([roleInsertSql('principalId'), [CTX, P1, 'Responsible', 9, ['OrganizationalUnit', 'LogicalApplication', 'Catalog']]]);

    query.mockResolvedValueOnce({ rowCount: 1 });
    expect(await insertRelationshipRows([{ contextId: CTX, relatedContextId: CTX2, relationshipType: 'SameUnitAs' }], 9))
      .toEqual({ inserted: 1, skipped: 0 });
    expect(query.mock.calls[2]).toEqual([RELATIONSHIP_INSERT_SQL, [CTX, CTX2, 'SameUnitAs', 9]]);
  });

  it('insertOwnerRows writes the owner reconcile\'s own rows (sourceOwner), not crawler sync rows', async () => {
    const { insertOwnerRows } = await import('./contextLinks.js');
    query.mockResolvedValueOnce({ rowCount: 1 });
    expect(await insertOwnerRows([{ contextId: CTX, role: 'Accountable', holderCol: 'principalId', holderId: P1 }], 9))
      .toEqual({ inserted: 1, skipped: 0 });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toBe(roleInsertSql('principalId', 'sourceOwner'));
    expect(sql).toMatch(/SELECT c\.id, h\.id, \$3, 'sourceOwner'/);
    expect(sql).not.toMatch(/'sync'/);
    expect(params).toEqual([CTX, P1, 'Accountable', 9, ['OrganizationalUnit', 'LogicalApplication', 'Catalog']]);
  });
});

describe('roleInsertSql addedBy', () => {
  it('writes sync by default and refuses any value other than sync or sourceOwner', () => {
    expect(roleInsertSql('principalId')).toMatch(/SELECT c\.id, h\.id, \$3, 'sync'/);
    expect(() => roleInsertSql('principalId', 'analyst')).toThrow(/unsupported addedBy analyst/);
    expect(() => roleInsertSql('principalId', "x'; DROP TABLE t; --")).toThrow(/unsupported addedBy/);
  });
});
