// Contract test — GET /api/contexts/:id/resource-links over the real app and
// PostgreSQL: which resources a unit's members hold far more often than everyone
// else in the same tree (contexts/resourceLinks.js), and the reverse question,
// GET /api/resources/:id/context-links: which contexts explain a resource
// (contexts/contextLinks.js). Both read the same fixture.
//
//   Links company (root)            1 person directly: Rae
//   ├─ Links support                3 persons: Ann, Ben, Cas
//   │  └─ Links support night       1 person: Dee            → 4 members
//   └─ Links sales                  5 persons                → 6 others with Rae
//   Links elsewhere (another tree)  1 person: Zed, who holds what support holds
//
// Invented people only. Everything hangs off its own system and is deleted in afterAll.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { bootContractApp } from '../test-utils/contractApp.js';

let agent;
let pool;
let systemId;
const u = () => randomUUID();
const q = (sql, params) => pool.query(sql, params);
const ctx = { root: u(), support: u(), night: u(), sales: u(), elsewhere: u(), accounts: u(), resources: u() };
const names = ['ann', 'ben', 'cas', 'dee', 'rae', 's1', 's2', 's3', 's4', 's5', 'zed'];
const person = Object.fromEntries(names.map(n => [n, u()]));
const account = Object.fromEntries(names.map(n => [n, u()]));
const annAdmin = u();
const res = { support: u(), everyone: u(), two: u(), eligible: u(), removed: u(), owners: u(), onPerson: u(), gone: u(), mostly: u() };
const support = ['ann', 'ben', 'cas', 'dee'];
const others = ['rae', 's1', 's2', 's3', 's4', 's5'];

const unit = (id, name, parent = null, targetType = 'Identity') => q(
  `INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "contextCategory", "displayName", "scopeSystemId", "externalId", "parentContextId")
   VALUES ($1, 'synced', $2, 'Department', 'OrganizationalUnit', $3, $4, $5, $6)`, [id, targetType, name, systemId, `links-${id}`, parent]);
const listed = (contextId, memberId, memberType = 'Identity') => q(
  `INSERT INTO "ContextMembers" ("contextId", "memberId", "memberType", "addedBy") VALUES ($1, $2, $3, 'sync')`, [contextId, memberId, memberType]);
const principal = (id, name) => q(
  `INSERT INTO "Principals" (id, "systemId", "externalId", "displayName", "principalType") VALUES ($1, $2, $3, $4, 'User')`, [id, systemId, `links-${id}`, name]);
const resource = (id, name, type = 'Group', deleted = false) => q(
  `INSERT INTO "Resources" (id, "systemId", "externalId", "displayName", "resourceType", "deletedAt") VALUES ($1, $2, $3, $4, $5, $6)`,
  [id, systemId, `links-${id}`, name, type, deleted ? new Date() : null]);
// A grant to an account, or (o.person) to the person itself.
const grant = (resourceId, holder, o = {}) => q(
  `INSERT INTO "ResourceAssignments" ("systemId", "resourceId", "principalId", "identityId", "assignmentType", "deletedAt")
   VALUES ($1, $2, $3, $4, $5, $6)`,
  [systemId, resourceId, o.person ? null : holder, o.person ? holder : null, o.type ?? 'Direct', o.removed ? new Date() : null]);

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  systemId = (await q(`INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'Resource links contract') RETURNING id`)).rows[0].id;
  await unit(ctx.root, 'Links company');
  await unit(ctx.support, 'Links support', ctx.root);
  await unit(ctx.night, 'Links support night', ctx.support);
  await unit(ctx.sales, 'Links sales', ctx.root);
  await unit(ctx.elsewhere, 'Links elsewhere');
  await unit(ctx.accounts, 'Links support accounts', null, 'Principal');
  await unit(ctx.resources, 'Links resources', null, 'Resource');
  for (const n of names) {
    await q(`INSERT INTO "Identities" (id, "displayName", "systemId") VALUES ($1, $2, $3)`, [person[n], `Links ${n}`, systemId]);
    await principal(account[n], `Links ${n} account`);
    await q(`INSERT INTO "IdentityMembers" ("identityId", "principalId") VALUES ($1, $2)`, [person[n], account[n]]);
  }
  await principal(annAdmin, 'Links ann admin account');
  await q(`INSERT INTO "IdentityMembers" ("identityId", "principalId") VALUES ($1, $2)`, [person.ann, annAdmin]);
  for (const n of ['ann', 'ben', 'cas']) await listed(ctx.support, person[n]);
  await listed(ctx.night, person.dee);
  await listed(ctx.root, person.rae);
  for (const n of ['s1', 's2', 's3', 's4', 's5']) await listed(ctx.sales, person[n]);
  await listed(ctx.elsewhere, person.zed);
  for (const n of ['ann', 'ben', 'cas']) await listed(ctx.accounts, account[n], 'Principal');
  await listed(ctx.accounts, annAdmin, 'Principal');

  await resource(res.support, 'Links support share');
  await resource(res.everyone, 'Links everyone');
  await resource(res.two, 'Links held by two');
  await resource(res.eligible, 'Links eligible only');
  await resource(res.removed, 'Links removed grants');
  await resource(res.owners, 'Links support share', 'GroupOwnership');
  await resource(res.onPerson, 'Links granted to the person');
  await resource(res.gone, 'Links deleted resource', 'Group', true);
  await resource(res.mostly, 'Links mostly support');

  // The support share: all four members and nobody else in the tree. Ann through BOTH her
  // accounts (one holder), Ben through a group (Indirect), and Zed in another tree.
  await grant(res.support, account.ann); await grant(res.support, annAdmin);
  await grant(res.support, account.ben, { type: 'Indirect' });
  await grant(res.support, account.cas); await grant(res.support, account.dee);
  await grant(res.support, account.zed);
  for (const n of [...support, ...others]) await grant(res.everyone, account[n]);
  await grant(res.two, account.ann); await grant(res.two, account.ben);
  for (const n of support) {
    await grant(res.eligible, account[n], { type: 'Eligible' });
    await grant(res.removed, account[n], { removed: true });
    await grant(res.owners, account[n]);
    await grant(res.gone, account[n]);
  }
  // Granted to the person, not to an account: three members.
  for (const n of ['ann', 'ben', 'dee']) await grant(res.onPerson, person[n], { person: true });
  // Three members and one of the six others.
  for (const n of ['ann', 'cas', 'dee', 's1']) await grant(res.mostly, account[n]);
});

afterAll(async () => {
  await q(`DELETE FROM "ResourceAssignments" WHERE "resourceId" = ANY($1::uuid[])`, [Object.values(res)]);
  await q(`DELETE FROM "Contexts" WHERE id = ANY($1::uuid[])`, [[ctx.night, ctx.support, ctx.sales, ctx.root, ctx.elsewhere, ctx.accounts, ctx.resources]]);
  await q(`DELETE FROM "IdentityMembers" WHERE "identityId" = ANY($1::uuid[])`, [Object.values(person)]);
  await q(`DELETE FROM "Identities" WHERE id = ANY($1::uuid[])`, [Object.values(person)]);
  await q(`DELETE FROM "Principals" WHERE id = ANY($1::uuid[])`, [[...Object.values(account), annAdmin]]);
  await q(`DELETE FROM "Resources" WHERE id = ANY($1::uuid[])`, [Object.values(res)]);
  await q(`DELETE FROM "Systems" WHERE id = $1`, [systemId]);
  await pool.end();
  delete process.env.USE_SQL;
});

const links = (id, query = '') => agent.get(`/api/contexts/${id}/resource-links${query}`);
const counts = body => Object.fromEntries(body.links.map(l => [l.resourceId, [l.holders, l.otherHolders]]));

describe('resource links of a unit of persons', () => {
  it('compares the members (sub-units included) with everyone else in the tree', async () => {
    const r = await links(ctx.support);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      context: { id: ctx.support, displayName: 'Links support', targetType: 'Identity' },
      tree: { id: ctx.root, displayName: 'Links company' },
      members: 4, others: 6, minShare: 0.1, minHolders: 3, total: 4, truncated: false, candidatesTruncated: false,
    });
    // Ann's two accounts are one holder; Ben's Indirect grant counts; Zed (another tree) is nobody's "other".
    // A grant to the person counts. Eligible, removed, ownership, a deleted resource and two holders do not.
    expect(counts(r.body)).toEqual({
      [res.support]: [4, 0], [res.mostly]: [3, 1], [res.onPerson]: [3, 0], [res.everyone]: [4, 6],
    });
  });

  it('puts what only the members hold first and what everybody holds last', async () => {
    const { body } = await links(ctx.support);
    expect(body.links.map(l => l.resourceId)).toEqual([res.support, res.onPerson, res.mostly, res.everyone]);
    const [share, , mostly, everyone] = body.links;
    expect(share).toMatchObject({ displayName: 'Links support share', resourceType: 'Group', system: 'Resource links contract', share: 1, otherShare: 0, lift: null });
    expect(mostly).toMatchObject({ share: 0.75, otherShare: 0.167, lift: 4.5 });
    expect(everyone).toMatchObject({ share: 1, otherShare: 1, lift: 1, strength: 0, level: 'weak' });
    // Four of four against none of six is far too few people for a strong link.
    expect(share.strength).toBeGreaterThan(0);
    expect(share.strength).toBeLessThan(0.25);
    expect(share.level).toBe('weak');
  });

  it('a sub-unit is compared with the rest of the same tree, its parent included', async () => {
    const { body } = await links(ctx.night, '?minShare=1');
    expect(body).toMatchObject({ tree: { id: ctx.root }, members: 1, others: 9, minHolders: 3, total: 0, links: [] });
  });

  it('?limit cuts the list and says so', async () => {
    const { body } = await links(ctx.support, '?limit=1');
    expect(body.links.map(l => l.resourceId)).toEqual([res.support]);
    expect(body).toMatchObject({ total: 4, truncated: true });
  });

  it('the root has nobody to compare with: counts, but no strength', async () => {
    const { body } = await links(ctx.root);
    expect(body).toMatchObject({ members: 10, others: 0 });
    const everyone = body.links.find(l => l.resourceId === res.everyone);
    expect(everyone).toMatchObject({ holders: 10, otherHolders: 0, otherShare: null, lift: null, strength: null, level: null });
  });
});

describe('resource links of a unit of accounts', () => {
  it('counts each account by itself', async () => {
    const { body } = await links(ctx.accounts);
    expect(body).toMatchObject({ context: { targetType: 'Principal' }, tree: { id: ctx.accounts }, members: 4, others: 0 });
    // Both of Ann's accounts hold the share; a grant to the person is not an account's.
    expect(counts(body)).toEqual({ [res.support]: [4, 0], [res.everyone]: [3, 0] });
  });
});

describe('refusals', () => {
  it('400 for a context whose members are not people, 404 for an unknown one', async () => {
    expect((await links(ctx.resources)).status).toBe(400);
    expect((await links(u())).status).toBe(404);
    expect((await links('not-a-uuid')).status).toBe(400);
  });
});

describe('context links of a resource (the reverse question)', () => {
  const contextLinks = (id, query = '') => agent.get(`/api/resources/${id}/context-links${query}`);
  const brief = body => body.links.map(l => [l.contextId, l.holders, l.members, l.otherHolders, l.others]);

  it('scores every context of people that holds enough of the holders, in every tree', async () => {
    const r = await contextLinks(res.support);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      resource: { id: res.support, displayName: 'Links support share', resourceType: 'Group' },
      // Ann, Ben, Cas, Dee and Zed; Ann through two accounts.
      holders: { persons: 5, accounts: 6 }, minShare: 0.1, minHolders: 3, total: 3, truncated: false, candidatesTruncated: false,
    });
    // Support counts Dee through its sub-unit. The sub-unit itself (one holder) and Zed's tree (one) are too small.
    expect(brief(r.body)).toEqual([
      [ctx.support, 4, 4, 0, 6],
      [ctx.accounts, 4, 4, 0, 0],
      [ctx.root, 4, 10, 0, 0],
    ]);
    const [support, accounts, root] = r.body.links;
    expect(support).toMatchObject({
      displayName: 'Links support', contextType: 'Department', targetType: 'Identity', tree: { id: ctx.root, displayName: 'Links company' },
      depth: 1, share: 1, otherShare: 0, lift: null, level: 'weak', coverage: 0.8, bestInTree: true,
    });
    expect(support.strength).toBeGreaterThan(0);
    // A root has nobody to compare with: no strength, never the best.
    expect(root).toMatchObject({ depth: 0, share: 0.4, otherShare: null, strength: null, level: null, coverage: 0.8, bestInTree: false });
    expect(accounts).toMatchObject({ targetType: 'Principal', tree: { id: ctx.accounts }, share: 1, strength: null, coverage: 0.667, bestInTree: false });
  });

  it('what everybody holds is explained by no context', async () => {
    const { body } = await contextLinks(res.everyone);
    expect(body.holders).toEqual({ persons: 10, accounts: 10 });
    expect(brief(body)).toEqual([
      [ctx.support, 4, 4, 6, 6],
      [ctx.sales, 5, 5, 5, 5],
      [ctx.root, 10, 10, 0, 0],
      [ctx.accounts, 3, 4, 0, 0],
    ]);
    expect(body.links.map(l => l.strength)).toEqual([0, 0, null, null]);
    expect(body.links.some(l => l.bestInTree)).toBe(false);
  });

  it('a grant to the person counts for the person, not for an account', async () => {
    const { body } = await contextLinks(res.onPerson);
    expect(body.holders).toEqual({ persons: 3, accounts: 0 });
    expect(brief(body)).toEqual([[ctx.support, 3, 4, 0, 6], [ctx.root, 3, 10, 0, 0]]);
    expect(body.links[0].coverage).toBe(1);
  });

  it('?minShare leaves out the contexts where too few members hold it', async () => {
    // Ann, Cas, Dee and one of sales: three of four in support, four of ten in the company.
    expect(brief((await contextLinks(res.mostly)).body)).toEqual([[ctx.support, 3, 4, 1, 6], [ctx.root, 4, 10, 0, 0]]);
    const { body } = await contextLinks(res.mostly, '?minShare=0.5');
    expect(brief(body)).toEqual([[ctx.support, 3, 4, 1, 6]]);
    expect(body).toMatchObject({ minShare: 0.5, total: 1 });
  });

  it('eligible or removed grants make nobody a holder; ownership of a group is held like anything else', async () => {
    for (const id of [res.eligible, res.removed]) {
      const { body } = await contextLinks(id);
      expect(body).toMatchObject({ holders: { persons: 0, accounts: 0 }, total: 0, links: [] });
    }
    expect((await contextLinks(res.owners)).body.holders).toEqual({ persons: 4, accounts: 4 });
  });

  it('404 for a deleted or unknown resource, 400 for an id that is not a uuid', async () => {
    expect((await contextLinks(res.gone)).status).toBe(404);
    expect((await contextLinks(u())).status).toBe(404);
    expect((await contextLinks('not-a-uuid')).status).toBe(400);
  });
});
