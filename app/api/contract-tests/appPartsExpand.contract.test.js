// Contract test — an application row expanding to its parts, against real
// PostgreSQL 16 (routes/permissions/childExpand.js through the real routes).
//
// The unit tests pin the SQL text; this checks the rows. Seeded traps:
//   * a soft-deleted part (must not show);
//   * a GrantsAccessTo child (inheritance, not a part — must not show);
//   * a group with an ownership row (a group keeps its own expand, so it must
//     NOT be offered as a parent, and opening it must not list its owners row).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';

let agent, pool, systemId;
const id = {};

async function resource(name, type, deleted = false) {
  return (await pool.query(
    `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType", "deletedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, $4) RETURNING "id"`,
    [systemId, name, type, deleted ? new Date() : null],
  )).rows[0].id;
}

async function link(parent, child, type) {
  await pool.query(
    `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId")
     VALUES ($1, $2, $3, $4)`,
    [parent, child, type, systemId],
  );
}

beforeAll(async () => {
  const booted = await bootContractApp();
  agent = booted.agent;
  pool = booted.pool;
  systemId = (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'contract-app-parts') RETURNING "id"`,
  )).rows[0].id;

  id.app = await resource('Identity Atlas (prod)', 'Application');
  id.role = await resource('Admin on Identity Atlas (prod)', 'AppRole');
  id.scope = await resource('User.Read', 'DelegatedPermission');
  id.owners = await resource('Identity Atlas (prod)', 'ServicePrincipalOwnership');
  id.gone = await resource('Retired role', 'AppRole', true);
  id.granted = await resource('Downstream', 'Group');
  id.group = await resource('APP-IA-Admins', 'Group');
  id.groupOwners = await resource('APP-IA-Admins', 'GroupOwnership');
  await link(id.app, id.role, 'HasAppRole');
  await link(id.app, id.scope, 'DelegatesScope');
  await link(id.app, id.owners, 'HasAppOwnership');
  await link(id.app, id.gone, 'HasAppRole');
  await link(id.app, id.granted, 'GrantsAccessTo');
  await link(id.group, id.groupOwners, 'HasOwnership');

  id.user = (await pool.query(
    `INSERT INTO "Principals" ("id", "systemId", "displayName", "principalType")
     VALUES (gen_random_uuid(), $1, 'Mira', 'User') RETURNING "id"`,
    [systemId],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "principalType", "systemId")
     VALUES ($1, $3, 'Indirect', 'User', $4), ($2, $3, 'Direct', 'User', $4)`,
    [id.role, id.owners, id.user, systemId],
  );
  await pool.query(`REFRESH MATERIALIZED VIEW "vw_ResourceUserPermissionAssignments"`);
});

afterAll(async () => {
  await pool.query(`DELETE FROM "ResourceRelationships" WHERE "systemId" = $1`, [systemId]);
  await pool.query(`DELETE FROM "Systems" WHERE "id" = $1`, [systemId]); // cascades Principals/Resources/RA
  await pool.query(`REFRESH MATERIALIZED VIEW "vw_ResourceUserPermissionAssignments"`);
  await pool.end();
  delete process.env.USE_SQL;
});

describe('an application row expands to its parts', () => {
  it('offers the application an expand, and not the group with an owners row', async () => {
    const res = await agent.get('/api/groups-with-nested');
    expect(res.status).toBe(200);
    expect(res.body.groupIds).toContain(id.app);
    expect(res.body.groupIds).not.toContain(id.group);
  });

  it('lists its live parts with their holders, filtered to Applications or not', async () => {
    const res = await agent.post(`/api/group/${id.app}/nested-groups`)
      .send({ filter: { resource: { include: [{ kind: 'attribute', field: 'resourceType', values: ['Application'] }] } } });
    expect(res.status).toBe(200);
    expect(res.body.groups.map((g) => g.resourceType).sort()).toEqual(['AppRole', 'DelegatedPermission', 'ServicePrincipalOwnership']);
    const ids = res.body.groups.map((g) => g.resourceId);
    expect(ids).not.toContain(id.gone);
    expect(ids).not.toContain(id.granted);
    const cells = res.body.memberships.map((m) => [m.resourceId, m.memberId, m.membershipType]);
    expect(cells).toEqual(expect.arrayContaining([
      [id.role, id.user, 'Indirect'],
      [id.owners, id.user, 'Direct'],
    ]));
    expect(cells).toHaveLength(2);
  });

  it('leaves a group\'s own expand alone: its owners row is not one of its nested rows', async () => {
    const res = await agent.get(`/api/group/${id.group}/nested-groups`);
    expect(res.status).toBe(200);
    expect(res.body.groups.map((g) => g.resourceId)).not.toContain(id.groupOwners);
  });
});
