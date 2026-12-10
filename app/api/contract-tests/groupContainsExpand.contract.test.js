// Contract test — the matrix group expand follows group nesting stored as a
// 'Contains' relationship, against real PostgreSQL 16 (routes/permissions/
// nestedGroups.js through the real routes).
//
// The LDAP crawler stores AD nesting only as Contains (Domain Admins inside
// Administrators); the expand used to follow group-as-principal assignments
// alone, so such a group had no expand. Seeded traps:
//   * a soft-deleted group that contains Domain Admins (must not show);
//   * a business role that contains Domain Admins (not a group: must not show);
//   * Entra-style nesting stated both ways (Contains AND a member row) on one
//     parent (must show once);
//   * a group inside nothing (must not be offered an expand).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';
import { closeSystemContract } from '../test-utils/systemScopedCleanup.js';

let agent, pool, systemId;
const id = {};

async function resource(key, name, type, deleted = false) {
  id[key] = (await pool.query(
    `INSERT INTO "Resources" ("systemId", "displayName", "resourceType", "deletedAt")
     VALUES ($1, $2, $3, $4) RETURNING "id"`,
    [systemId, name, type, deleted ? new Date() : null],
  )).rows[0].id;
}

const contains = (parent, child) => pool.query(
  `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId")
   VALUES ($1, $2, 'Contains', $3)`, [parent, child, systemId]);

const grant = (resourceId, principalId, principalType, assignmentType = 'Direct') => pool.query(
  `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "systemId", "principalType")
   VALUES ($1, $2, $3, $4, $5)`, [resourceId, principalId, assignmentType, systemId, principalType]);

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  systemId = (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'contract-group-contains') RETURNING "id"`,
  )).rows[0].id;

  await resource('da', 'GC Domain Admins', 'Group');
  await resource('admins', 'GC Administrators', 'Group');
  await resource('both', 'GC Stated Both Ways', 'Group');
  await resource('gone', 'GC Retired Group', 'Group', true);
  await resource('role', 'GC Business Role', 'BusinessRole');
  await resource('alone', 'GC Lonely Group', 'Group');

  await contains(id.admins, id.da);
  await contains(id.both, id.da);
  await grant(id.both, id.da, '#microsoft.graph.group');
  await contains(id.gone, id.da);
  await contains(id.role, id.da);

  id.victor = (await pool.query(
    `INSERT INTO "Principals" ("systemId", "displayName", "principalType") VALUES ($1, 'GC Victor', 'User') RETURNING "id"`,
    [systemId],
  )).rows[0].id;
  await grant(id.da, id.victor, 'User');
  await grant(id.admins, id.victor, 'User', 'Indirect');
  await grant(id.alone, id.victor, 'User');

  await pool.query(`REFRESH MATERIALIZED VIEW "vw_ResourceUserPermissionAssignments"`);
});

afterAll(() => closeSystemContract(pool, systemId));

describe('the matrix expand follows Contains nesting between groups', () => {
  it('offers an expand on a group that only sits inside another group', async () => {
    const res = await agent.get('/api/groups-with-nested');
    expect(res.status).toBe(200);
    expect(res.body.groupIds).toContain(id.da);
    expect(res.body.groupIds).not.toContain(id.alone);
  });

  it('opens the group to the live groups that contain it, each once, with their members', async () => {
    const res = await agent.get(`/api/group/${id.da}/nested-groups`);
    expect(res.status).toBe(200);
    expect(res.body.groups.map((g) => g.resourceId).sort()).toEqual([id.admins, id.both].sort());
    expect(res.body.memberships.map((m) => [m.resourceId, m.memberId])).toEqual([[id.admins, id.victor]]);
  });

  it('honours the matrix resource filter on the contained-in groups too', async () => {
    const res = await agent.post(`/api/group/${id.da}/nested-groups`)
      .send({ filter: { resource: { include: [{ kind: 'attribute', field: 'displayName', values: ['GC Administrators'] }] } } });
    expect(res.status).toBe(200);
    expect(res.body.groups.map((g) => g.resourceId)).toEqual([id.admins]);
    expect(res.body.memberships.map((m) => m.resourceId)).toEqual([id.admins]);
  });
});
