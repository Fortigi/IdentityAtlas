// Contract test — finding each unit's resources by its key, against real
// PostgreSQL. What only PostgreSQL can tell: the candidate queries of
// contexts/upload/resourceKeys.js (a trigram ILIKE per key fragment, and the
// <% / % name lookup) run, return the resources whose name holds the key in its
// several spellings, leave ownership resources and deleted ones out, and the
// apply writes them into the list's resources tree.
//
// Isolation on the shared contract DB: one directory system, codes with a random
// number, names with a random suffix; everything is deleted in afterAll. The
// assertions look only at this test's own resources (other rows may share a
// fragment).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { randomUUID, randomInt } from 'crypto';
import pg from 'pg';

process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
const db = await import('../src/db/connection.js');
const { analyzeUpload, previewUpload, applyUpload } = await import('../src/contexts/upload/service.js');
const { contextIdFor } = await import('../src/contexts/upload/records.js');
const { runIngest } = await import('../src/routes/ingest/handlers.js');
const { insertRoleRows, insertOwnerRows, insertRelationshipRows } = await import('../src/routes/ingest/contextLinks.js');
const { refreshMemberCounts } = await import('../src/contexts/memberCounts.js');

const deps = { db, runIngest, insertRoleRows, insertOwnerRows, insertRelationshipRows, refreshMemberCounts };
const SUFFIX = randomUUID().slice(0, 8).replace(/\d/g, 'x');
const N1 = String(randomInt(100000, 899999));
const N2 = String(Number(N1) + 1);
const LIST = `Contract projects ${SUFFIX}`;
const R = {};
let pool;
let dirSystem;
let uploadRoot;

const FILE = Buffer.from([
  'Code;Description',
  `PRJ-${N1};Kafka platform ${SUFFIX}`,
  `PRJ-${N2};Billing portal ${SUFFIX}`,
].join('\n'));

async function resource(name, type = 'Group', deleted = false) {
  return (await pool.query(
    `INSERT INTO "Resources" (id, "systemId", "displayName", "externalId", "resourceType", "deletedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5) RETURNING id`,
    [dirSystem, name, `ext-${randomUUID()}`, type, deleted ? new Date() : null])).rows[0].id;
}

beforeAll(async () => {
  uploadRoot = await mkdtemp(join(tmpdir(), 'ctx-upload-res-contract-'));
  process.env.UPLOAD_ROOT = uploadRoot;
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  dirSystem = (await pool.query(`INSERT INTO "Systems" ("systemType", "displayName", "tenantId") VALUES ('EntraID', $1, $1) RETURNING id`, [`dir-${SUFFIX}`])).rows[0].id;
  R.byKey = await resource(`prj_${N1}_${SUFFIX}`);
  R.glued = await resource(`SG-PRJ${N1}-Members ${SUFFIX}`);
  R.byNumber = await resource(`${N2}-share ${SUFFIX}`, 'Folder');
  R.byName = await resource(`PRJ-Kafka-Platform-${SUFFIX}`);
  R.extraDigit = await resource(`PRJ-${N1}0 ${SUFFIX}`);
  R.ownership = await resource(`PRJ-${N1} ${SUFFIX}`, 'GroupOwnership');
  R.deleted = await resource(`PRJ-${N1} old ${SUFFIX}`, 'Group', true);
});

afterAll(async () => {
  const sys = (await pool.query(`SELECT id FROM "Systems" WHERE "displayName" = $1`, [`${LIST} (upload)`])).rows.map(r => r.id);
  await pool.query(`DELETE FROM "Contexts" WHERE "scopeSystemId" = ANY($1::int[])`, [sys]);
  await pool.query(`DELETE FROM "Resources" WHERE "systemId" = $1`, [dirSystem]);
  await pool.query(`DELETE FROM "Systems" WHERE id = ANY($1::int[]) OR id = $2`, [sys, dirSystem]);
  await pool.end();
  await rm(uploadRoot, { recursive: true, force: true });
  delete process.env.UPLOAD_ROOT;
});

describe('finding resources by key against PostgreSQL', () => {
  let mapping;
  let draft;

  it('the preview finds each spelling of the key, the number, and the name — nothing else of ours', async () => {
    const a = await analyzeUpload({ buffer: FILE, fileName: 'projects.csv', uploadedBy: 'contract@x.nl' }, { db });
    draft = a.uploadDraftId;
    mapping = { ...a.guess, listName: LIST, keyColumn: 'Code', nameColumn: 'Description', memberColumns: [], findResources: { byName: true } };
    const p = await previewUpload({ uploadDraftId: draft, mapping }, { db });
    const ours = (list) => list.filter(s => s.resource.includes(SUFFIX)).map(s => [s.key, s.resource, s.how]).sort();
    expect(ours(p.resources.samples)).toEqual([
      [`PRJ-${N1}`, `SG-PRJ${N1}-Members ${SUFFIX}`, 'key'],
      [`PRJ-${N1}`, `prj_${N1}_${SUFFIX}`, 'key'],
      [`PRJ-${N2}`, `${N2}-share ${SUFFIX}`, 'number'],
    ]);
    expect(ours(p.resources.nameSamples)).toEqual([[`PRJ-${N1}`, `PRJ-Kafka-Platform-${SUFFIX}`, 'name']]);
  });

  it('apply puts them in the resources tree of the list', async () => {
    const r = await applyUpload({ uploadDraftId: draft, mapping }, 'contract@x.nl', deps);
    const members = async (key) => (await pool.query(
      `SELECT "memberId" FROM "ContextMembers" WHERE "contextId" = $1 AND "memberType" = 'Resource'`,
      [contextIdFor(r.listId, 'Resource', key)])).rows.map(x => x.memberId).sort();
    expect(await members(`PRJ-${N1}`)).toEqual([R.byKey, R.glued, R.byName].sort());
    expect(await members(`PRJ-${N2}`)).toEqual([R.byNumber]);
    // The people tree is linked to the resources tree, pair by pair.
    const linked = await pool.query(
      `SELECT 1 FROM "ContextRelationships" WHERE "contextId" = $1 AND "relatedContextId" = $2 AND "relationshipType" = 'SameUnitAs'`,
      [contextIdFor(r.listId, 'Identity', `PRJ-${N1}`), contextIdFor(r.listId, 'Resource', `PRJ-${N1}`)]);
    expect(linked.rowCount).toBe(1);
  });
});
