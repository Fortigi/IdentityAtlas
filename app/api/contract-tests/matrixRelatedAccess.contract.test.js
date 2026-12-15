// Contract test — "related access" on the matrix resource axis, against a real
// PostgreSQL schema and the real matviews.
//
// The resource filter ANDs its conditions, so "the Azure roles AND the groups
// that grant them" could not be expressed: filtering on the role type dropped
// the groups, filtering on groups listed every group. includeGrantingGroups /
// includeGrantedResources widen the axis along group grants with a recursive
// walk (matrix/relatedAccess.js) whose SQL the unit tests only see as a string.
// This file is what proves the walk runs on postgres, follows nesting, stops on
// a nesting cycle, and keeps unrelated groups out.
//
// The seed (one system, so cleanup is one call):
//
//   Role  (ContractRA role)  ← held by group Grp      (an Azure role given to a group)
//   Grp                      ← group Nest is a member  (nesting)
//   Nest                     ← Grp is a member too     (a cycle the walk must survive)
//   Nest  holds App          (what Nest grants)
//   Other                     unrelated group
//
//   Folder ← held by group Adm; Adm Contains Dom         (AD nesting, stored only as
//   BR (a business role) Contains Dom                   a Contains link: lib/groupNesting.js)
//
// and one user holding each, so every resource has a row to render.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';
import { closeSystemContract } from '../test-utils/systemScopedCleanup.js';

const ROLE_TYPE = 'ContractRelatedAccessRole';
const FOLDER_TYPE = 'ContractRelatedAccessFolder';

let agent;
let pool;
let systemId;
const ids = {};

const EMPTY_SCOPE = { subject: { include: [], exclude: [] }, resource: { include: [], exclude: [] } };
const attr = (field, value) => ({ kind: 'attribute', field, values: [value] });
const scope = (include, exclude = []) => ({ ...EMPTY_SCOPE, resource: { include, exclude } });
const ROLE_SCOPE = [attr('resourceType', ROLE_TYPE)];

const rowIds = async (filter) => {
  const res = await agent.post('/api/matrix/data').send({ filter });
  expect(res.status).toBe(200);
  return new Set(res.body.data.map(r => r.resourceId));
};

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());

  const sys = await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'contract-related-access') RETURNING "id"`,
  );
  systemId = sys.rows[0].id;

  const newResource = async (key, name, resourceType) => {
    const r = await pool.query(
      `INSERT INTO "Resources" ("systemId", "displayName", "resourceType")
       VALUES ($1, $2, $3) RETURNING "id"`, [systemId, name, resourceType]);
    ids[key] = r.rows[0].id;
  };
  await newResource('role', 'RA Contributor @ Sub', ROLE_TYPE);
  await newResource('grp', 'RA Cloud Admins', 'Group');
  await newResource('nest', 'RA Cloud Admins Nested', 'Group');
  await newResource('app', 'RA App Role', 'AppRole');
  await newResource('other', 'RA Unrelated', 'Group');
  await newResource('folder', 'RA Share Folder', FOLDER_TYPE);
  await newResource('adm', 'RA Administrators', 'Group');
  await newResource('dom', 'RA Domain Admins', 'Group');
  await newResource('br', 'RA Business Role', 'BusinessRole');

  const grant = (resourceId, principalId, principalType) => pool.query(
    `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "systemId", "principalType")
     VALUES ($1, $2, 'Direct', $3, $4)`, [resourceId, principalId, systemId, principalType]);

  // Group-as-principal edges, spelled the way each source spells them.
  await grant(ids.role, ids.grp, 'Group');                     // Azure RM
  await grant(ids.grp, ids.nest, '#microsoft.graph.group');    // Entra nesting
  await grant(ids.nest, ids.grp, '#microsoft.graph.group');    // …and back: a cycle
  await grant(ids.app, ids.nest, '#microsoft.graph.group');
  await grant(ids.folder, ids.adm, 'Group');                   // an NTFS grant to a group

  const contains = (parent, child) => pool.query(
    `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId")
     VALUES ($1, $2, 'Contains', $3)`, [parent, child, systemId]);
  await contains(ids.adm, ids.dom);                            // AD: Domain Admins inside Administrators
  await contains(ids.br, ids.dom);                             // not a group: never a nesting hop

  // One user on each resource, so each one renders a row.
  for (const key of ['role', 'grp', 'nest', 'app', 'other', 'folder', 'adm', 'dom', 'br']) {
    const p = await pool.query(
      `INSERT INTO "Principals" ("systemId", "displayName", "principalType") VALUES ($1, $2, 'User') RETURNING "id"`,
      [systemId, `RA user ${key}`]);
    await grant(ids[key], p.rows[0].id, 'User');
  }

  await pool.query(`REFRESH MATERIALIZED VIEW "vw_ResourceUserPermissionAssignments"`);
  await pool.query(`REFRESH MATERIALIZED VIEW "vw_UserPermissionAssignmentViaBusinessRole"`);
});

afterAll(() => closeSystemContract(pool, systemId));

describe('POST /matrix/data — related access', () => {
  it('without the option, a role filter shows the role alone (the reported problem)', async () => {
    const rows = await rowIds(scope(ROLE_SCOPE));
    expect([...rows]).toEqual([ids.role]);
  });

  it('adds the groups that grant the role, through nesting and a nesting cycle', async () => {
    const rows = await rowIds({ ...scope(ROLE_SCOPE), includeGrantingGroups: true });
    expect(rows).toEqual(new Set([ids.role, ids.grp, ids.nest]));
  });

  it('does not run "down" from the groups "up" found', async () => {
    // Nest also holds App. Listing App would turn "who gets this role" into
    // "everything those groups grant" — only the analyst's own scope is walked.
    const rows = await rowIds({ ...scope(ROLE_SCOPE), includeGrantingGroups: true });
    expect(rows.has(ids.app)).toBe(false);
    expect(rows.has(ids.other)).toBe(false);
  });

  it('adds what a group grants, through the groups it is a member of', async () => {
    const rows = await rowIds({ ...scope([attr('displayName', 'RA Cloud Admins Nested')]), includeGrantedResources: true });
    // Nest itself, App (held by Nest), Grp (Nest is a member), Role (held by Grp).
    expect(rows).toEqual(new Set([ids.nest, ids.app, ids.grp, ids.role]));
  });

  it('adds the groups that grant a folder through AD nesting stored as Contains', async () => {
    const rows = await rowIds({ ...scope([attr('resourceType', FOLDER_TYPE)]), includeGrantingGroups: true });
    expect(rows).toEqual(new Set([ids.folder, ids.adm, ids.dom]));
  });

  it('adds what a group grants through the groups that contain it, and only groups', async () => {
    const rows = await rowIds({ ...scope([attr('displayName', 'RA Domain Admins')]), includeGrantedResources: true });
    // Dom itself, Adm (contains Dom), Folder (held by Adm). Not BR: a business
    // role containing a group is not a group the group is nested in.
    expect(rows).toEqual(new Set([ids.dom, ids.adm, ids.folder]));
  });

  it('keeps an excluded group out of the widened set', async () => {
    const rows = await rowIds({
      ...scope(ROLE_SCOPE, [attr('displayName', 'RA Cloud Admins Nested')]),
      includeGrantingGroups: true,
    });
    expect(rows).toEqual(new Set([ids.role, ids.grp]));
  });

  it('counts the widened scope in the preview, the same as it renders', async () => {
    const plain = await agent.post('/api/matrix/preview').send({ filter: scope(ROLE_SCOPE) });
    const wide = await agent.post('/api/matrix/preview').send({ filter: { ...scope(ROLE_SCOPE), includeGrantingGroups: true } });
    expect(plain.status).toBe(200);
    expect(plain.body.resourceCount).toBe(1);
    expect(wide.body.resourceCount).toBe(3);
  });

  it('lets a granting group expand into the role under the same filter', async () => {
    // The nested-group expand honours the matrix's resource scope; before the
    // option, a group row could not be on screen with the role it grants.
    const res = await agent.post(`/api/group/${ids.grp}/nested-groups`)
      .send({ filter: { ...scope(ROLE_SCOPE), includeGrantingGroups: true } });
    expect(res.status).toBe(200);
    expect(res.body.groups.map(g => g.resourceId)).toContain(ids.role);
  });
});
