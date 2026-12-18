// Contract test — matrix/resourceParents.js against real PostgreSQL 16.
//
// The unit tests pin the SQL text against a mocked pool. This seeds the case
// #1783 is about — two applications with the same name, each with an app role
// of the same name — plus the relationships that must NOT count as "belongs
// to" (a business role's Contains, a GrantsAccessTo), an ownership link, and a
// soft-deleted parent, and checks what the matrix sidecar returns.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { fetchResourceParents } from '../src/matrix/resourceParents.js';
import { deleteSystemScopedRows } from '../test-utils/systemScopedCleanup.js';

const SYS_NAME = 'contract-resource-parents';
let pool;
let systemId;
const id = {};

async function resource(name, type, { deleted = false, ext = null } = {}) {
  const r = await pool.query(
    `INSERT INTO "Resources" ("systemId", "displayName", "resourceType", "deletedAt", "extendedAttributes")
     VALUES ($1, $2, $3, $4, $5) RETURNING "id"`,
    [systemId, name, type, deleted ? new Date() : null, ext],
  );
  return r.rows[0].id;
}

async function link(parent, child, relationshipType) {
  await pool.query(
    `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId")
     VALUES ($1, $2, $3, $4)`,
    [parent, child, relationshipType, systemId],
  );
}

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  const sys = await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', $1) RETURNING "id"`,
    [SYS_NAME],
  );
  systemId = sys.rows[0].id;

  id.appProd = await resource('Identity Atlas', 'Application', { ext: { appId: '11111111-aaaa-4aaa-8aaa-000000000001' } });
  id.appTest = await resource('Identity Atlas', 'Application', { ext: { appId: '22222222-bbbb-4bbb-8bbb-000000000002' } });
  id.roleProd = await resource('Admin on Identity Atlas', 'AppRole');
  id.roleTest = await resource('Admin on Identity Atlas', 'AppRole');
  id.group = await resource('APP-IdentityAtlas-Admins', 'Group');
  id.groupOwners = await resource('APP-IdentityAtlas-Admins', 'GroupOwnership');
  id.businessRole = await resource('IAM Engineer', 'BusinessRole');
  id.csvParent = await resource('Legacy bundle', 'Bundle');
  id.goneApp = await resource('Retired app', 'Application', { deleted: true });
  id.orphanRole = await resource('Reader on Retired app', 'AppRole');

  await link(id.appProd, id.roleProd, 'HasAppRole');
  await link(id.appTest, id.roleTest, 'HasAppRole');
  await link(id.group, id.groupOwners, 'HasOwnership');
  // Reach-through links: never a parent label.
  await link(id.businessRole, id.roleProd, 'Contains');
  await link(id.csvParent, id.roleTest, 'GrantsAccessTo');
  // A parent deleted in the source: the row gets no label.
  await link(id.goneApp, id.orphanRole, 'HasAppRole');
});

afterAll(async () => {
  await deleteSystemScopedRows(pool, systemId);
  await pool.end();
});

describe('fetchResourceParents (real Postgres)', () => {
  it('tells two same-named app roles apart by their own application', async () => {
    const out = await fetchResourceParents(pool, null, [id.roleProd, id.roleTest]);
    const byRow = Object.fromEntries(out.map((e) => [e.resourceId, e.parents]));
    const app = (appId, pid, distinguisher) => ({ id: pid, displayName: 'Identity Atlas', resourceType: 'Application', relationshipType: 'HasAppRole', appId, distinguisher });
    expect(byRow[id.roleProd]).toEqual([app('11111111-aaaa-4aaa-8aaa-000000000001', id.appProd, '11111111')]);
    expect(byRow[id.roleTest]).toEqual([app('22222222-bbbb-4bbb-8bbb-000000000002', id.appTest, '22222222')]);
  });

  it('names the owned group on an ownership row', async () => {
    const out = await fetchResourceParents(pool, null, [id.groupOwners]);
    expect(out).toEqual([{ resourceId: id.groupOwners, parents: [{ id: id.group, displayName: 'APP-IdentityAtlas-Admins', resourceType: 'Group', relationshipType: 'HasOwnership' }] }]);
  });

  it('gives no label for a soft-deleted parent or a resource without one', async () => {
    const out = await fetchResourceParents(pool, null, [id.orphanRole, id.group]);
    expect(out).toEqual([]);
  });
});
