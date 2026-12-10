// Contract test — routes/tags/convert.js against the real PostgreSQL 16 schema.
//
// A tag is a manual context; converting it is one UPDATE that moves the row to
// another template, with its members. The unit tests script the recordsets;
// this runs the real SQL: the tag predicate, the recursive template lookup of
// the parent, the jsonb edit, and the member counts of both trees.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';

let agent, pool, systemId, resourceId;
const made = [];

async function newTag(name, entityType = 'resource') {
  const res = await agent.post('/api/tags').send({ name, entityType, color: '#ff0000' });
  expect(res.status).toBe(201);
  made.push(res.body.id);
  return res.body.id;
}
const context = async (id) => (await pool.query(`SELECT * FROM "Contexts" WHERE id = $1`, [id])).rows[0];
const listed = async (id) => (await agent.get('/api/tags?entityType=resource')).body.some(t => t.id === id);

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  systemId = (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'contract-tag-convert') RETURNING id`)).rows[0].id;
  resourceId = (await pool.query(
    `INSERT INTO "Resources" (id, "systemId", "displayName", "resourceType")
     VALUES (gen_random_uuid(), $1, 'Convertible Resource', 'Group') RETURNING id`, [systemId])).rows[0].id;
});

afterAll(async () => {
  if (made.length) await pool.query(`DELETE FROM "Contexts" WHERE id = ANY($1::uuid[])`, [made]);
  await pool.query(`DELETE FROM "Systems" WHERE id = $1`, [systemId]);
  await pool.end();
  delete process.env.USE_SQL;
});

describe('converting a tag', () => {
  it('GET /tags/:id/conversion describes the tag and what it can become', async () => {
    const id = await newTag('Convert Contract A');
    await agent.post(`/api/tags/${id}/assign`).send({ entityIds: [resourceId] });
    const res = await agent.get(`/api/tags/${id}/conversion`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, name: 'Convert Contract A', targetType: 'Resource', memberCount: 1, hasChildren: false, usedIn: [] });
    expect(res.body.options.map(o => [o.to, o.allowed])).toEqual([['OrganizationalUnit', true], ['LogicalApplication', true]]);
  });

  it('becomes a top-level application: same id, members kept, colour gone, no longer a tag', async () => {
    const id = await newTag('Convert Contract B');
    // A resource no other tag holds: the root counts distinct members, so only
    // this one shows the tag leaving the Tags tree.
    const resourceId = (await pool.query(
      `INSERT INTO "Resources" (id, "systemId", "displayName", "resourceType")
       VALUES (gen_random_uuid(), $1, 'Only In Tag B', 'Group') RETURNING id`, [systemId])).rows[0].id;
    await agent.post(`/api/tags/${id}/assign`).send({ entityIds: [resourceId] });
    const rootId = (await context(id)).parentContextId;
    expect((await context(rootId)).totalMemberCount).toBeGreaterThanOrEqual(1);
    const rootBefore = (await context(rootId)).totalMemberCount;

    const res = await agent.post(`/api/tags/${id}/convert`).send({ to: 'LogicalApplication', name: 'Ledger' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id, displayName: 'Ledger', targetType: 'Resource', contextType: 'LogicalApplication', contextCategory: 'LogicalApplication', parentContextId: null });

    const row = await context(id);
    expect(row.variant).toBe('manual');
    expect(row.directMemberCount).toBe(1);
    expect(row.extendedAttributes.tagColor).toBeUndefined();
    expect(row.extendedAttributes.convertedFromTag.by).toBe('unknown');
    expect(Date.now() - new Date(row.extendedAttributes.convertedFromTag.at).getTime()).toBeLessThan(60_000);
    const members = await pool.query(`SELECT "memberId" FROM "ContextMembers" WHERE "contextId" = $1`, [id]);
    expect(members.rows.map(r => r.memberId)).toEqual([resourceId]);

    expect(await listed(id)).toBe(false);
    expect((await context(rootId)).totalMemberCount).toBe(rootBefore - 1); // it left the Tags tree
    expect((await agent.get(`/api/tags/${id}/conversion`)).status).toBe(404);
    expect((await agent.post(`/api/tags/${id}/convert`).send({ to: 'OrganizationalUnit' })).status).toBe(404); // one way
  });

  it('becomes a unit under an existing one whose template sits on its root, and counts there', async () => {
    const root = (await agent.post('/api/contexts').send({ targetType: 'Resource', contextType: 'Department', displayName: 'Convert Contract Org', contextCategory: 'OrganizationalUnit' })).body.id;
    made.push(root);
    // A child with no template of its own: the lookup has to walk up to the root.
    const child = (await pool.query(
      `INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "displayName", "parentContextId")
       VALUES (gen_random_uuid(), 'manual', 'Resource', 'Department', 'Convert Contract Child', $1) RETURNING id`, [root])).rows[0].id;
    const id = await newTag('Convert Contract C');
    await agent.post(`/api/tags/${id}/assign`).send({ entityIds: [resourceId] });

    const res = await agent.post(`/api/tags/${id}/convert`).send({ to: 'OrganizationalUnit', parentContextId: child });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ contextType: 'Department', contextCategory: 'OrganizationalUnit', parentContextId: child, displayName: 'Convert Contract C' });
    expect((await context(root)).totalMemberCount).toBe(1);
    expect((await context(child)).totalMemberCount).toBe(1);
  });

  it('refuses a parent of another template or member kind, and leaves the tag a tag', async () => {
    const app = (await agent.post('/api/contexts').send({ targetType: 'Resource', contextType: 'LogicalApplication', displayName: 'Convert Contract App', contextCategory: 'LogicalApplication' })).body.id;
    const people = (await agent.post('/api/contexts').send({ targetType: 'Identity', contextType: 'OrgUnit', displayName: 'Convert Contract People', contextCategory: 'OrganizationalUnit' })).body.id;
    made.push(app, people);
    const id = await newTag('Convert Contract D');

    const wrongTemplate = await agent.post(`/api/tags/${id}/convert`).send({ to: 'OrganizationalUnit', parentContextId: app });
    expect(wrongTemplate.status).toBe(400);
    expect(wrongTemplate.body.error).toBe('The parent is not a OrganizationalUnit');
    const wrongKind = await agent.post(`/api/tags/${id}/convert`).send({ to: 'OrganizationalUnit', parentContextId: people });
    expect(wrongKind.body.error).toBe('The parent groups a different kind of member');
    expect((await agent.post(`/api/tags/${id}/convert`).send({ to: 'OrganizationalUnit', parentContextId: '99999999-9999-4999-8999-999999999999' })).body.error).toBe('Parent context not found');

    expect((await context(id)).contextType).toBe('Tag');
    expect(await listed(id)).toBe(true);
  });

  it('a tag on accounts cannot become an application', async () => {
    const id = await newTag('Convert Contract E', 'user');
    const res = await agent.post(`/api/tags/${id}/convert`).send({ to: 'LogicalApplication' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('A tag on Principal members cannot become a LogicalApplication');
    const unit = await agent.post(`/api/tags/${id}/convert`).send({ to: 'OrganizationalUnit' });
    expect(unit.body).toMatchObject({ contextType: 'Team', contextCategory: 'OrganizationalUnit' });
  });

  it('the Tags root itself is not convertible', async () => {
    const id = await newTag('Convert Contract F');
    const rootId = (await context(id)).parentContextId;
    expect((await agent.post(`/api/tags/${rootId}/convert`).send({ to: 'LogicalApplication' })).status).toBe(404);
  });
});
