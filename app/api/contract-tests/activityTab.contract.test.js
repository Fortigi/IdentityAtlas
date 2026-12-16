// Contract test: the Activity tab's queries against real PostgreSQL
// (src/routes/details/activityQueries.js).
//
// What only a database can show:
//   * a share counts what happened in its folders, a folder does not count its
//     sibling, and a row says when part of it comes from below;
//   * events are summed from counted rows only: a latest-known row moves "last
//     seen" but adds no count;
//   * a refusal is counted apart from a use;
//   * a folder inherits its share's coverage, the nearest declaration wins, and
//     another system's coverage never applies;
//   * a cycle in the Contains edges ends;
//   * the timeline's usage events (src/routes/recentChanges/usageEvents.js) are one
//     per observation row, newest first, and a share's carry what happened below.
//
// Isolation on the shared contract DB: two private systems; deleting them in
// afterAll takes their rows along.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';

process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
const { fetchAccountActivity, fetchResourceActivity } = await import('../src/routes/details/activityQueries.js');
const { loadUsageEvents } = await import('../src/routes/recentChanges/usageEvents.js');
const { closePool } = await import('../src/db/connection.js');

let pool;
let sysA;
let sysB;

const TESSA = 'dddddddd-0000-0000-0000-0000000000a1';
const JOSHUA = 'dddddddd-0000-0000-0000-0000000000a2';
const SHARE = 'dddddddd-0000-0000-0000-0000000000b1';
const INVOICES = 'dddddddd-0000-0000-0000-0000000000b2';   // in SHARE
const CONTRACTS = 'dddddddd-0000-0000-0000-0000000000b3';  // in SHARE
const ARCHIVE = 'dddddddd-0000-0000-0000-0000000000b4';    // in INVOICES, and (a cycle) contains SHARE
const OTHER = 'dddddddd-0000-0000-0000-0000000000b5';      // another system
const DAY1 = '2026-12-14T00:00:00.000Z';
const DAY2 = '2026-12-15T00:00:00.000Z';
const MEASURED = '2026-12-16T06:00:00.000Z';

const iso = (v) => (v ? new Date(v).toISOString() : null);

async function observe(over) {
  const o = {
    systemId: sysA, principalId: null, actorRef: null, resourceId: null, activityType: 'Read', outcome: 'Success',
    observationKind: 'Events', periodStart: DAY1, lastObservedAt: DAY1, eventCount: 1, measuredAt: MEASURED, ...over,
  };
  if (o.observationKind === 'LastKnown') { o.periodStart = null; o.eventCount = null; }
  await pool.query(
    `INSERT INTO "ActivityObservations" ("id", "systemId", "principalId", "actorRef", "resourceId", "activityType",
       "outcome", "observationKind", "periodStart", "lastObservedAt", "eventCount", "measuredAt")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [o.systemId, o.principalId, o.actorRef, o.resourceId, o.activityType, o.outcome, o.observationKind,
      o.periodStart, o.lastObservedAt, o.eventCount, o.measuredAt]);
}

async function cover(systemId, resourceId, activityType, coveredFrom, over = {}) {
  await pool.query(
    `INSERT INTO "ActivityCoverage" ("id", "systemId", "resourceId", "activityType", "observationKind", "coveredFrom", "coveredTo", "actorsKnown", "note")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8)`,
    [systemId, resourceId, activityType, over.kind || 'Events', coveredFrom, MEASURED, over.actorsKnown ?? true, over.note ?? null]);
}

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  const make = async (name) => (await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', $1) RETURNING "id"`, [name])).rows[0].id;
  sysA = await make('activity-tab-A');
  sysB = await make('activity-tab-B');

  for (const [id, name] of [[TESSA, 'Tessa'], [JOSHUA, 'Joshua']]) {
    await pool.query(
      `INSERT INTO "Principals" ("id", "systemId", "displayName", "principalType") VALUES ($1, $2, $3, 'User')`, [id, sysA, name]);
  }
  for (const [id, system, name] of [[SHARE, sysA, 'Finance'], [INVOICES, sysA, 'Invoices'], [CONTRACTS, sysA, 'Contracts'],
    [ARCHIVE, sysA, 'Archive'], [OTHER, sysB, 'Elsewhere']]) {
    await pool.query(
      `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType") VALUES ($1, $2, $3, 'Folder')`, [id, system, name]);
  }
  for (const [parent, child] of [[SHARE, INVOICES], [SHARE, CONTRACTS], [INVOICES, ARCHIVE], [ARCHIVE, SHARE]]) {
    await pool.query(
      `INSERT INTO "ResourceRelationships" ("parentResourceId", "childResourceId", "relationshipType", "systemId")
       VALUES ($1, $2, 'Contains', $3)`, [parent, child, sysA]);
  }

  // Tessa reads Invoices on two days (3 + 4), was refused a write there twice,
  // and is the last writer of Contracts (a latest-known moment, no count).
  await observe({ principalId: TESSA, resourceId: INVOICES, eventCount: 3 });
  await observe({ principalId: TESSA, resourceId: INVOICES, periodStart: DAY2, lastObservedAt: DAY2, eventCount: 4 });
  await observe({ principalId: TESSA, resourceId: INVOICES, activityType: 'Write', outcome: 'Failure', eventCount: 2 });
  await observe({ principalId: TESSA, resourceId: CONTRACTS, activityType: 'Write', observationKind: 'LastKnown', lastObservedAt: DAY2 });
  // Joshua reads the Archive; an account the crawler could not match reads the share itself.
  await observe({ principalId: JOSHUA, resourceId: ARCHIVE, eventCount: 5 });
  await observe({ actorRef: 'LAB\\svc-backup', resourceId: SHARE, eventCount: 9 });
  // Tessa signs in to an application: not part of the resource list of her tab.
  await observe({ principalId: TESSA, resourceId: OTHER, activityType: 'SignIn', observationKind: 'LastKnown', systemId: sysB });

  await cover(sysA, SHARE, 'Read', DAY1, { note: 'log was full on 1 day' });
  await cover(sysA, INVOICES, 'Read', DAY2);
  await cover(sysA, null, 'Write', DAY1, { kind: 'LastKnown', actorsKnown: false });
  await cover(sysB, null, 'Delete', DAY1);
});

afterAll(async () => {
  await pool.query(`DELETE FROM "ResourceRelationships" WHERE "systemId" = ANY($1::int[])`, [[sysA, sysB]]);
  await pool.query(`DELETE FROM "Resources" WHERE "systemId" = ANY($1::int[])`, [[sysA, sysB]]);
  await pool.query(`DELETE FROM "Principals" WHERE "systemId" = ANY($1::int[])`, [[sysA, sysB]]);
  await pool.query(`DELETE FROM "Systems" WHERE "id" = ANY($1::int[])`, [[sysA, sysB]]);
  await pool.end();
  await closePool?.();
});

describe('an account\'s activity', () => {
  it('lists each resource and activity type once, counted events summed over the days', async () => {
    const { resources, truncated } = await fetchAccountActivity(TESSA);
    expect(truncated).toBe(false);
    const read = resources.find(r => r.resourceId === INVOICES && r.activityType === 'Read');
    expect(read).toMatchObject({ displayName: 'Invoices', resourceType: 'Folder', systemName: 'activity-tab-A', events: 7, refused: null });
    expect(iso(read.lastSeen)).toBe(DAY2);
    expect(iso(read.countedFrom)).toBe(DAY1);
    expect(iso(read.measuredAt)).toBe(MEASURED);
  });

  it('keeps a refusal apart: no use, no "last seen"', async () => {
    const { resources } = await fetchAccountActivity(TESSA);
    const write = resources.find(r => r.resourceId === INVOICES && r.activityType === 'Write');
    expect(write).toMatchObject({ events: null, refused: 2, lastSeen: null });
    expect(iso(write.lastRefused)).toBe(DAY1);
  });

  it('shows a latest-known moment without inventing a count', async () => {
    const { resources } = await fetchAccountActivity(TESSA);
    const write = resources.find(r => r.resourceId === CONTRACTS);
    expect(write).toMatchObject({ activityType: 'Write', events: null, countedFrom: null });
    expect(iso(write.lastSeen)).toBe(DAY2);
  });

  it('leaves sign-ins out, and is empty for an account nothing was seen of', async () => {
    const { resources } = await fetchAccountActivity(TESSA);
    expect(resources.map(r => r.activityType)).not.toContain('SignIn');
    expect(resources).toHaveLength(3);
    await expect(fetchAccountActivity('dddddddd-0000-0000-0000-0000000000ff')).resolves.toEqual({ resources: [], truncated: false });
  });
});

describe('a resource\'s activity', () => {
  const key = (a) => `${a.displayName || a.actorRef}:${a.activityType}`;

  it('counts what happened in the folders of a share, and ends on a cycle', async () => {
    const { actors } = await fetchResourceActivity(SHARE);
    const byKey = Object.fromEntries(actors.map(a => [key(a), a]));
    expect(Object.keys(byKey).sort()).toEqual(['Joshua:Read', 'LAB\\svc-backup:Read', 'Tessa:Read', 'Tessa:Write']);
    expect(byKey['Tessa:Read']).toMatchObject({ events: 7, below: true, resourceCount: 1, principalType: 'User' });
    expect(byKey['Joshua:Read']).toMatchObject({ events: 5, below: true });
    // Tessa's writes: a refusal in Invoices and a latest-known moment in Contracts.
    expect(byKey['Tessa:Write']).toMatchObject({ events: null, refused: 2, resourceCount: 2 });
    expect(iso(byKey['Tessa:Write'].lastSeen)).toBe(DAY2);
  });

  it('names an account the crawler could not match, on the share itself', async () => {
    const { actors } = await fetchResourceActivity(SHARE);
    const backup = actors.find(a => a.actorRef === 'LAB\\svc-backup');
    expect(backup).toMatchObject({ principalId: null, displayName: null, events: 9 });
  });

  it('does not count a sibling folder', async () => {
    const { actors } = await fetchResourceActivity(CONTRACTS);
    expect(actors.map(key)).toEqual(['Tessa:Write']);
    expect(actors[0].below).toBe(false);
  });
});

describe('a resource\'s coverage', () => {
  const short = (c) => [c.activityType, c.observationKind, c.scope, iso(c.coveredFrom)];

  it('prefers the folder\'s own declaration to its share\'s, and adds the system\'s', async () => {
    const { coverage } = await fetchResourceActivity(INVOICES);
    expect(coverage.map(short)).toEqual([
      ['Read', 'Events', 'resource', DAY2],
      ['Write', 'LastKnown', 'system', DAY1],
    ]);
    expect(coverage[1].actorsKnown).toBe(false);
  });

  it('inherits the share\'s coverage in a folder without its own, with the note', async () => {
    const { coverage } = await fetchResourceActivity(CONTRACTS);
    const read = coverage.find(c => c.activityType === 'Read');
    expect(read).toMatchObject({ scope: 'above', declaredOnId: SHARE, declaredOnName: 'Finance', note: 'log was full on 1 day' });
  });

  it('never applies another system\'s coverage', async () => {
    const mine = await fetchResourceActivity(SHARE);
    expect(mine.coverage.map(c => c.activityType)).not.toContain('Delete');
    const theirs = await fetchResourceActivity(OTHER);
    expect(theirs.coverage.map(short)).toEqual([['Delete', 'Events', 'system', DAY1]]);
  });
});

// The window is wide (three years) on purpose: the fixture dates are fixed.
describe('usage on the timeline', () => {
  const WINDOW = 1095;

  it('gives an account one event per observation, newest first, sign-in included', async () => {
    const events = await loadUsageEvents('user', TESSA, WINDOW);
    expect(events).toHaveLength(5);
    expect(events.map(e => iso(e.at))).toEqual([...events.map(e => iso(e.at))].sort().reverse());
    expect(events.map(e => e.summary).sort()).toEqual([
      'Changed: Contracts', 'Read: Invoices', 'Read: Invoices', 'Refused (changed): Invoices', 'Signed in: Elsewhere',
    ]);
    const counted = events.filter(e => e.summary === 'Read: Invoices').map(e => e.detail).sort();
    expect(counted).toEqual(['3 times in this period.', '4 times in this period.']);
    expect(events.find(e => e.summary === 'Changed: Contracts').detail).toMatch(/latest moment/);
    expect(events.find(e => e.summary.startsWith('Refused'))).toMatchObject({ operation: 'refused', counterpartyId: INVOICES });
  });

  it('gives a share what happened in its folders, marked as further down, and ends on a cycle', async () => {
    const summaries = (await loadUsageEvents('resource', SHARE, WINDOW)).map(e => e.summary).sort();
    expect(summaries).toEqual([
      'Joshua read further down',
      'LAB\\svc-backup read',
      'Tessa changed further down',
      'Tessa read further down',
      'Tessa read further down',
      'Tessa was refused further down (changed)',
    ]);
  });

  it('gives a folder only its own, and links the account', async () => {
    const events = await loadUsageEvents('resource', CONTRACTS, WINDOW);
    expect(events.map(e => e.summary)).toEqual(['Tessa changed']);
    expect(events[0]).toMatchObject({ counterpartyKind: 'user', counterpartyId: TESSA, counterpartyLabel: 'Tessa' });
  });
});
