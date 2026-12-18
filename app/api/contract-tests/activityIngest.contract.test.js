// Contract test — activity observations and coverage through the ingest, against
// real PostgreSQL (migration 131, docs/architecture/usage-evidence.md).
//
// What only a database can show:
//   * collecting the same period twice counts once: the second upload lands on the
//     same rows, with the new counts, and adds none;
//   * a full sync of one day replaces that day and nothing else: not another day,
//     not the latest-known rows, not another system's rows;
//   * rows without an actor, and rows without a target, survive a reconcile. With
//     the nullable columns as the key they would be deleted every time, because a
//     NULL never matches a NULL;
//   * the CHECKs refuse what the model forbids, also for a writer that is not the
//     ingest.
//
// Isolation on the shared contract DB: two private systems; deleting them in
// afterAll takes their rows along (ON DELETE CASCADE).

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import pg from 'pg';

process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
const { normalizeRecords } = await import('../src/ingest/normalization.js');
const { ingest } = await import('../src/ingest/engine.js');
const { ENTITY_KEY_MAP, ENTITY_TABLE_MAP } = await import('../src/ingest/validation.js');
const { discoverCoreColumns } = await import('../src/routes/ingest/helpers.js');
const { writableCoreColumns } = await import('../src/ingest/systemBoundary.js');

let pool;
let sysA;
let sysB;

const TESSA = 'aaaaaaaa-0000-0000-0000-0000000000a1';
const JOSHUA = 'aaaaaaaa-0000-0000-0000-0000000000a2';
const INVOICES = 'bbbbbbbb-0000-0000-0000-0000000000b1';
const CONTRACTS = 'bbbbbbbb-0000-0000-0000-0000000000b2';
const DAY1 = '2026-12-15T00:00:00.000Z';
const DAY2 = '2026-12-16T00:00:00.000Z';

// One upload, the way the route does it: the table's writable columns, the
// envelope's system, then the engine with the entity's own key.
async function upload(entity, records, { systemId = sysA, syncMode = 'full', scope = {} } = {}) {
  const table = ENTITY_TABLE_MAP[entity];
  const columns = writableCoreColumns(await discoverCoreColumns(table));
  const normalized = normalizeRecords(records, columns, { systemId });
  return ingest(null, table, ENTITY_KEY_MAP[entity], normalized, { syncMode, systemId, scope });
}

const events = (day, over = {}) => ({
  principalId: TESSA, resourceId: INVOICES, activityType: 'Write', observationKind: 'Events',
  periodStart: day, periodEnd: new Date(Date.parse(day) + 86400000).toISOString(),
  firstObservedAt: day, lastObservedAt: day, measuredAt: DAY2, eventCount: 3, ...over,
});
const uploadDay = (day, records, options = {}) =>
  upload('activity-observations', records, { scope: { observationKind: 'Events', periodStart: day }, ...options });

async function rows(systemId = sysA) {
  const r = await pool.query(
    `SELECT "principalId", "actorRef", "resourceId", "activityType", "outcome", "observationKind",
            "periodStart", "eventCount", "activityDetail"
       FROM "ActivityObservations" WHERE "systemId" = $1
      ORDER BY "periodStart" NULLS FIRST, "activityType", "outcome", "principalId" NULLS FIRST, "actorRef" NULLS FIRST`, [systemId]);
  return r.rows.map(x => ({ ...x, periodStart: x.periodStart ? x.periodStart.toISOString() : null }));
}
const brief = (list) => list.map(x => `${x.periodStart ?? 'latest'} ${x.principalId ?? x.actorRef ?? 'nobody'} ${x.activityType} ${x.outcome} ${x.eventCount ?? '-'}`);

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  const make = async (name) => (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', $1) RETURNING "id"`, [name])).rows[0].id;
  sysA = await make('activity-A');
  sysB = await make('activity-B');
});

afterAll(async () => {
  await pool?.query(`DELETE FROM "Systems" WHERE "id" = ANY($1::int[])`, [[sysA, sysB]]);
  await pool?.end();
});

beforeEach(async () => {
  await pool.query(`DELETE FROM "ActivityObservations" WHERE "systemId" = ANY($1::int[])`, [[sysA, sysB]]);
  await pool.query(`DELETE FROM "ActivityCoverage" WHERE "systemId" = ANY($1::int[])`, [[sysA, sysB]]);
});

describe('activity-observations ingest', () => {
  it('stores an observation with the system, the default outcome and the source\'s own words', async () => {
    const result = await uploadDay(DAY1, [events(DAY1, { activityDetail: { FileModified: 2, FileUploaded: 1 } })]);
    expect(result).toMatchObject({ inserted: 1, updated: 0 });
    expect(await rows()).toEqual([{
      principalId: TESSA, actorRef: null, resourceId: INVOICES, activityType: 'Write', outcome: 'Success',
      observationKind: 'Events', periodStart: DAY1, eventCount: 3, activityDetail: { FileModified: 2, FileUploaded: 1 },
    }]);
  });

  it('counts a period once when it is collected twice: same row, latest count', async () => {
    await uploadDay(DAY1, [events(DAY1)]);
    const again = await uploadDay(DAY1, [events(DAY1, { eventCount: 5 })]);
    expect(again).toMatchObject({ inserted: 0, updated: 1, deleted: 0 });
    expect(brief(await rows())).toEqual([`${DAY1} ${TESSA} Write Success 5`]);
  });

  it('keeps a refused attempt beside the success it resembles', async () => {
    await uploadDay(DAY1, [events(DAY1), events(DAY1, { outcome: 'Failure', eventCount: 2 })]);
    expect(brief(await rows())).toEqual([`${DAY1} ${TESSA} Write Failure 2`, `${DAY1} ${TESSA} Write Success 3`]);
  });

  it('replaces one day on a full sync and leaves every other partition alone', async () => {
    await uploadDay(DAY1, [events(DAY1), events(DAY1, { principalId: JOSHUA, eventCount: 1 })]);
    await uploadDay(DAY2, [events(DAY2, { eventCount: 7 })]);
    await upload('activity-observations',
      [{ resourceId: CONTRACTS, activityType: 'Write', observationKind: 'LastKnown', lastObservedAt: DAY1, measuredAt: DAY2 }],
      { scope: { observationKind: 'LastKnown' } });
    await uploadDay(DAY1, [events(DAY1)], { systemId: sysB });

    // Day 1 again, now without Joshua: he goes, and only he.
    const result = await uploadDay(DAY1, [events(DAY1, { eventCount: 4 })]);
    expect(result).toMatchObject({ inserted: 0, updated: 1, deleted: 1 });
    expect(brief(await rows())).toEqual([
      'latest nobody Write Success -',
      `${DAY1} ${TESSA} Write Success 4`,
      `${DAY2} ${TESSA} Write Success 7`,
    ]);
    expect(brief(await rows(sysB))).toEqual([`${DAY1} ${TESSA} Write Success 3`]);
  });

  it('empties a day that the source now reports as empty, and only that day', async () => {
    await uploadDay(DAY1, [events(DAY1)]);
    await uploadDay(DAY2, [events(DAY2)]);
    const result = await uploadDay(DAY1, []);
    expect(result.deleted).toBe(1);
    expect(brief(await rows())).toEqual([`${DAY2} ${TESSA} Write Success 3`]);
  });

  it('keeps rows without an actor and rows without a target through a reconcile that sends them again', async () => {
    const batch = [
      events(DAY1, { principalId: undefined, eventCount: 9 }),                       // resource activity, nobody named
      events(DAY1, { principalId: undefined, actorRef: 'S-1-5-21-1-2-3-1104' }),     // an actor not matched yet
      events(DAY1, { resourceId: undefined, activityType: 'SignIn', eventCount: 1 }), // account activity, no target
    ];
    await uploadDay(DAY1, batch);
    const again = await uploadDay(DAY1, batch);
    expect(again).toMatchObject({ inserted: 0, updated: 3, deleted: 0 });
    expect(brief(await rows())).toEqual([
      `${DAY1} ${TESSA} SignIn Success 1`,
      `${DAY1} nobody Write Success 9`,
      `${DAY1} S-1-5-21-1-2-3-1104 Write Success 3`,
    ]);
  });

  it('never deletes in delta mode', async () => {
    await uploadDay(DAY1, [events(DAY1), events(DAY1, { principalId: JOSHUA })]);
    const result = await uploadDay(DAY1, [events(DAY1, { eventCount: 8 })], { syncMode: 'delta' });
    expect(result).toMatchObject({ updated: 1, deleted: 0 });
    expect((await rows()).length).toBe(2);
  });

  it('ignores an id the sender made up', async () => {
    await uploadDay(DAY1, [events(DAY1, { id: 'cccccccc-0000-0000-0000-0000000000c1' })]);
    await uploadDay(DAY1, [events(DAY1, { id: 'cccccccc-0000-0000-0000-0000000000c2' })]);
    expect((await rows()).length).toBe(1);
  });
});

describe('activity-coverage ingest', () => {
  const coverage = (over = {}) => ({
    resourceId: INVOICES, activityType: 'Read', observationKind: 'Events',
    coveredFrom: DAY1, coveredTo: DAY2, actorsKnown: true, ...over,
  });
  const read = async (systemId = sysA) => (await pool.query(
    `SELECT "resourceId", "activityType", "observationKind", "coveredTo", "actorsKnown", "note"
       FROM "ActivityCoverage" WHERE "systemId" = $1 ORDER BY "activityType", "resourceId" NULLS FIRST`, [systemId])).rows;

  it('keeps one row per resource, type and kind, and moves its window forward', async () => {
    await upload('activity-coverage', [coverage(), coverage({ resourceId: undefined, activityType: 'SignIn', note: 'whole system' })]);
    const later = '2026-12-17T00:00:00.000Z';
    const again = await upload('activity-coverage', [coverage({ coveredTo: later }), coverage({ resourceId: undefined, activityType: 'SignIn', note: 'whole system' })]);
    expect(again).toMatchObject({ inserted: 0, updated: 2, deleted: 0 });
    const stored = await read();
    expect(stored.map(r => [r.activityType, r.resourceId, r.coveredTo.toISOString(), r.note])).toEqual([
      ['Read', INVOICES, later, null],
      ['SignIn', null, DAY2, 'whole system'],
    ]);
  });

  it('drops coverage the source no longer claims, within the kind that was sent', async () => {
    await upload('activity-coverage', [coverage(), coverage({ activityType: 'Write' })], { scope: { observationKind: 'Events' } });
    await upload('activity-coverage', [coverage({ observationKind: 'LastKnown', activityType: 'Write', actorsKnown: false })], { scope: { observationKind: 'LastKnown' } });
    await upload('activity-coverage', [coverage()], { systemId: sysB, scope: { observationKind: 'Events' } });

    const result = await upload('activity-coverage', [coverage()], { scope: { observationKind: 'Events' } });
    expect(result.deleted).toBe(1);
    expect((await read()).map(r => `${r.observationKind} ${r.activityType} ${r.actorsKnown}`)).toEqual(['Events Read true', 'LastKnown Write false']);
    expect((await read(sysB)).length).toBe(1);
  });
});

describe('the constraints of migration 131', () => {
  const insert = (over = {}) => {
    const row = {
      id: 'dddddddd-0000-0000-0000-0000000000d1', systemId: sysA, principalId: TESSA, actorRef: null, resourceId: INVOICES,
      activityType: 'Read', outcome: 'Success', observationKind: 'Events', periodStart: DAY1, lastObservedAt: DAY1, measuredAt: DAY2,
      eventCount: 1, ...over,
    };
    const names = Object.keys(row);
    return pool.query(`INSERT INTO "ActivityObservations" (${names.map(n => `"${n}"`).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
  };

  it('accepts the row the other cases are measured against', async () => {
    await expect(insert()).resolves.toMatchObject({ rowCount: 1 });
  });

  it.each([
    ['an activity type outside the list', { activityType: 'FileModified' }, 'ck_ActivityObservations_type'],
    ['an outcome outside the list', { outcome: 'Denied' }, 'ck_ActivityObservations_outcome'],
    ['a kind outside the list', { observationKind: 'Audit' }, 'ck_ActivityObservations_kind'],
    ['nobody on nothing', { principalId: null, resourceId: null }, 'ck_ActivityObservations_subject'],
    ['counted events without a period', { periodStart: null }, 'ck_ActivityObservations_period'],
    ['a latest-known moment with a period', { observationKind: 'LastKnown' }, 'ck_ActivityObservations_period'],
    ['a negative count', { eventCount: -1 }, 'ck_ActivityObservations_count'],
  ])('refuses %s', async (_name, over, constraint) => {
    await expect(insert(over)).rejects.toMatchObject({ constraint });
  });

  it('refuses coverage that ends before it starts', async () => {
    await expect(pool.query(
      `INSERT INTO "ActivityCoverage" (id, "systemId", "activityType", "observationKind", "coveredFrom", "coveredTo")
       VALUES (gen_random_uuid(), $1, 'Read', 'Events', $3, $2)`, [sysA, DAY1, DAY2])).rejects.toMatchObject({ constraint: 'ck_ActivityCoverage_window' });
  });

  it('takes a system\'s activity away with the system', async () => {
    const gone = (await pool.query(`INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'activity-gone') RETURNING "id"`)).rows[0].id;
    await insert({ systemId: gone });
    await pool.query(`DELETE FROM "Systems" WHERE "id" = $1`, [gone]);
    expect((await pool.query(`SELECT 1 FROM "ActivityObservations" WHERE "systemId" = $1`, [gone])).rowCount).toBe(0);
  });
});

// Migration 132: what holding a permission allows.
describe('enabledActivities on a resource', () => {
  const MODIFY = 'cccccccc-0000-0000-0000-0000000000c1';
  const stored = async () => (await pool.query(`SELECT "enabledActivities" FROM "Resources" WHERE "id" = $1`, [MODIFY])).rows[0]?.enabledActivities;
  const permission = (over = {}) => ({ id: MODIFY, displayName: 'Invoices: Modify', resourceType: 'NtfsPermission', ...over });

  // The refusal cases update this row: without it an UPDATE touches nothing and refuses nothing.
  beforeEach(async () => {
    await upload('resources', [permission()], { syncMode: 'delta' });
    expect((await pool.query(`SELECT 1 FROM "Resources" WHERE "id" = $1`, [MODIFY])).rowCount).toBe(1);
  });
  afterAll(async () => { await pool?.query(`DELETE FROM "Resources" WHERE "id" = $1`, [MODIFY]); });

  it('says nothing unless the crawler does', async () => {
    expect(await stored()).toBeNull();
  });

  it('is stored as the list the crawler sent, and replaced by the next upload', async () => {
    await upload('resources', [permission({ enabledActivities: ['Read', 'Write', 'Delete'] })], { syncMode: 'delta' });
    expect(await stored()).toEqual(['Read', 'Write', 'Delete']);
    await upload('resources', [permission({ enabledActivities: ['Read'] })], { syncMode: 'delta' });
    expect(await stored()).toEqual(['Read']);
  });

  it('keeps an empty list apart from not saying anything', async () => {
    await upload('resources', [permission({ enabledActivities: [] })], { syncMode: 'delta' });
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['a value outside the list', '["Read", "Browse"]'],
    ['a bare string, which containment alone would let through', '"Read"'],
    ['an object', '{"Read": true}'],
  ])('refuses %s, also for a writer that is not the ingest', async (_name, value) => {
    await expect(pool.query(`UPDATE "Resources" SET "enabledActivities" = $2::jsonb WHERE "id" = $1`, [MODIFY, value]))
      .rejects.toMatchObject({ constraint: 'ck_Resources_enabledActivities' });
  });
});
