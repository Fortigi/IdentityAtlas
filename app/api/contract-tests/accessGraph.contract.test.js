// Contract test — GET /api/access-graph against the real PostgreSQL 16 schema.
//
// The loaders in src/accessGraph/queries.js read assignments, ownership records,
// resource relationships and linked accounts; the unit tests run the walk on
// in-memory rows, so only this file proves the SQL. Seeds one Entra-shaped group:
//
//   Mia ──Direct──▶ Outer ◀──Direct── Inner (nested group, also stored as Contains)
//   Ada ──Direct──▶ Inner              Owner Olaf ──owns (GroupOwnership)──▶ Outer
//   Bea ──Direct, governed──▶ Role ──Contains──▶ Outer
//   Cy  ──Eligible──▶ Outer            Dee (deleted) ──Direct──▶ Outer
//   Outer ──Direct──▶ Parent           Outer ──Direct──▶ Role.Read ──part of──▶ App
//   person Mia Person ──account──▶ Mia
//   Mia is the synced copy of AD account Mia (AD) ──Direct──▶ AD Group
//   Ada is the synced copy of Dee (deleted), so Ada has no live twin

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';
import { closeSystemContract } from '../test-utils/systemScopedCleanup.js';

let agent, pool, systemId;
const id = {};

async function resource(key, name, resourceType, governance = false) {
  id[key] = (await pool.query(
    `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType", "governanceResource")
     VALUES (gen_random_uuid(), $1, $2, $3, $4) RETURNING "id"`,
    [systemId, name, resourceType, governance],
  )).rows[0].id;
}

async function principal(key, name, deletedAt = null) {
  id[key] = (await pool.query(
    `INSERT INTO "Principals" ("id", "systemId", "displayName", "principalType", "deletedAt")
     VALUES (gen_random_uuid(), $1, $2, 'User', $3) RETURNING "id"`,
    [systemId, name, deletedAt],
  )).rows[0].id;
}

async function assign(holder, res, { type = 'Direct', principalType = 'User', governed = false } = {}) {
  await pool.query(
    `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "principalType", "governed", "systemId")
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id[res], id[holder], type, principalType, governed, systemId],
  );
}

async function relate(parent, child, relationshipType) {
  await pool.query(
    `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId")
     VALUES ($1, $2, $3, $4)`,
    [id[parent], id[child], relationshipType, systemId],
  );
}

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  process.env.FEATURE_ACCESS_GRAPH = 'true';
  systemId = (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'contract-access-graph') RETURNING "id"`,
  )).rows[0].id;

  await resource('outer', 'Outer', 'Group');
  await resource('inner', 'Inner', 'Group');
  await resource('parent', 'Parent', 'Group');
  await resource('role', 'Role', 'BusinessRole', true);
  await resource('own', 'Outer', 'GroupOwnership');
  await resource('appRole', 'Role.Read', 'AppRole');
  await resource('app', 'App', 'Application');
  for (const [k, n] of [['mia', 'Mia'], ['ada', 'Ada'], ['bea', 'Bea'], ['cy', 'Cy'], ['olaf', 'Olaf']]) await principal(k, n);
  await principal('dee', 'Dee', '2026-10-01T00:00:00Z');

  await assign('mia', 'outer');
  await assign('inner', 'outer', { principalType: 'Group' });
  await relate('outer', 'inner', 'Contains');
  await assign('ada', 'inner');
  await assign('bea', 'role', { governed: true });
  await relate('role', 'outer', 'Contains');
  await assign('cy', 'outer', { type: 'Eligible' });
  await assign('dee', 'outer');
  await relate('outer', 'own', 'HasOwnership');
  await assign('olaf', 'own');
  await assign('outer', 'parent', { principalType: 'Group' });
  await assign('outer', 'appRole', { principalType: 'Group' });
  await relate('app', 'appRole', 'HasAppRole');

  await resource('adGroup', 'AD Group', 'Group');
  await principal('adMia', 'Mia (AD)');
  await assign('adMia', 'adGroup');
  for (const [copy, source] of [['mia', 'adMia'], ['ada', 'dee']]) {
    await pool.query(
      `INSERT INTO "PrincipalRelationships" ("principalId", "relatedPrincipalId", "relationshipType", "systemId")
       VALUES ($1, $2, 'SyncedFrom', $3)`, [id[copy], id[source], systemId]);
  }

  id.person = (await pool.query(
    `INSERT INTO "Identities" ("id", "displayName") VALUES (gen_random_uuid(), 'Mia Person') RETURNING "id"`,
  )).rows[0].id;
  await pool.query(`INSERT INTO "IdentityMembers" ("identityId", "principalId") VALUES ($1, $2)`, [id.person, id.mia]);
  await pool.query(`REFRESH MATERIALIZED VIEW "vw_UserPermissionAssignmentViaBusinessRole"`);
});

afterAll(async () => {
  delete process.env.FEATURE_ACCESS_GRAPH;
  await pool.query(`DELETE FROM "IdentityMembers" WHERE "identityId" = $1`, [id.person]);
  await pool.query(`DELETE FROM "Identities" WHERE id = $1`, [id.person]);
  await pool.query(`DELETE FROM "PrincipalRelationships" WHERE "systemId" = $1`, [systemId]);
  await closeSystemContract(pool, systemId);
});

const k = (kind, key) => `${kind}:${id[key]}`;
const relOf = (g, from, to) => g.edges.find(e => e.from === from && e.to === to)?.rel;

describe('GET /api/access-graph/resource/:id — two rings', () => {
  let g;
  beforeAll(async () => {
    const res = await agent.get(`/api/access-graph/resource/${id.outer}?depth=2&persons=true`);
    expect(res.status).toBe(200);
    g = res.body;
  });

  it('who has it: each holder with the relation it holds by', () => {
    expect(relOf(g, k('principal', 'mia'), k('resource', 'outer'))).toBe('direct');
    expect(relOf(g, k('principal', 'cy'), k('resource', 'outer'))).toBe('eligible');
    expect(relOf(g, k('resource', 'role'), k('resource', 'outer'))).toBe('contains');
    expect(relOf(g, k('principal', 'bea'), k('resource', 'role'))).toBe('governed');
  });

  it('a nested group is a resource node, drawn once though it is stored twice', () => {
    expect(relOf(g, k('resource', 'inner'), k('resource', 'outer'))).toBe('direct');
    expect(g.edges.filter(e => e.from === k('resource', 'inner') && e.to === k('resource', 'outer'))).toHaveLength(1);
    expect(relOf(g, k('principal', 'ada'), k('resource', 'inner'))).toBe('direct');
    expect(g.nodes.find(n => n.key === k('resource', 'inner'))).toMatchObject({ label: 'Inner', type: 'Group', system: 'contract-access-graph' });
  });

  it('the owner points straight at the group; the ownership record is not a node', () => {
    expect(relOf(g, k('principal', 'olaf'), k('resource', 'outer'))).toBe('owner');
    expect(g.nodes.some(n => n.key === k('resource', 'own'))).toBe(false);
  });

  it('what it gives: the parent group, and the app role with the app it belongs to', () => {
    expect(relOf(g, k('resource', 'outer'), k('resource', 'parent'))).toBe('direct');
    expect(relOf(g, k('resource', 'outer'), k('resource', 'appRole'))).toBe('direct');
    expect(relOf(g, k('resource', 'appRole'), k('resource', 'app'))).toBe('partOf');
  });

  it('with persons on, the account leads to its person', () => {
    expect(relOf(g, k('identity', 'person'), k('principal', 'mia'))).toBe('account');
  });

  it('history is not drawn: the deleted account is left out', () => {
    expect(g.nodes.some(n => n.key === k('principal', 'dee'))).toBe(false);
  });

  it('the summary counts current holders by type', () => {
    expect(g.summary).toEqual({ Direct: 2, Indirect: 0, Eligible: 1 });
  });
});

describe('GET /api/access-graph — other focuses', () => {
  it('an account: what it holds, one ring', async () => {
    const res = await agent.get(`/api/access-graph/principal/${id.ada}?depth=1&direction=down`);
    expect(res.status).toBe(200);
    expect(res.body.nodes.map(n => n.key).sort()).toEqual([k('principal', 'ada'), k('resource', 'inner')].sort());
  });

  it('a person: their accounts, then what those hold', async () => {
    const res = await agent.get(`/api/access-graph/identity/${id.person}?depth=2&direction=down`);
    expect(relOf(res.body, k('principal', 'mia'), k('resource', 'outer'))).toBe('direct');
  });

  it('the owner seen from their side owns the group', async () => {
    const res = await agent.get(`/api/access-graph/principal/${id.olaf}?depth=1&direction=down`);
    expect(relOf(res.body, k('principal', 'olaf'), k('resource', 'outer'))).toBe('owner');
  });

  it('an ownership record: centred on the group it is about, with its owner and members', async () => {
    const res = await agent.get(`/api/access-graph/resource/${id.own}?depth=1`);
    expect(res.status).toBe(200);
    expect(res.body.focus).toBe(k('resource', 'outer'));
    expect(res.body.ownershipRecord).toBe(k('resource', 'own'));
    expect(relOf(res.body, k('principal', 'olaf'), k('resource', 'outer'))).toBe('owner');
    expect(relOf(res.body, k('principal', 'mia'), k('resource', 'outer'))).toBe('direct');
    expect(res.body.summary).toEqual({ Direct: 2, Indirect: 0, Eligible: 1 });
  });

  it('an owner who is also a member shows both lines', async () => {
    await assign('olaf', 'outer');
    try {
      const res = await agent.get(`/api/access-graph/resource/${id.outer}?depth=1&direction=up`);
      const rels = res.body.edges.filter(e => e.from === k('principal', 'olaf') && e.to === k('resource', 'outer')).map(e => e.rel);
      expect(rels.sort()).toEqual(['direct', 'owner']);
    } finally {
      await pool.query(`DELETE FROM "ResourceAssignments" WHERE "resourceId" = $1 AND "principalId" = $2`, [id.outer, id.olaf]);
    }
  });

  it('a stacked card lists every member by name: the direct accounts of the group', async () => {
    const res = await agent.get(`/api/access-graph/resource/${id.outer}/cluster?side=up&rel=direct`);
    expect(res.status).toBe(200);
    expect(res.body.members.map(m => m.label)).toEqual(['Mia']);
    expect(res.body.truncated).toBe(false);
    const owners = await agent.get(`/api/access-graph/resource/${id.outer}/cluster?side=up&rel=owner`);
    expect(owners.body.members.map(m => m.label)).toEqual(['Olaf']);
  });

  it('a membership the business role delivers is drawn once, on the role\'s path', async () => {
    // Entra stores the group membership an access package hands out as a plain Direct row.
    await assign('bea', 'outer');
    await pool.query(`REFRESH MATERIALIZED VIEW "vw_UserPermissionAssignmentViaBusinessRole"`);
    try {
      const two = (await agent.get(`/api/access-graph/resource/${id.outer}?depth=2&direction=up`)).body;
      expect(relOf(two, k('principal', 'bea'), k('resource', 'outer'))).toBeUndefined();
      expect(relOf(two, k('principal', 'bea'), k('resource', 'role'))).toBe('governed');
      const one = (await agent.get(`/api/access-graph/resource/${id.outer}?depth=1&direction=up`)).body;
      expect(relOf(one, k('principal', 'bea'), k('resource', 'outer'))).toBe('governed');
    } finally {
      await pool.query(`DELETE FROM "ResourceAssignments" WHERE "resourceId" = $1 AND "principalId" = $2`, [id.outer, id.bea]);
      await pool.query(`REFRESH MATERIALIZED VIEW "vw_UserPermissionAssignmentViaBusinessRole"`);
    }
  });

  it('an account shows its contexts and its manager, on the right', async () => {
    const ctx = (await pool.query(
      `INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "displayName")
       VALUES (gen_random_uuid(), 'synced', 'Principal', 'Department', 'contract-ag-finance') RETURNING id`,
    )).rows[0].id;
    await pool.query(`INSERT INTO "ContextMembers" ("contextId","memberId","memberType","addedBy") VALUES ($1,$2,'Principal','sync')`, [ctx, id.mia]);
    await pool.query(`UPDATE "Principals" SET "managerId" = $1 WHERE id = $2`, [id.olaf, id.mia]);
    try {
      const g = (await agent.get(`/api/access-graph/principal/${id.mia}?depth=1&direction=down`)).body;
      expect(relOf(g, k('principal', 'mia'), `context:${ctx}`)).toBe('inContext');
      expect(g.nodes.find(n => n.key === `context:${ctx}`)).toMatchObject({ label: 'contract-ag-finance', type: 'Department' });
      expect(relOf(g, k('principal', 'mia'), k('principal', 'olaf'))).toBe('manager');
    } finally {
      await pool.query(`UPDATE "Principals" SET "managerId" = NULL WHERE id = $1`, [id.mia]);
      await pool.query(`DELETE FROM "ContextMembers" WHERE "contextId" = $1`, [ctx]);
      await pool.query(`DELETE FROM "Contexts" WHERE id = $1`, [ctx]);
    }
  });

  it('a context at the centre: its members, sub-context and Accountable on the left, its parent on the right', async () => {
    const mk = async (name, parent) => (await pool.query(
      `INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "displayName", "parentContextId")
       VALUES (gen_random_uuid(), 'manual', 'Principal', 'Department', $1, $2) RETURNING id`, [name, parent],
    )).rows[0].id;
    const top = await mk('contract-ag-top', null);
    const unit = await mk('contract-ag-unit', top);
    const sub = await mk('contract-ag-sub', unit);
    await pool.query(`INSERT INTO "ContextMembers" ("contextId","memberId","memberType","addedBy") VALUES ($1,$2,'Principal','analyst')`, [unit, id.mia]);
    await pool.query(`INSERT INTO "ContextRoles" ("contextId","principalId",role,"addedBy") VALUES ($1,$2,'Accountable','analyst')`, [unit, id.olaf]);
    try {
      const res = await agent.get(`/api/access-graph/context/${unit}?depth=1`);
      expect(res.status).toBe(200);
      const g = res.body;
      expect(g.focus).toBe(`context:${unit}`);
      expect(relOf(g, k('principal', 'mia'), `context:${unit}`)).toBe('inContext');
      expect(relOf(g, k('principal', 'olaf'), `context:${unit}`)).toBe('accountable');
      expect(relOf(g, `context:${sub}`, `context:${unit}`)).toBe('inContext');
      expect(relOf(g, `context:${unit}`, `context:${top}`)).toBe('inContext');
      expect(g.nodes.find(n => n.key === `context:${sub}`)).toMatchObject({ label: 'contract-ag-sub' });
      const list = (await agent.get(`/api/access-graph/context/${unit}/cluster?side=up&rel=inContext&kind=principal`)).body;
      expect(list.members.map(m => m.key)).toEqual([k('principal', 'mia')]);
    } finally {
      await pool.query(`DELETE FROM "Contexts" WHERE id = ANY($1::uuid[])`, [[sub, unit, top]]);
    }
  });

  it('one unit held as two kinds of member: a same-unit line to its twin, from either side', async () => {
    const mk = async (name, targetType) => (await pool.query(
      `INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "displayName")
       VALUES (gen_random_uuid(), 'manual', $2, 'Project', $1) RETURNING id`, [name, targetType],
    )).rows[0].id;
    const people = await mk('contract-ag-project', 'Identity');
    const things = await mk('contract-ag-project-res', 'Resource');
    await pool.query(`INSERT INTO "ContextRelationships" ("contextId", "relatedContextId", "relationshipType", "addedBy") VALUES ($1, $2, 'SameUnitAs', 'analyst')`, [things, people]);
    try {
      for (const centre of [people, things]) {
        const g = (await agent.get(`/api/access-graph/context/${centre}?depth=1`)).body;
        const lines = g.edges.filter(e => e.rel === 'same');
        expect(lines).toHaveLength(1);
        expect(lines[0].source).toBe(`context:${people}`);
        // Each half says what its members are: people or resources.
        expect(g.nodes.find(n => n.key === `context:${people}`).holds).toBe('Identity');
        expect(g.nodes.find(n => n.key === `context:${things}`).holds).toBe('Resource');
        expect(g.nodes.find(n => n.key === `context:${centre === people ? things : people}`)).toBeTruthy();
      }
    } finally {
      await pool.query(`DELETE FROM "Contexts" WHERE id = ANY($1::uuid[])`, [[people, things]]);
    }
  });

  it('an account holdings: direct, through a nested group, and an ownership as the group it is about', async () => {
    await assign('mia', 'parent', { type: 'Indirect' });
    await assign('mia', 'appRole', { type: 'Indirect' });
    try {
      const mia = (await agent.get(`/api/access-graph/principal/${id.mia}/holdings`)).body;
      const byName = Object.fromEntries(mia.holdings.map(h => [h.label, h]));
      expect(byName.Outer).toMatchObject({ id: id.outer, type: 'Group', how: 'direct', through: [] });
      expect(byName.Parent).toMatchObject({ how: 'nested', through: ['Outer'] });
      expect(byName['Role.Read']).toMatchObject({ type: 'AppRole', how: 'nested', through: ['Outer'] });
      expect(mia.truncated).toBe(false);
      const olaf = (await agent.get(`/api/access-graph/principal/${id.olaf}/holdings`)).body;
      expect(olaf.holdings).toEqual([{ id: id.outer, label: 'Outer', type: 'Group', system: 'contract-access-graph', how: 'owner', through: [] }]);
      const cy = (await agent.get(`/api/access-graph/principal/${id.cy}/holdings`)).body;
      expect(cy.holdings.map(h => h.how)).toEqual(['eligible']);
    } finally {
      await pool.query(`DELETE FROM "ResourceAssignments" WHERE "principalId" = $1 AND "assignmentType" = 'Indirect'`, [id.mia]);
    }
  });

  it('an account holdings: a role reached by GrantsAccessTo names the chain from what she holds; Contains is not followed', async () => {
    // ServiceNow-shaped: group Ops grants role itil, itil contains role cmdb_read.
    await resource('ops', 'Ops', 'Group');
    await resource('itil', 'itil', 'ServiceNowRole');
    await resource('cmdb', 'cmdb_read', 'ServiceNowRole');
    await relate('ops', 'itil', 'GrantsAccessTo');
    await relate('itil', 'cmdb', 'GrantsAccessTo');
    await assign('mia', 'ops');
    await assign('mia', 'itil', { type: 'Indirect' });
    await assign('mia', 'cmdb', { type: 'Indirect' });
    // Outer Contains Inner (a nested group): holding Outer gives nothing of Inner.
    await assign('mia', 'inner', { type: 'Indirect' });
    try {
      const mia = (await agent.get(`/api/access-graph/principal/${id.mia}/holdings`)).body;
      const through = Object.fromEntries(mia.holdings.map(h => [h.label, h.through]));
      expect(through.itil).toEqual(['Ops']);
      expect(through.cmdb_read).toEqual(['Ops → itil']);
      expect(through.Inner).toEqual([]);
    } finally {
      await pool.query(`DELETE FROM "ResourceAssignments" WHERE "principalId" = $1 AND "resourceId" = ANY($2::uuid[])`,
        [id.mia, [id.ops, id.itil, id.cmdb, id.inner]]);
      await pool.query(`DELETE FROM "ResourceRelationships" WHERE "relationshipType" = 'GrantsAccessTo' AND "systemId" = $1`, [systemId]);
    }
  });

  it('a group provisioned from another group: the holding names its source, and the graph pairs the two', async () => {
    await resource('snGroup', 'Requester', 'Group');
    await resource('entraGroup', 'Requester', 'Group');
    await relate('entraGroup', 'snGroup', 'SyncedFrom');
    await assign('mia', 'snGroup');
    try {
      const mia = (await agent.get(`/api/access-graph/principal/${id.mia}/holdings`)).body;
      const copy = mia.holdings.find(h => h.id === id.snGroup);
      expect(copy.syncedFrom).toEqual({ id: id.entraGroup, label: 'Requester', system: 'contract-access-graph' });
      expect('syncedFrom' in mia.holdings.find(h => h.label === 'Outer')).toBe(false);
      const g = (await agent.get(`/api/access-graph/principal/${id.mia}?depth=2&direction=down`)).body;
      expect(g.edges.find(e => e.rel === 'synced' && e.from === k('resource', 'snGroup'))).toMatchObject({ to: k('resource', 'entraGroup'), source: k('resource', 'entraGroup') });
    } finally {
      await pool.query(`DELETE FROM "ResourceAssignments" WHERE "principalId" = $1 AND "resourceId" = $2`, [id.mia, id.snGroup]);
      await pool.query(`DELETE FROM "ResourceRelationships" WHERE "relationshipType" = 'SyncedFrom' AND "systemId" = $1`, [systemId]);
    }
  });

  it('an account holdings: a membership a business role delivers, through that role', async () => {
    await assign('bea', 'outer');
    await pool.query(`REFRESH MATERIALIZED VIEW "vw_UserPermissionAssignmentViaBusinessRole"`);
    try {
      const bea = (await agent.get(`/api/access-graph/principal/${id.bea}/holdings`)).body;
      expect(Object.fromEntries(bea.holdings.map(h => [h.label, [h.how, h.through]]))).toEqual({ Outer: ['role', ['Role']], Role: ['direct', []] });
    } finally {
      await pool.query(`DELETE FROM "ResourceAssignments" WHERE "principalId" = $1 AND "resourceId" = $2`, [id.bea, id.outer]);
      await pool.query(`REFRESH MATERIALIZED VIEW "vw_UserPermissionAssignmentViaBusinessRole"`);
    }
  });

  it('a synced account crosses to its other half and on to what that half holds', async () => {
    const res = await agent.get(`/api/access-graph/principal/${id.mia}?depth=2&direction=down`);
    expect(relOf(res.body, k('principal', 'mia'), k('principal', 'adMia'))).toBe('synced');
    expect(relOf(res.body, k('principal', 'adMia'), k('resource', 'adGroup'))).toBe('direct');
    expect(relOf(res.body, k('principal', 'mia'), k('resource', 'outer'))).toBe('direct');
  });

  it('from the source half, the line runs to the copy', async () => {
    const res = await agent.get(`/api/access-graph/principal/${id.adMia}?depth=1&direction=down`);
    expect(relOf(res.body, k('principal', 'adMia'), k('principal', 'mia'))).toBe('synced');
    expect(res.body.edges.filter(e => e.rel === 'synced')).toHaveLength(1);
  });

  it('a deleted other half is history: no synced line', async () => {
    const res = await agent.get(`/api/access-graph/principal/${id.ada}?depth=2&direction=down`);
    expect(res.body.edges.some(e => e.rel === 'synced')).toBe(false);
  });

  it('404 for an id that is nothing', async () => {
    expect((await agent.get('/api/access-graph/resource/00000000-0000-0000-0000-0000000000ab')).status).toBe(404);
  });
});
