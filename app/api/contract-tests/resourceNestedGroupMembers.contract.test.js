// Contract test — GET /resources/:id/assignments tells a nested group from an
// account, against the real PostgreSQL 16 schema.
//
// A group that is a member of a group is a ResourceAssignments row whose
// principalId is the member group's Resources id; there is usually no
// Principals row for it. The endpoint used to join Principals only, so such a
// member came back without a name and the relationship graph drew it as a user
// labelled with its id.
//
// Seeds one group ("Outer") holding:
//   • an account                                             → principal
//   • a group with no Principals row (Entra: 'Group')        → resource
//   • a group that also has a Principals row, spelled the
//     Graph way ('#microsoft.graph.group')                   → resource
//   • a service principal sharing its id with its enterprise
//     app resource                                           → principal
//   • a nested group deleted in the source                   → resource, history

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';
import { closeSystemContract } from '../test-utils/systemScopedCleanup.js';

let agent, pool, systemId;
let outerId, userId, plainGroupId, shadowedGroupId, appId, deletedGroupId;

const GROUP_DELETED_AT = '2026-10-02T07:30:00Z';

async function insertResource(name, resourceType, deletedAt = null) {
  return (await pool.query(
    `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType", "deletedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, $4) RETURNING "id"`,
    [systemId, name, resourceType, deletedAt],
  )).rows[0].id;
}

async function insertPrincipal(name, principalType, id = null) {
  return (await pool.query(
    `INSERT INTO "Principals" ("id", "systemId", "displayName", "principalType")
     VALUES (COALESCE($4::uuid, gen_random_uuid()), $1, $2, $3) RETURNING "id"`,
    [systemId, name, principalType, id],
  )).rows[0].id;
}

async function assign(principalId, principalType) {
  await pool.query(
    `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "principalType", "systemId")
     VALUES ($1, $2, 'Direct', $3, $4)`,
    [outerId, principalId, principalType, systemId],
  );
}

beforeAll(async () => {
  const booted = await bootContractApp();
  agent = booted.agent;
  pool = booted.pool;

  systemId = (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName")
     VALUES ('test', 'contract-resource-nested-group-members') RETURNING "id"`,
  )).rows[0].id;

  outerId = await insertResource('Outer', 'Group');

  userId = await insertPrincipal('Mia Member', 'User');
  await assign(userId, 'User');

  plainGroupId = await insertResource('Inner Plain', 'Group');
  await assign(plainGroupId, 'Group');

  shadowedGroupId = await insertResource('Inner Shadowed', 'Group');
  await insertPrincipal('Shadow Of Inner', '#microsoft.graph.group', shadowedGroupId);
  await assign(shadowedGroupId, '#microsoft.graph.group');

  appId = await insertResource('Payroll App', 'Application');
  await insertPrincipal('Payroll SP', 'ServicePrincipal', appId);
  await assign(appId, 'ServicePrincipal');

  deletedGroupId = await insertResource('Inner Retired', 'Group', GROUP_DELETED_AT);
  await assign(deletedGroupId, 'Group');
});

afterAll(() => closeSystemContract(pool, systemId));

describe('GET /resources/:id/assignments — a holder is an account or a nested group', () => {
  let byId, order;
  beforeAll(async () => {
    const res = await agent.get(`/api/resources/${outerId}/assignments`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(5);
    order = res.body.map((r) => r.principalId);
    byId = Object.fromEntries(res.body.map((r) => [r.principalId, r]));
  });

  it('an account is a principal, named from Principals', () => {
    expect(byId[userId]).toMatchObject({
      principalKind: 'principal', principalResourceType: null,
      principalDisplayName: 'Mia Member', principalType: 'User', deleted: false,
    });
  });

  it('a group with no account row is a resource, named and typed from Resources', () => {
    expect(byId[plainGroupId]).toMatchObject({
      principalKind: 'resource', principalResourceType: 'Group',
      principalDisplayName: 'Inner Plain', principalType: 'Group', deleted: false, deletedAt: null,
    });
  });

  it('a group that also has an account row is still a resource, under the group\'s own name', () => {
    expect(byId[shadowedGroupId]).toMatchObject({
      principalKind: 'resource', principalResourceType: 'Group', principalDisplayName: 'Inner Shadowed',
    });
  });

  it('a service principal that shares its id with its enterprise app stays an account', () => {
    expect(byId[appId]).toMatchObject({
      principalKind: 'principal', principalResourceType: null,
      principalDisplayName: 'Payroll SP', principalType: 'ServicePrincipal',
    });
  });

  it('a nested group deleted in the source is history, listed last with its deletion time', () => {
    expect(byId[deletedGroupId]).toMatchObject({ principalKind: 'resource', principalDisplayName: 'Inner Retired', deleted: true });
    expect(new Date(byId[deletedGroupId].deletedAt).toISOString()).toBe(new Date(GROUP_DELETED_AT).toISOString());
    expect(order.at(-1)).toBe(deletedGroupId);
  });

  it('current holders come in name order, whichever table the name is from', () => {
    expect(order.slice(0, 4)).toEqual([plainGroupId, shadowedGroupId, userId, appId]);
  });
});
