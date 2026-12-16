// Contract test: "who holds access here and do they use it?" against real
// PostgreSQL (src/usage/holderUsage.js).
//
// What only a database can show:
//   * a place lists the permissions set on it and the ones it inherits, and says
//     where an inherited one is set;
//   * inheritance stops at a Contains edge with propagates=false, and an
//     assignment with propagationScope 'self' does not reach below its place;
//   * use is relative to the place: reading in one folder makes the share's
//     permission used on the share and on that folder, not on its sibling, and
//     what happened past an inheritance break is not use of a permission above it;
//   * only accounts are listed (a group holder, a removed account, a removed
//     grant and a deny are not), once per permission however they hold it;
//   * coverage is the nearest one above the place, crosses an inheritance break
//     (it is about measuring, not about access) and falls back to the system's;
//   * a permission's own page lists its holders only, at its own place;
//   * a cycle in the Contains edges ends.
//
// Isolation on the shared contract DB: one private system, removed in afterAll.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';

process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
const { fetchHolderUsage } = await import('../src/usage/holderUsage.js');
const { closePool } = await import('../src/db/connection.js');

let pool;
let sys;

const id = (n) => `eeeeeeee-0001-0000-0000-${String(n).padStart(12, '0')}`;
const TESSA = id(1);
const JOSHUA = id(2);
const GONE = id(3);          // a removed account
const GROUP = id(4);         // a group: a resource, not an account
const SHARE = id(10);
const INVOICES = id(11);     // in SHARE
const ARCHIVE = id(12);      // in INVOICES
const CONTRACTS = id(13);    // in SHARE
const PAYROLL = id(14);      // in SHARE, inheritance broken
const LOOP_A = id(15);       // contains LOOP_B, which contains LOOP_A
const LOOP_B = id(16);
const P_SHARE = id(20);      // Read Write @ SHARE
const P_SELF = id(21);       // Read @ SHARE, held "this folder only"
const P_DENY = id(22);       // allows nothing @ SHARE
const P_CONTRACTS = id(23);  // Read @ CONTRACTS
const P_PAYROLL = id(24);    // Read Administer @ PAYROLL
const P_LOOP = id(25);       // Read @ LOOP_A
const DAY1 = '2026-12-01T00:00:00.000Z';
const DAY2 = '2026-12-10T00:00:00.000Z';
const DAY3 = '2026-12-12T00:00:00.000Z';
const READ_AT = '2026-12-14T10:00:00.000Z';
const WRITE_AT = '2026-12-15T08:00:00.000Z';

async function resource(rid, name, type, extra = {}) {
  await pool.query(
    `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType", "extendedAttributes", "enabledActivities")
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [rid, sys, name, type, extra.target ? JSON.stringify({ targetNodeId: extra.target }) : null,
      extra.allows ? JSON.stringify(extra.allows) : null]);
}

async function contains(parent, child, propagates) {
  await pool.query(
    `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId", "extendedAttributes")
     VALUES ($1, $2, 'Contains', $3, $4)`,
    [parent, child, sys, propagates === undefined ? null : JSON.stringify({ propagates })]);
}

async function hold(principalId, resourceId, over = {}) {
  await pool.query(
    `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "principalType", "systemId", "propagationScope", "deletedAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [resourceId, principalId, over.type || 'Direct', over.principalType || 'User', sys, over.scope || 'selfAndDescendants', over.deleted ? new Date() : null]);
}

async function observe(over) {
  const o = {
    principalId: TESSA, activityType: 'Read', outcome: 'Success',
    observationKind: 'Events', periodStart: DAY2, lastObservedAt: READ_AT, eventCount: 1, ...over,
  };
  if (o.observationKind === 'LastKnown') { o.periodStart = null; o.eventCount = null; }
  await pool.query(
    `INSERT INTO "ActivityObservations" ("id", "systemId", "principalId", "resourceId", "activityType", "outcome",
       "observationKind", "periodStart", "lastObservedAt", "eventCount", "measuredAt")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, now())`,
    [sys, o.principalId, o.resourceId, o.activityType, o.outcome, o.observationKind, o.periodStart, o.lastObservedAt, o.eventCount]);
}

async function cover(resourceId, activityType, coveredFrom, over = {}) {
  await pool.query(
    `INSERT INTO "ActivityCoverage" ("id", "systemId", "resourceId", "activityType", "observationKind", "coveredFrom", "coveredTo", "actorsKnown")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, now(), $6)`,
    [sys, resourceId, activityType, over.kind || 'Events', coveredFrom, over.actorsKnown ?? true]);
}

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  sys = (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'holder-usage') RETURNING "id"`)).rows[0].id;

  for (const [pid, name, deleted] of [[TESSA, 'Tessa'], [JOSHUA, 'Joshua'], [GONE, 'Gone', true]]) {
    await pool.query(
      `INSERT INTO "Principals" ("id", "systemId", "displayName", "principalType", "deletedAt") VALUES ($1, $2, $3, 'User', $4)`,
      [pid, sys, name, deleted ? new Date() : null]);
  }
  await resource(GROUP, 'FS-Finance', 'Group');
  await resource(SHARE, 'Finance', 'FileShare');
  await resource(INVOICES, 'Invoices', 'Folder');
  await resource(ARCHIVE, 'Archive', 'Folder');
  await resource(CONTRACTS, 'Contracts', 'Folder');
  await resource(PAYROLL, 'Payroll', 'Folder');
  await resource(LOOP_A, 'Loop A', 'Folder');
  await resource(LOOP_B, 'Loop B', 'Folder');
  await contains(SHARE, INVOICES);
  await contains(INVOICES, ARCHIVE, true);
  await contains(SHARE, CONTRACTS);
  await contains(SHARE, PAYROLL, false);
  await contains(LOOP_A, LOOP_B);
  await contains(LOOP_B, LOOP_A);

  await resource(P_SHARE, 'Modify @ Finance', 'NtfsPermission', { target: SHARE, allows: ['Read', 'Write'] });
  await resource(P_SELF, 'List @ Finance', 'NtfsPermission', { target: SHARE, allows: ['Read'] });
  await resource(P_DENY, 'Deny @ Finance', 'NtfsPermission', { target: SHARE, allows: [] });
  await resource(P_CONTRACTS, 'Read @ Contracts', 'NtfsPermission', { target: CONTRACTS, allows: ['Read'] });
  await resource(P_PAYROLL, 'Admin @ Payroll', 'NtfsPermission', { target: PAYROLL, allows: ['Read', 'Administer'] });
  await resource(P_LOOP, 'Read @ Loop A', 'NtfsPermission', { target: LOOP_A, allows: ['Read'] });

  // The share's permission: the group holds it; Tessa directly and through the
  // group, Joshua through the group only; a removed account and a removed grant.
  await hold(GROUP, P_SHARE, { principalType: 'Group' });
  await hold(TESSA, P_SHARE);
  await hold(TESSA, P_SHARE, { type: 'Indirect' });
  await hold(JOSHUA, P_SHARE, { type: 'Indirect' });
  await hold(GONE, P_SHARE);
  await hold(JOSHUA, P_SELF, { scope: 'self' });
  await hold(TESSA, P_DENY);
  await hold(JOSHUA, P_CONTRACTS);
  await hold(TESSA, P_CONTRACTS, { deleted: true });
  await hold(JOSHUA, P_PAYROLL);
  await hold(TESSA, P_PAYROLL);
  await hold(TESSA, P_LOOP);

  // Tessa reads in the Archive (4 counted) and was the last writer of Contracts.
  // Joshua was refused in Invoices and reads in Payroll.
  await observe({ resourceId: ARCHIVE, eventCount: 4 });
  await observe({ resourceId: CONTRACTS, activityType: 'Write', observationKind: 'LastKnown', lastObservedAt: WRITE_AT });
  await observe({ principalId: JOSHUA, resourceId: INVOICES, outcome: 'Failure' });
  await observe({ principalId: JOSHUA, resourceId: PAYROLL, eventCount: 2 });

  // The share counts reads and writes with names from day 1; Contracts counts
  // reads from day 2; the system as a whole counts administering from day 3, and
  // has a nameless declaration for reads that can show no absence.
  await cover(SHARE, 'Read', DAY1);
  await cover(SHARE, 'Write', DAY1);
  await cover(CONTRACTS, 'Read', DAY2);
  await cover(null, 'Administer', DAY3);
  await cover(null, 'Read', DAY3, { actorsKnown: false });
});

afterAll(async () => {
  const one = [sys];
  await pool.query(`DELETE FROM "ResourceAssignments" WHERE "systemId" = $1`, one);
  await pool.query(`DELETE FROM "ResourceRelationships" WHERE "systemId" = $1`, one);
  await pool.query(`DELETE FROM "Resources" WHERE "systemId" = $1`, one);
  await pool.query(`DELETE FROM "Principals" WHERE "systemId" = $1`, one);
  await pool.query(`DELETE FROM "Systems" WHERE "id" = $1`, one);
  await pool.end();
  await closePool?.();
});

const brief = (out) => out.holders.map(h => [h.displayName, h.grantName, h.usage.status]);
const find = (out, name, grantId) => out.holders.find(h => h.displayName === name && h.grantId === grantId);

describe('who holds access at a place and whether they use it', () => {
  it('lists accounts only, once per permission, and leaves out a deny, a removed account and a group', async () => {
    const out = await fetchHolderUsage(SHARE);
    expect(out.place).toEqual({ id: SHARE, displayName: 'Finance', resourceType: 'FileShare' });
    expect(out.forPermission).toBe(false);
    expect(brief(out)).toEqual([
      ['Joshua', 'List @ Finance', 'notUsed'],
      ['Joshua', 'Modify @ Finance', 'notUsed'],
      ['Tessa', 'Modify @ Finance', 'used'],
    ]);
    expect(out.counts).toEqual({ used: 1, notUsed: 2, notMeasured: 0 });
    expect(out.truncated).toBe(false);
  });

  it('says how the permission is held and that it is set on the place itself', async () => {
    const out = await fetchHolderUsage(SHARE);
    expect(find(out, 'Tessa', P_SHARE)).toMatchObject({ principalId: TESSA, direct: true, setOnId: null, setOnName: null, grantType: 'NtfsPermission', principalType: 'User' });
    expect(find(out, 'Joshua', P_SHARE)).toMatchObject({ principalId: JOSHUA, direct: false });
  });

  it('counts what happened below the place; a refusal is not use, and neither is what happened past an inheritance break', async () => {
    const out = await fetchHolderUsage(SHARE);
    expect(find(out, 'Tessa', P_SHARE).usage).toMatchObject({
      status: 'used', usedTypes: ['Read', 'Write'], events: 4, lastSeen: WRITE_AT, idleTypes: [],
    });
    // Joshua was refused in Invoices, and read in Payroll: the share's permission
    // does not reach Payroll, so that reading cannot have been through it.
    expect(find(out, 'Joshua', P_SHARE).usage).toMatchObject({
      status: 'notUsed', usedTypes: [], idleTypes: ['Read', 'Write'], since: DAY1, lastSeen: null, events: null,
    });
  });

  it('lists an inherited permission on a folder with where it is set, but not one held for that folder only', async () => {
    const out = await fetchHolderUsage(INVOICES);
    expect(brief(out)).toEqual([
      ['Joshua', 'Modify @ Finance', 'notUsed'],
      ['Tessa', 'Modify @ Finance', 'used'],
    ]);
    expect(find(out, 'Tessa', P_SHARE)).toMatchObject({ setOnId: SHARE, setOnName: 'Finance', direct: true });
    // Relative to this folder: the reading in its Archive counts, the writing in Contracts does not.
    expect(find(out, 'Tessa', P_SHARE).usage).toMatchObject({
      usedTypes: ['Read'], events: 4, lastSeen: READ_AT, idleTypes: ['Write'], since: DAY1,
    });
  });

  it('is relative to the place: the same permission reads differently on the sibling folder, dated from the nearest coverage', async () => {
    const out = await fetchHolderUsage(CONTRACTS);
    expect(brief(out)).toEqual([
      ['Joshua', 'Modify @ Finance', 'notUsed'],
      ['Joshua', 'Read @ Contracts', 'notUsed'],
      ['Tessa', 'Modify @ Finance', 'used'],
    ]);
    // A latest moment only: no count. Reads are measured here since day 2, not the share's day 1.
    expect(find(out, 'Tessa', P_SHARE).usage).toMatchObject({
      usedTypes: ['Write'], events: null, lastSeen: WRITE_AT, idleTypes: ['Read'], since: DAY2,
    });
    expect(find(out, 'Joshua', P_CONTRACTS)).toMatchObject({ setOnId: null, usage: { since: DAY2, idleTypes: ['Read'] } });
  });

  it('stops inheriting at a break, while coverage still comes from above it and from the system', async () => {
    const out = await fetchHolderUsage(PAYROLL);
    expect(brief(out)).toEqual([
      ['Joshua', 'Admin @ Payroll', 'used'],
      ['Tessa', 'Admin @ Payroll', 'notUsed'],
    ]);
    // Reads: the share's named coverage (day 1), not the system's nameless one.
    // Administering: only the system declares it (day 3).
    expect(find(out, 'Tessa', P_PAYROLL).usage).toMatchObject({ idleTypes: ['Administer', 'Read'], since: DAY3, unmeasuredTypes: [] });
    expect(find(out, 'Joshua', P_PAYROLL).usage).toMatchObject({ usedTypes: ['Read'], events: 2, idleTypes: ['Administer'], since: DAY3 });
  });

  it('lists only its own holders on a permission\'s page, at the place it is set on', async () => {
    const share = await fetchHolderUsage(P_SHARE);
    expect(share.place).toEqual({ id: SHARE, displayName: 'Finance', resourceType: 'FileShare' });
    expect(share.forPermission).toBe(true);
    expect(brief(share)).toEqual([
      ['Joshua', 'Modify @ Finance', 'notUsed'],
      ['Tessa', 'Modify @ Finance', 'used'],
    ]);
    const contracts = await fetchHolderUsage(P_CONTRACTS);
    expect(contracts.place.id).toBe(CONTRACTS);
    expect(brief(contracts)).toEqual([['Joshua', 'Read @ Contracts', 'notUsed']]);
  });

  it('ends on a cycle, and is not measured where no named coverage exists', async () => {
    const out = await fetchHolderUsage(LOOP_B);
    expect(brief(out)).toEqual([['Tessa', 'Read @ Loop A', 'notMeasured']]);
    expect(out.holders[0]).toMatchObject({ setOnId: LOOP_A, setOnName: 'Loop A' });
  });

  it('lists nobody for a resource no permission is set on, and for one that does not exist', async () => {
    expect((await fetchHolderUsage(GROUP)).holders).toEqual([]);
    expect(await fetchHolderUsage(id(999))).toMatchObject({ place: null, holders: [] });
  });
});
