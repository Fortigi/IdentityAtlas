// Contract test — role columns of an uploaded list, against real PostgreSQL.
// What only PostgreSQL can tell: the context-members ingest stores roleNames
// (migration 125, JSONB) and keeps it through a re-import; the members read
// returns it; and the Accountable / Responsible columns land in ContextRoles as
// the PERSON (identityId) — the Accountable as the owner reconcile's own row,
// which the next import moves when the column changes.
//
// Isolation on the shared contract DB: identities with random addresses, a list
// with a random name; everything is deleted in afterAll.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { randomUUID } from 'crypto';
import pg from 'pg';

process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
const db = await import('../src/db/connection.js');
const { analyzeUpload, applyUpload } = await import('../src/contexts/upload/service.js');
const { contextIdFor } = await import('../src/contexts/upload/records.js');
const { runIngest } = await import('../src/routes/ingest/handlers.js');
const { insertRoleRows, insertOwnerRows, insertRelationshipRows } = await import('../src/routes/ingest/contextLinks.js');
const { refreshMemberCounts } = await import('../src/contexts/memberCounts.js');
const { loadMembers } = await import('../src/routes/contexts/read.js');
const { roleNamesSql } = await import('../src/routes/contexts/roleNames.js');
const { buildEntitySubquery } = await import('../src/matrix/filterSql.js');
const { createParams } = await import('../src/db/sqlParams.js');
const { ROOT_KEY } = await import('../src/contexts/upload/plan.js');

const deps = { db, runIngest, insertRoleRows, insertOwnerRows, insertRelationshipRows, refreshMemberCounts };
const SUFFIX = randomUUID().slice(0, 8);
const LIST = `Contract roster ${SUFFIX}`;
const mail = (who) => `${who}.${SUFFIX}@roles.example`;
const P = {};
let pool;
let uploadRoot;

const file = (sponsor) => Buffer.from([
  'Code;Name;Sponsor;Manager;Team',
  `P1;Alpha;${mail(sponsor)};${mail('bob')};${mail('ann')}, ${mail('bob')}, ${mail('cy')}`,
].join('\n'));
const MAPPING = {
  template: 'OrganizationalUnit', listName: LIST, nameColumn: 'Name', keyColumn: 'Code',
  memberColumns: [
    { column: 'Sponsor', kind: 'Identity', role: 'Project sponsor', responsibility: 'Accountable' },
    { column: 'Manager', kind: 'Identity', role: 'Project manager', responsibility: 'Responsible' },
    { column: 'Team', kind: 'Identity', role: 'Team member' },
  ],
  attributeColumns: [],
};

async function upload(sponsor, listId) {
  const a = await analyzeUpload({ buffer: file(sponsor), fileName: 'roster.csv', uploadedBy: 'contract@x.nl' }, { db });
  return applyUpload({ uploadDraftId: a.uploadDraftId, mapping: MAPPING, ...(listId ? { listId } : {}) }, 'contract@x.nl', deps);
}

const roles = async (contextId) => (await pool.query(
  `SELECT role, "identityId", "principalId", "addedBy" FROM "ContextRoles" WHERE "contextId" = $1 ORDER BY role`, [contextId])).rows;

beforeAll(async () => {
  uploadRoot = await mkdtemp(join(tmpdir(), 'ctx-upload-roles-contract-'));
  process.env.UPLOAD_ROOT = uploadRoot;
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  for (const who of ['ann', 'bob', 'cy', 'dee']) {
    P[who] = (await pool.query(`INSERT INTO "Identities" (id, "displayName", email) VALUES (gen_random_uuid(), $1, $2) RETURNING id`,
      [`${who} ${SUFFIX}`, mail(who)])).rows[0].id;
  }
});

afterAll(async () => {
  const sys = (await pool.query(`SELECT id FROM "Systems" WHERE "displayName" = $1`, [`${LIST} (upload)`])).rows.map(r => r.id);
  await pool.query(`DELETE FROM "Contexts" WHERE "scopeSystemId" = ANY($1::int[])`, [sys]);
  await pool.query(`DELETE FROM "Systems" WHERE id = ANY($1::int[])`, [sys]);
  await pool.query(`DELETE FROM "Identities" WHERE id = ANY($1::uuid[])`, [Object.values(P)]);
  await pool.end();
  await rm(uploadRoot, { recursive: true, force: true });
  delete process.env.UPLOAD_ROOT;
});

describe('role columns against PostgreSQL', () => {
  let listId;
  let unit;

  it('stores each member\'s role names, and the members read returns them', async () => {
    const r = await upload('ann');
    listId = r.listId;
    unit = contextIdFor(listId, 'Identity', 'P1');
    expect(r.holders).toEqual({ accountable: 1, responsible: 1 });
    const stored = (await pool.query(`SELECT "memberId", "roleNames" FROM "ContextMembers" WHERE "contextId" = $1`, [unit])).rows;
    expect(Object.fromEntries(stored.map(x => [x.memberId, x.roleNames]))).toEqual({
      [P.ann]: ['Project sponsor', 'Team member'],
      [P.bob]: ['Project manager', 'Team member'],
      [P.cy]: ['Team member'],
    });
    const read = await loadMembers(unit, 'Identity', { limit: 10 });
    expect(read.find(m => m.id === P.cy).roleNames).toEqual(['Team member']);
  });

  it('the sponsor is the Accountable and the manager Responsible, both as the person', async () => {
    expect(await roles(unit)).toEqual([
      { role: 'Accountable', identityId: P.ann, principalId: null, addedBy: 'sourceOwner' },
      { role: 'Responsible', identityId: P.bob, principalId: null, addedBy: 'sync' },
    ]);
  });

  it('a re-import with another sponsor moves the Accountable and the role names', async () => {
    await upload('dee', listId);
    expect((await roles(unit)).find(x => x.role === 'Accountable')).toMatchObject({ identityId: P.dee });
    const stored = (await pool.query(`SELECT "memberId", "roleNames" FROM "ContextMembers" WHERE "contextId" = $1`, [unit])).rows;
    const byId = Object.fromEntries(stored.map(x => [x.memberId, x.roleNames]));
    expect(byId[P.ann]).toEqual(['Team member']);
    expect(byId[P.dee]).toEqual(['Project sponsor']);
  });

  it("lists the subtree's role names with their members, most used first", async () => {
    const root = contextIdFor(listId, 'Identity', ROOT_KEY);
    expect((await pool.query(roleNamesSql(true), [root])).rows).toEqual([
      { name: 'Team member', members: 3 },
      { name: 'Project manager', members: 1 },
      { name: 'Project sponsor', members: 1 },
    ]);
    expect((await pool.query(roleNamesSql(false), [root])).rows).toEqual([]);
  });

  it('the matrix filter keeps the members with the role, across the subtree', async () => {
    const root = contextIdFor(listId, 'Identity', ROOT_KEY);
    const ids = async (roleNames) => {
      const { params, bind } = createParams();
      const { sql } = buildEntitySubquery({
        entity: 'Identity', include: [{ kind: 'context', contextId: root, includeChildren: true, roleNames }],
        validColumns: new Set(), contextTypes: new Map([[root, 'Identity']]), bind,
      });
      return (await pool.query(`SELECT id FROM "Identities" WHERE id IN ${sql}`, params)).rows.map(r => r.id).sort();
    };
    expect(await ids(['Project manager'])).toEqual([P.bob]);
    expect(await ids(['Project sponsor', 'Project manager'])).toEqual([P.bob, P.dee].sort());
    expect(await ids([])).toEqual([P.ann, P.bob, P.cy, P.dee].sort());
  });
});
