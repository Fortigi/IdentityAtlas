// Contract test: "is this grant used?" against real PostgreSQL
// (src/usage/grantUsage.js).
//
// What only a database can show:
//   * activity in a folder counts for a permission set on the share above it, but
//     not in a folder that stopped inheriting; a cycle in the Contains edges ends;
//   * activity the permission does not allow does not make it used;
//   * a refusal is not use, and another account's activity is not this account's;
//   * absence counts only inside coverage that counted events and names the actor:
//     a latest-moment declaration and one without names leave it "not measured";
//   * the nearest coverage wins over the share's and the system's;
//   * a deny (allows nothing), a permission without a place, and a removed grant
//     get no answer at all.
//
// Isolation on the shared contract DB: two private systems, removed in afterAll.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';

process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
const { loadGrantUsage } = await import('../src/usage/grantUsage.js');
const { closePool } = await import('../src/db/connection.js');

let pool;
let sysA;
let sysB;

const TESSA = 'eeeeeeee-0000-0000-0000-0000000000a1';
const JOSHUA = 'eeeeeeee-0000-0000-0000-0000000000a2';
const SHARE = 'eeeeeeee-0000-0000-0000-0000000000b1';
const INVOICES = 'eeeeeeee-0000-0000-0000-0000000000b2';   // in SHARE
const CONTRACTS = 'eeeeeeee-0000-0000-0000-0000000000b3';  // in SHARE
const ARCHIVE = 'eeeeeeee-0000-0000-0000-0000000000b4';    // in INVOICES, and (a cycle) contains SHARE
const ELSEWHERE = 'eeeeeeee-0000-0000-0000-0000000000b5';  // another system, nothing measured
const SEALED = 'eeeeeeee-0000-0000-0000-0000000000b6';     // in SHARE, inheritance broken
const P_SHARE = 'eeeeeeee-0000-0000-0000-0000000000c1';      // Read Write Delete Execute @ SHARE
const P_CONTRACTS = 'eeeeeeee-0000-0000-0000-0000000000c2';  // Read @ CONTRACTS
const P_ELSEWHERE = 'eeeeeeee-0000-0000-0000-0000000000c3';  // Read @ ELSEWHERE
const P_DENY = 'eeeeeeee-0000-0000-0000-0000000000c4';       // allows nothing @ SHARE
const P_NOPLACE = 'eeeeeeee-0000-0000-0000-0000000000c5';    // Read, no place
const P_REMOVED = 'eeeeeeee-0000-0000-0000-0000000000c6';    // Read @ INVOICES, grant removed
const DAY1 = '2026-12-01T00:00:00.000Z';
const DAY2 = '2026-12-10T00:00:00.000Z';
const READ_AT = '2026-12-14T10:00:00.000Z';
const WRITE_AT = '2026-12-15T08:00:00.000Z';

async function resource(id, systemId, name, type, extra = {}) {
  await pool.query(
    `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType", "extendedAttributes", "enabledActivities")
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, systemId, name, type, extra.target ? JSON.stringify({ targetNodeId: extra.target }) : null,
      extra.allows ? JSON.stringify(extra.allows) : null]);
}

async function hold(principalId, resourceId, systemId, deleted = false) {
  await pool.query(
    `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "principalType", "systemId", "deletedAt")
     VALUES ($1, $2, 'Direct', 'User', $3, $4)`, [resourceId, principalId, systemId, deleted ? new Date() : null]);
}

async function observe(over) {
  const o = {
    systemId: sysA, principalId: TESSA, resourceId: null, activityType: 'Read', outcome: 'Success',
    observationKind: 'Events', periodStart: DAY2, lastObservedAt: READ_AT, eventCount: 1, ...over,
  };
  if (o.observationKind === 'LastKnown') { o.periodStart = null; o.eventCount = null; }
  await pool.query(
    `INSERT INTO "ActivityObservations" ("id", "systemId", "principalId", "resourceId", "activityType", "outcome",
       "observationKind", "periodStart", "lastObservedAt", "eventCount", "measuredAt")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, now())`,
    [o.systemId, o.principalId, o.resourceId, o.activityType, o.outcome, o.observationKind, o.periodStart, o.lastObservedAt, o.eventCount]);
}

async function cover(systemId, resourceId, activityType, coveredFrom, over = {}) {
  await pool.query(
    `INSERT INTO "ActivityCoverage" ("id", "systemId", "resourceId", "activityType", "observationKind", "coveredFrom", "coveredTo", "actorsKnown")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, now(), $6)`,
    [systemId, resourceId, activityType, over.kind || 'Events', coveredFrom, over.actorsKnown ?? true]);
}

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  const make = async (name) => (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', $1) RETURNING "id"`, [name])).rows[0].id;
  sysA = await make('grant-usage-A');
  sysB = await make('grant-usage-B');

  for (const [id, name] of [[TESSA, 'Tessa'], [JOSHUA, 'Joshua']]) {
    await pool.query(
      `INSERT INTO "Principals" ("id", "systemId", "displayName", "principalType") VALUES ($1, $2, $3, 'User')`, [id, sysA, name]);
  }
  await resource(SHARE, sysA, 'Finance', 'FileShare');
  await resource(INVOICES, sysA, 'Invoices', 'Folder');
  await resource(CONTRACTS, sysA, 'Contracts', 'Folder');
  await resource(ARCHIVE, sysA, 'Archive', 'Folder');
  await resource(ELSEWHERE, sysB, 'Elsewhere', 'Folder');
  await resource(SEALED, sysA, 'Sealed', 'Folder');
  await pool.query(
    `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId", "extendedAttributes")
     VALUES ($1, $2, 'Contains', $3, '{"propagates": false}')`, [SHARE, SEALED, sysA]);
  for (const [parent, child] of [[SHARE, INVOICES], [SHARE, CONTRACTS], [INVOICES, ARCHIVE], [ARCHIVE, SHARE]]) {
    await pool.query(
      `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId")
       VALUES ($1, $2, 'Contains', $3)`, [parent, child, sysA]);
  }
  await resource(P_SHARE, sysA, 'Modify @ Finance', 'NtfsPermission', { target: SHARE, allows: ['Read', 'Write', 'Delete', 'Execute'] });
  await resource(P_CONTRACTS, sysA, 'Read @ Contracts', 'NtfsPermission', { target: CONTRACTS, allows: ['Read'] });
  await resource(P_ELSEWHERE, sysB, 'Read @ Elsewhere', 'NtfsPermission', { target: ELSEWHERE, allows: ['Read'] });
  await resource(P_DENY, sysA, 'Deny @ Finance', 'NtfsPermission', { target: SHARE, allows: [] });
  await resource(P_NOPLACE, sysA, 'Read, nowhere', 'NtfsPermission', { allows: ['Read'] });
  await resource(P_REMOVED, sysA, 'Read @ Invoices', 'NtfsPermission', { target: INVOICES, allows: ['Read'] });

  for (const p of [P_SHARE, P_CONTRACTS, P_DENY, P_NOPLACE]) await hold(TESSA, p, sysA);
  await hold(TESSA, P_ELSEWHERE, sysB);
  await hold(TESSA, P_REMOVED, sysA, true);
  await hold(JOSHUA, P_SHARE, sysA);

  // Tessa reads in the Archive, two levels below the share (3 counted), is the last
  // writer of Contracts (a latest moment, no count), and was refused a delete.
  await observe({ resourceId: ARCHIVE, eventCount: 3 });
  await observe({ resourceId: CONTRACTS, activityType: 'Write', observationKind: 'LastKnown', lastObservedAt: WRITE_AT });
  await observe({ resourceId: INVOICES, activityType: 'Delete', outcome: 'Failure' });
  // Joshua reads in the folder that stopped inheriting: not through the share's permission.
  await observe({ principalId: JOSHUA, resourceId: SEALED, eventCount: 5 });

  // The share counts reads, writes and runs with names. Deletes: a latest-moment
  // declaration on the share and a nameless one for the system, neither of which
  // can show absence. Contracts has its own, later, declaration for reads.
  await cover(sysA, SHARE, 'Read', DAY1);
  await cover(sysA, SHARE, 'Write', DAY1);
  await cover(sysA, SHARE, 'Execute', DAY2);
  await cover(sysA, SHARE, 'Delete', DAY1, { kind: 'LastKnown' });
  await cover(sysA, null, 'Delete', DAY1, { actorsKnown: false });
  await cover(sysA, CONTRACTS, 'Read', DAY2);
});

afterAll(async () => {
  const both = [[sysA, sysB]];
  await pool.query(`DELETE FROM "ResourceAssignments" WHERE "systemId" = ANY($1::int[])`, both);
  await pool.query(`DELETE FROM "ResourceRelationships" WHERE "systemId" = ANY($1::int[])`, both);
  await pool.query(`DELETE FROM "Resources" WHERE "systemId" = ANY($1::int[])`, both);
  await pool.query(`DELETE FROM "Principals" WHERE "systemId" = ANY($1::int[])`, both);
  await pool.query(`DELETE FROM "Systems" WHERE "id" = ANY($1::int[])`, both);
  await pool.end();
  await closePool?.();
});

describe('whether a grant is used', () => {
  it('answers only for a live grant of a permission with a place that allows something', async () => {
    const map = await loadGrantUsage(TESSA);
    expect([...map.keys()].sort()).toEqual([P_SHARE, P_CONTRACTS, P_ELSEWHERE].sort());
  });

  it('counts activity below the place, per kind the permission allows, and ends on a cycle', async () => {
    const v = (await loadGrantUsage(TESSA)).get(P_SHARE);
    expect(v).toMatchObject({
      status: 'used', usedTypes: ['Read', 'Write'], events: 3, lastSeen: WRITE_AT,
      idleTypes: ['Execute'], since: DAY2,
    });
  });

  it('leaves a kind unmeasured when only a refusal, a latest-moment or a nameless declaration exists for it', async () => {
    const v = (await loadGrantUsage(TESSA)).get(P_SHARE);
    expect(v.unmeasuredTypes).toEqual(['Delete']);
  });

  it('is not used where the permission does not allow what was done, dated from the nearest coverage', async () => {
    const v = (await loadGrantUsage(TESSA)).get(P_CONTRACTS);
    expect(v).toMatchObject({ status: 'notUsed', usedTypes: [], idleTypes: ['Read'], since: DAY2, lastSeen: null, events: null });
  });

  it('is not measured where no source reports what it can see', async () => {
    expect((await loadGrantUsage(TESSA)).get(P_ELSEWHERE)).toMatchObject({ status: 'notMeasured', unmeasuredTypes: ['Read'] });
  });

  it('does not count one account\'s activity for another holder of the same permission', async () => {
    const v = (await loadGrantUsage(JOSHUA)).get(P_SHARE);
    expect(v).toMatchObject({ status: 'notUsed', usedTypes: [], idleTypes: ['Execute', 'Read', 'Write'], since: DAY2, unmeasuredTypes: ['Delete'] });
  });

  it('does not count activity past an inheritance break for a permission set above it', async () => {
    // Joshua's only activity is in Sealed; the fixture above expects the share's
    // permission unused for him. Here: that the reading itself is on record.
    const r = await pool.query(
      `SELECT "eventCount"::int AS "eventCount" FROM "ActivityObservations" WHERE "principalId" = $1 AND "resourceId" = $2`, [JOSHUA, SEALED]);
    expect(r.rows).toEqual([{ eventCount: 5 }]);
    expect((await loadGrantUsage(JOSHUA)).get(P_SHARE).status).toBe('notUsed');
  });

  it('is empty for an account that holds nothing', async () => {
    expect((await loadGrantUsage('eeeeeeee-0000-0000-0000-0000000000ff')).size).toBe(0);
  });
});
