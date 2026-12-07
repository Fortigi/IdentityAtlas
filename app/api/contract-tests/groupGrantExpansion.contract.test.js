// Contract test — ingest/groupGrantExpansion.js against real PostgreSQL 16 (#1785).
//
// The unit tests pin the SQL text; this runs it. Seeded like a directory system
// (groups, people, memberships) plus an Azure-style system that granted a role to
// a group, and checks the derived rows that come out:
//   * a nested chain (Mira ∈ Team ∈ APP-Owners, which holds the role) and a
//     second holding group, recorded together in viaGroupIds;
//   * a governed membership makes the derived row governed;
//   * a soft-deleted membership and an unknown holder derive nothing;
//   * a resource the directory crawler already materialized is not doubled;
//   * running twice changes nothing; taking a membership away removes the row;
//   * no crawler delete-by-key can remove a derived row;
//   * the matrix's inherited-access fold reaches the members at a child scope.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { expandGroupHeldGrants } from '../src/ingest/groupGrantExpansion.js';
import { buildDeleteByKeysSql, DELETE_BY_KEY_ENTITIES } from '../src/ingest/deleteByKeys.js';
import { buildInheritedFlatRows } from '../src/matrix/inheritedAccess.js';
import { deleteSystemScopedRows } from '../test-utils/systemScopedCleanup.js';

let pool;
const sys = {};
const id = {};

async function system(name) {
  const r = await pool.query(`INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', $1) RETURNING "id"`, [name]);
  return r.rows[0].id;
}
async function resource(systemId, name, type, ext = null) {
  const r = await pool.query(
    `INSERT INTO "Resources" ("systemId", "displayName", "resourceType", "extendedAttributes") VALUES ($1, $2, $3, $4) RETURNING "id"`,
    [systemId, name, type, ext]);
  return r.rows[0].id;
}
async function person(name) {
  const r = await pool.query(
    `INSERT INTO "Principals" ("systemId", "displayName", "principalType") VALUES ($1, $2, 'User') RETURNING "id"`,
    [sys.dir, name]);
  return r.rows[0].id;
}
async function assign(systemId, resourceId, principalId, type, { governed = false, deleted = false, principalType = 'User', effect = 'allow', scope = 'selfAndDescendants' } = {}) {
  await pool.query(
    `INSERT INTO "ResourceAssignments"
       ("resourceId", "principalId", "assignmentType", "systemId", "principalType", "governed", "deletedAt", "effect", "propagationScope")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [resourceId, principalId, type, systemId, principalType, governed, deleted ? new Date() : null, effect, scope]);
}
async function derivedOf(resourceId) {
  const { rows } = await pool.query(
    `SELECT "principalId", "assignmentType", governed, "systemId", effect, "propagationScope", "extendedAttributes"
       FROM "ResourceAssignments" WHERE "resourceId" = $1 AND derived ORDER BY "principalId"`, [resourceId]);
  return rows;
}
const byPrincipal = (rows) => Object.fromEntries(rows.map(r => [r.principalId, r]));

beforeAll(async () => {
  process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  sys.dir = await system('contract-gge-directory');
  sys.arm = await system('contract-gge-azure');

  id.team = await resource(sys.dir, 'Team', 'Group');
  id.owners = await resource(sys.dir, 'APP-Owners', 'Group');
  id.two = await resource(sys.dir, 'PRJ-Two', 'Group');
  id.old = await resource(sys.dir, 'Old', 'Group');
  id.appRole = await resource(sys.dir, 'Admin on App', 'AppRole');
  id.mira = await person('Mira');
  id.gov = await person('Govind');
  id.olga = await person('Olga');

  const G = { principalType: 'Group' };
  await assign(sys.dir, id.team, id.mira, 'Direct');
  await assign(sys.dir, id.owners, id.team, 'Direct', G);
  await assign(sys.dir, id.two, id.mira, 'Direct');
  await assign(sys.dir, id.owners, id.gov, 'Direct', { governed: true });
  await assign(sys.dir, id.old, id.olga, 'Direct', { deleted: true });
  // The directory crawler's own flattening: Mira is in APP-Owners through Team,
  // and holds the app role through it. Neither may be doubled.
  await assign(sys.dir, id.owners, id.mira, 'Indirect');
  await assign(sys.dir, id.appRole, id.owners, 'Direct', G);
  await assign(sys.dir, id.appRole, id.mira, 'Indirect');

  // Azure: Subscription ⊃ Key Vault; "Owner @ Subscription" granted to two groups,
  // one to the old group, and one to a group the directory does not know.
  id.sub = await resource(sys.arm, 'Subscription A', 'AzureScope', { scopeTypeLabel: 'Subscription' });
  id.kv = await resource(sys.arm, 'Key Vault 1', 'AzureScope', { scopeTypeLabel: 'KeyVault' });
  await pool.query(
    `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId") VALUES ($1, $2, 'Contains', $3)`,
    [id.sub, id.kv, sys.arm]);
  id.owner = await resource(sys.arm, 'Owner @ Subscription A', 'AzureRoleAssignment',
    { capabilityId: 'contract-gge-owner', targetNodeId: id.sub, roleName: 'Owner' });
  const grant = { ...G, effect: 'allow', scope: 'selfAndDescendants' };
  await assign(sys.arm, id.owner, id.owners, 'Direct', grant);
  await assign(sys.arm, id.owner, id.two, 'Direct', grant);
  await assign(sys.arm, id.owner, id.old, 'Direct', grant);
  id.unknownGroup = '00000000-0000-4000-8000-00000000c0de';
  await assign(sys.arm, id.owner, id.unknownGroup, 'Direct', grant);

  id.first = await expandGroupHeldGrants({ maxRows: 1000 });
});

afterAll(async () => {
  if (pool) {
    for (const s of [sys.arm, sys.dir]) await deleteSystemScopedRows(pool, s);
    await pool.end();
  }
  delete process.env.DATABASE_URL;
});

describe('group-grant expansion (real Postgres)', () => {
  it('gives each member of a holding group, at any depth, one Indirect row on the resource', async () => {
    expect(id.first.status).toBe('ok');
    const rows = byPrincipal(await derivedOf(id.owner));
    expect(Object.keys(rows).sort()).toEqual([id.gov, id.mira].sort());
    const mira = rows[id.mira];
    expect(mira).toMatchObject({ assignmentType: 'Indirect', governed: false, systemId: sys.arm, effect: 'allow', propagationScope: 'selfAndDescendants' });
    expect(mira.extendedAttributes.viaGroupIds).toEqual([id.owners, id.two].sort());
  });

  it('makes a row governed when a membership on the way is governed', async () => {
    const rows = byPrincipal(await derivedOf(id.owner));
    expect(rows[id.gov].governed).toBe(true);
    expect(rows[id.gov].extendedAttributes.viaGroupIds).toEqual([id.owners]);
  });

  it('derives nothing from a soft-deleted membership or a holder the directory does not know', async () => {
    const rows = byPrincipal(await derivedOf(id.owner));
    expect(rows[id.olga]).toBeUndefined();
    const { rows: unknown } = await pool.query(
      `SELECT count(*)::int AS n FROM "ResourceAssignments" WHERE "principalId" = $1 AND "resourceId" = $2`, [id.unknownGroup, id.owner]);
    expect(unknown[0].n).toBe(1); // the group's own grant is still there, untouched
  });

  it('does not double what the directory crawler already materialized', async () => {
    const onRole = byPrincipal(await derivedOf(id.appRole));
    expect(onRole[id.mira]).toBeUndefined();     // crawler's Indirect row exists
    expect(onRole[id.gov]).toMatchObject({ governed: true });
    const onGroup = byPrincipal(await derivedOf(id.owners));
    expect(onGroup[id.mira]).toBeUndefined();    // crawler's nested-membership row exists
    expect(onGroup[id.gov]).toBeUndefined();     // a direct member is not also derived
  });

  it('changes nothing when run again', async () => {
    const again = await expandGroupHeldGrants({ maxRows: 1000 });
    expect(again).toMatchObject({ status: 'ok', inserted: 0, updated: 0, deleted: 0, desired: id.first.desired });
  });

  it('is out of reach of a crawler\'s delete-by-key', async () => {
    const spec = DELETE_BY_KEY_ENTITIES['resource-assignments'];
    const { sql, params } = buildDeleteByKeysSql(spec, [{ resourceId: id.owner, principalId: id.mira, assignmentType: 'Indirect' }], sys.arm);
    const res = await pool.query(sql, params);
    expect(res.rowCount).toBe(0);
  });

  it('lets the matrix fold a group\'s Azure role down to a child scope for each member', async () => {
    const built = {
      hasResource: true, hasSubject: false,
      resource: () => ({ sql: `(SELECT '${id.kv}'::uuid)` }),
      subject: () => ({ sql: null }),
    };
    const flat = await buildInheritedFlatRows(pool, built, 'principal', []);
    const members = new Set(flat.map(r => r.memberId));
    expect(members.has(id.mira)).toBe(true);
    expect(members.has(id.gov)).toBe(true);
  });

  it('follows a membership going away: one route fewer, then no row', async () => {
    await pool.query(`UPDATE "ResourceAssignments" SET "deletedAt" = now() WHERE "resourceId" = $1 AND "principalId" = $2`, [id.two, id.mira]);
    const one = await expandGroupHeldGrants({ maxRows: 1000 });
    expect(one).toMatchObject({ updated: 1, deleted: 0 });
    expect(byPrincipal(await derivedOf(id.owner))[id.mira].extendedAttributes.viaGroupIds).toEqual([id.owners]);

    await pool.query(`UPDATE "ResourceAssignments" SET "deletedAt" = now() WHERE "resourceId" = $1 AND "principalId" = $2`, [id.owners, id.team]);
    const none = await expandGroupHeldGrants({ maxRows: 1000 });
    expect(none.deleted).toBe(1);
    expect(byPrincipal(await derivedOf(id.owner))[id.mira]).toBeUndefined();
  });

  it('changes nothing at all when the cap is lower than what it would derive', async () => {
    const before = (await pool.query(`SELECT count(*)::int AS n FROM "ResourceAssignments" WHERE derived`)).rows[0].n;
    await pool.query(`UPDATE "ResourceAssignments" SET "deletedAt" = NULL WHERE "resourceId" = $1 AND "principalId" = $2`, [id.owners, id.team]);
    const capped = await expandGroupHeldGrants({ maxRows: 1 });
    expect(capped.status).toBe('capped');
    const after = (await pool.query(`SELECT count(*)::int AS n FROM "ResourceAssignments" WHERE derived`)).rows[0].n;
    expect(after).toBe(before);
  });
});
