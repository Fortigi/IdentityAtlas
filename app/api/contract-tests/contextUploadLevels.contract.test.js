// Contract test — arranging the units of an uploaded list, against real PostgreSQL.
// What only PostgreSQL can tell: the group contexts the levels make go through
// the contexts ingest with the units under them; a re-import moves a unit to its
// new group with the same id and the ingest drops the group no unit is in; and
// uploadProvenance reads the details to show from the JSONB mapping of the
// latest upload; a grouping lists the units under it, through the groupings
// below it.
//
// Isolation on the shared contract DB: a list with a random name; everything is
// deleted in afterAll.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import pg from 'pg';
import { GROUPED_UNITS_SQL, shapeGroupedUnits } from '../src/routes/contexts/groupedUnits.js';
import { db, analyzeUpload, applyUpload, contextIdFor, uploadProvenance, deps, useUploadRoot } from './contextUploadSetup.js';

useUploadRoot('ctx-upload-levels-contract-');
const LIST = `Contract projects ${randomUUID().slice(0, 8)}`;
const MAPPING = {
  template: 'OrganizationalUnit', listName: LIST, nameColumn: 'Description', keyColumn: 'Code', memberColumns: [],
  attributeColumns: [],
  levels: [{ column: 'Status', groups: { Closed: 'Finished' } }, { column: 'Department', groups: null }],
  factColumns: ['Status', 'Start date'],
};
const file = (p1Status) => Buffer.from([
  'Code;Description;Status;Department;Start date',
  `P1;Portal;${p1Status};IT;2026-01-05`,
  'P2;Payroll;Closed;HR;2025-03-01',
].join('\n'));

let pool;
let listId;

async function upload(p1Status, id) {
  const a = await analyzeUpload({ buffer: file(p1Status), fileName: 'projects.csv', uploadedBy: 'contract@x.nl' }, { db });
  return applyUpload({ uploadDraftId: a.uploadDraftId, mapping: MAPPING, ...(id ? { listId: id } : {}) }, 'contract@x.nl', deps);
}

// "<parent externalId> > <externalId>" for every context of the list but the root.
const tree = async () => (await pool.query(`
  SELECT c."externalId" AS key, p."externalId" AS parent, c."extendedAttributes" AS ext
    FROM "Contexts" c LEFT JOIN "Contexts" p ON p.id = c."parentContextId"
   WHERE c."scopeSystemId" = $1 AND p.id IS NOT NULL ORDER BY c."externalId"`, [listId])).rows;

beforeAll(() => { pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL }); });

afterAll(async () => {
  const sys = (await pool.query(`SELECT id FROM "Systems" WHERE "displayName" = $1`, [`${LIST} (upload)`])).rows.map(r => r.id);
  await pool.query(`DELETE FROM "Contexts" WHERE "scopeSystemId" = ANY($1::int[])`, [sys]);
  await pool.query(`DELETE FROM "Systems" WHERE id = ANY($1::int[])`, [sys]);
  await pool.end();
});

describe('arranging the units against PostgreSQL', () => {
  it('writes the groups as contexts with the units under their innermost group', async () => {
    const r = await upload('Active');
    listId = r.listId;
    const rows = await tree();
    expect(rows.map(x => `${x.parent} > ${x.key}`).sort()).toEqual([
      '__root__ > __level__:Active',
      '__level__:Active > __level__:Active › IT',
      '__root__ > __level__:Finished',
      '__level__:Finished > __level__:Finished › HR',
      '__level__:Active › IT > P1',
      '__level__:Finished › HR > P2',
    ].sort());
    expect(rows.find(x => x.key === 'P1').ext).toMatchObject({ Status: 'Active', 'Start date': '2026-01-05' });
  });

  it('names the details to show from the latest upload', async () => {
    expect((await uploadProvenance(db, listId)).uploadFacts).toEqual(['Status', 'Start date']);
  });

  it('a re-import moves the closed project, keeps its id, and drops the empty group', async () => {
    const before = contextIdFor(listId, 'Identity', 'P1');
    const r = await upload('Closed', listId);
    expect(r.contexts.notInFile).toBe(0);
    const rows = await tree();
    expect(rows.find(x => x.key === 'P1').parent).toBe('__level__:Finished › IT');
    expect(rows.some(x => x.key.startsWith('__level__:Active'))).toBe(false);
    const id = (await pool.query(`SELECT id FROM "Contexts" WHERE "scopeSystemId" = $1 AND "externalId" = 'P1'`, [listId])).rows[0].id;
    expect(id).toBe(before);
  });

  it('marks each grouping with its column, and a grouping lists the units under it', async () => {
    const rows = await tree();
    expect(rows.find(x => x.key === '__level__:Finished').ext).toEqual({ groupedBy: 'Status' });
    expect(rows.find(x => x.key === '__level__:Finished › HR').ext).toEqual({ groupedBy: 'Department' });
    expect(rows.find(x => x.key === 'P1').ext.groupedBy).toBeUndefined();
    const finished = contextIdFor(listId, 'Identity', '__level__:Finished');
    const out = shapeGroupedUnits((await pool.query(GROUPED_UNITS_SQL, [finished])).rows);
    expect(out.data.map(u => u.displayName)).toEqual(['Payroll', 'Portal']);
    expect(out.data[0]).toMatchObject({ members: 0, accountable: [], responsible: [], roles: [] });
    expect(out.truncated).toBe(false);
  });
});
