// Contract test — routes/tags/crud.js against the real PostgreSQL 16 schema.
//
// Guards #679. Tags are stored as manual Contexts (contextType='Tag') and read
// back through the GraphTags/GraphTagAssignments compat views; the write path
// targets Contexts + ContextMembers. This walks the full lifecycle (create →
// list-with-count → assign → unassign → assign-by-filter → patch → delete)
// against the real schema + views, which the SQL-blind unit mocks never do.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';

let agent, pool, systemId, resourceId, tagId;

const findTag = (body, id) => body.find(t => t.id === id);

beforeAll(async () => {
  const booted = await bootContractApp();
  agent = booted.agent;
  pool = booted.pool;

  systemId = (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName")
     VALUES ('test', 'contract-tags-crud') RETURNING "id"`,
  )).rows[0].id;
  resourceId = (await pool.query(
    `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType")
     VALUES (gen_random_uuid(), $1, 'Taggable Resource', 'Group') RETURNING "id"`,
    [systemId],
  )).rows[0].id;

  const created = await agent.post('/api/tags').send({ name: 'Contract Tag', entityType: 'resource', color: '#ff0000' });
  expect(created.status).toBe(201);
  tagId = created.body.id;
});

afterAll(async () => {
  if (tagId) await pool.query(`DELETE FROM "Contexts" WHERE "id" = $1`, [tagId]); // cascades ContextMembers
  await pool.query(`DELETE FROM "Systems" WHERE "id" = $1`, [systemId]);          // cascades Resources
  await pool.end();
  delete process.env.USE_SQL; // singleFork — env mutations leak across files
});

describe('tag CRUD lifecycle', () => {
  it('POST created a tag with the right shape', () => {
    // asserted in beforeAll; re-confirm the id round-tripped
    expect(tagId).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('GET /tags lists the tag with a zero assignment count', async () => {
    const res = await agent.get('/api/tags?entityType=resource');
    expect(res.status).toBe(200);
    const tag = findTag(res.body, tagId);
    expect(tag).toBeDefined();
    expect(tag.name).toBe('Contract Tag');
    expect(tag.color).toBe('#ff0000');
    expect(tag.entityType).toBe('resource');
    expect(tag.assignmentCount).toBe(0);
  });

  it('GET /tags says who made the tag, and that nothing has used or refers to it yet', async () => {
    const tag = findTag((await agent.get('/api/tags?entityType=resource')).body, tagId);
    // The contract app runs with sign-in off: the creator is not recorded, so
    // the tag shows no creator and counts as the caller's own.
    expect(tag.createdBy).toBeNull();
    expect(tag.mine).toBe(true);
    expect(tag.lastUsedAt).toBeNull();
    expect(tag.lastChangedBy).toBeNull();
    expect(new Date(tag.lastChangedAt).getTime()).toBeGreaterThan(0); // the context's own updatedAt
    expect(tag.usedIn).toEqual([]);
  });

  it('a saved matrix and a report view that name the tag show up as where it is used', async () => {
    const filter = { rowType: 'user', subject: { include: [], exclude: [] }, resource: { include: [{ kind: 'context', contextId: tagId }], exclude: [] } };
    const m = (await pool.query(
      `INSERT INTO "SavedMatrixFilters" (id, "name", "filter") VALUES (gen_random_uuid(), 'contract-tags matrix', $1::jsonb) RETURNING id`,
      [JSON.stringify(filter)])).rows[0].id;
    const v = (await pool.query(
      `INSERT INTO "ReportViews" (id, "reportName", "name", "params") VALUES (gen_random_uuid(), 'unit-members', 'contract-tags view', $1::jsonb) RETURNING id`,
      [JSON.stringify({ contextId: tagId })])).rows[0].id;
    try {
      const tag = findTag((await agent.get('/api/tags?entityType=resource')).body, tagId);
      expect(tag.usedIn).toEqual([
        { kind: 'matrix', id: m, name: 'contract-tags matrix' },
        { kind: 'reportView', id: v, name: 'contract-tags view' },
      ]);
    } finally {
      await pool.query(`DELETE FROM "SavedMatrixFilters" WHERE id = $1`, [m]);
      await pool.query(`DELETE FROM "ReportViews" WHERE id = $1`, [v]);
    }
  });

  it('filtering a list on the tag, by id or by name, stamps it as used; changing it stamps who changed it', async () => {
    const { recordContextUse, recordTagUseByName, resetUseStamps } = await import('../src/contexts/activity.js');
    resetUseStamps();
    expect(await recordContextUse([tagId, '99999999-9999-4999-8999-999999999999'], 'ann@example.com')).toBe(1);
    let tag = findTag((await agent.get('/api/tags?entityType=resource')).body, tagId);
    expect(tag.lastUsedBy).toBe('ann@example.com');
    expect(Date.now() - new Date(tag.lastUsedAt).getTime()).toBeLessThan(60_000);

    expect(await recordTagUseByName('Contract Tag', ['resource', 'group'], 'bob@example.com')).toBe(1);
    expect(await recordTagUseByName('Contract Tag', ['identity'], 'carol@example.com')).toBe(0); // no identity tag by that name
    tag = findTag((await agent.get('/api/tags?entityType=resource')).body, tagId);
    expect(tag.lastUsedBy).toBe('bob@example.com');

    await agent.post(`/api/tags/${tagId}/assign`).send({ entityIds: [resourceId] });
    tag = findTag((await agent.get('/api/tags?entityType=resource')).body, tagId);
    expect(tag.lastChangedBy).toBe('unknown');
    expect(tag.lastUsedBy).toBe('bob@example.com'); // a change does not touch "last used"
    await agent.post(`/api/tags/${tagId}/unassign`).send({ entityIds: [resourceId] });
  });

  it('assign → the list reflects a count of 1 → unassign → back to 0', async () => {
    const add = await agent.post(`/api/tags/${tagId}/assign`).send({ entityIds: [resourceId] });
    expect(add.status).toBe(200);
    expect(add.body.inserted).toBe(1);

    const listed = await agent.get('/api/tags?entityType=resource');
    expect(findTag(listed.body, tagId).assignmentCount).toBe(1);

    const del = await agent.post(`/api/tags/${tagId}/unassign`).send({ entityIds: [resourceId] });
    expect(del.status).toBe(200);
    expect(del.body.deleted).toBe(1);

    const relisted = await agent.get('/api/tags?entityType=resource');
    expect(findTag(relisted.body, tagId).assignmentCount).toBe(0);
  });

  it('?resourceType= lists a tag on that kind, or on nothing, and counts that kind only', async () => {
    const roleId = (await pool.query(
      `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType")
       VALUES (gen_random_uuid(), $1, 'Contract Business Role', 'BusinessRole') RETURNING "id"`,
      [systemId],
    )).rows[0].id;
    const roles = () => agent.get('/api/tags?entityType=resource&resourceType=BusinessRole');

    // On nothing yet: listed, so a tag just made shows on the Business roles page.
    expect(findTag((await roles()).body, tagId).assignmentCount).toBe(0);
    // Only on a group: not a business role tag.
    await agent.post(`/api/tags/${tagId}/assign`).send({ entityIds: [resourceId] });
    expect(findTag((await roles()).body, tagId)).toBeUndefined();
    // On a business role too: listed, counting the business role alone.
    await agent.post(`/api/tags/${tagId}/assign`).send({ entityIds: [roleId] });
    expect(findTag((await roles()).body, tagId).assignmentCount).toBe(1);
    expect(findTag((await agent.get('/api/tags?entityType=resource')).body, tagId).assignmentCount).toBe(2);

    await agent.post(`/api/tags/${tagId}/unassign`).send({ entityIds: [resourceId, roleId] });
    await pool.query(`DELETE FROM "Resources" WHERE "id" = $1`, [roleId]);
  });

  it('assign-by-filter tags entities matching a search', async () => {
    const res = await agent.post(`/api/tags/${tagId}/assign-by-filter`).send({ entityType: 'resource', search: 'Taggable' });
    expect(res.status).toBe(200);
    expect(res.body.inserted).toBe(1);
    const listed = await agent.get('/api/tags?entityType=resource');
    expect(findTag(listed.body, tagId).assignmentCount).toBe(1);
  });

  it('rejects a duplicate name for the same entity type', async () => {
    const res = await agent.post('/api/tags').send({ name: 'Contract Tag', entityType: 'resource' });
    expect(res.status).toBe(409);
  });

  it('validates input (missing name, bad color)', async () => {
    expect((await agent.post('/api/tags').send({ entityType: 'resource' })).status).toBe(400);
    expect((await agent.patch(`/api/tags/${tagId}`).send({ color: 'red' })).status).toBe(400);
  });

  it('PATCH updates the color', async () => {
    const res = await agent.patch(`/api/tags/${tagId}`).send({ color: '#00ff00' });
    expect(res.status).toBe(200);
    expect(res.body.color).toBe('#00ff00');
  });

  it('DELETE removes the tag from the list', async () => {
    const del = await agent.delete(`/api/tags/${tagId}`);
    expect(del.status).toBe(200);
    expect(del.body.ok).toBe(true);
    const listed = await agent.get('/api/tags?entityType=resource');
    expect(findTag(listed.body, tagId)).toBeUndefined();
    tagId = null; // already deleted — skip afterAll cleanup of the context
  });
});
