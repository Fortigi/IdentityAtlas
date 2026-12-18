// Contract test: migration 133 on real rows, against real PostgreSQL.
//
// The contract database has already run the migration, so the old table is gone.
// This test puts it back inside one transaction, fills it with every row shape a
// crawler ever wrote, runs the migration file again, checks the result and rolls
// everything back. Nothing leaks to the other contract tests.
//
// What only a database can show:
//   * which old row becomes which observation, with which moment;
//   * the id of a copied row is the id the ingest derives for the same account, so
//     the next crawl updates the copied row instead of adding one beside it;
//   * a broken timestamp in the old JSON column does not stop the migration.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
const { normalizeRecords } = await import('../src/ingest/normalization.js');
const { discoverCoreColumns } = await import('../src/routes/ingest/helpers.js');
const { writableCoreColumns } = await import('../src/ingest/systemBoundary.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(__dirname, '..', 'src', 'db', 'migrations');
const migration = readFileSync(join(MIGRATIONS, '133_sign_ins_as_observations.sql'), 'utf8');
const oldTable = readFileSync(join(MIGRATIONS, '017_principal_activity.sql'), 'utf8');

const AGG = '00000000-0000-0000-0000-000000000000';
const USER = 'cccccccc-0000-0000-0000-0000000000c1';
const QUIET = 'cccccccc-0000-0000-0000-0000000000c2';   // row without any timestamp
const APP = 'cccccccc-0000-0000-0000-0000000000c3';     // a service principal
const BOTH = 'cccccccc-0000-0000-0000-0000000000c4';    // user row and service-principal row
const GONE = 'cccccccc-0000-0000-0000-0000000000c5';    // activity of an account that no longer exists
const MEASURED = '2026-12-10T06:00:00.000Z';

let pool;
let client;
let systemId;
let migrated;

const iso = (value) => (value ? new Date(value).toISOString() : null);

async function old(principalId, resourceId, activityType, columns = {}) {
  const names = Object.keys(columns);
  await client.query(
    `INSERT INTO "PrincipalActivity" ("principalId", "resourceId", "activityType", "updatedAt"${names.map(n => `, "${n}"`).join('')})
     VALUES ($1, $2, $3, $4${names.map((_, i) => `, $${i + 5}`).join('')})`,
    [principalId, resourceId, activityType, MEASURED, ...names.map(n => columns[n])]);
}

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  client = await pool.connect();
  await client.query('BEGIN');
  await client.query(oldTable);
  systemId = (await client.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('SignInMigrationTest', 'Sign-in migration test') RETURNING id`)).rows[0].id;
  for (const [id, type] of [[USER, 'User'], [QUIET, 'User'], [APP, 'ServicePrincipal'], [BOTH, 'ServicePrincipal']]) {
    await client.query(
      `INSERT INTO "Principals" (id, "systemId", "displayName", "principalType") VALUES ($1, $2, $3, $4)`,
      [id, systemId, `migration ${type}`, type]);
  }

  await old(USER, AGG, 'SignIn', {
    lastSignInDateTime: '2026-11-01T08:00:00Z',
    lastNonInteractiveSignInDateTime: '2026-12-09T22:00:00Z',
    lastSuccessfulSignInDateTime: '2026-12-01T08:00:00Z',
  });
  await old(QUIET, AGG, 'SignIn');
  await old(APP, AGG, 'ServicePrincipalSignIn', {
    extendedAttributes: JSON.stringify({
      lastApplicationAuthSignInDateTime: '2026-12-08T03:00:00Z',
      lastDelegatedClientSignInDateTime: 'not a moment',
    }),
  });
  await old(BOTH, AGG, 'SignIn', { lastSignInDateTime: '2026-10-01T00:00:00Z' });
  await old(BOTH, AGG, 'ServicePrincipalSignIn', { lastSignInDateTime: '2026-10-05T00:00:00Z' });
  await old(GONE, AGG, 'SignIn', { lastSignInDateTime: '2026-10-01T00:00:00Z' });
  // Sign-ins to an application: both outcomes, failures only, and neither known.
  await old(USER, APP, 'SignInPerApp', {
    lastSignInDateTime: '2026-12-09T10:00:00Z', lastSuccessfulSignInDateTime: '2026-12-07T10:00:00Z',
    lastFailedSignInDateTime: '2026-12-09T10:00:00Z', signInCount: 12,
  });
  await old(QUIET, APP, 'SignInPerApp', {
    lastSignInDateTime: '2026-12-02T10:00:00Z', lastFailedSignInDateTime: '2026-12-02T10:00:00Z', signInCount: 3,
  });
  await old(BOTH, APP, 'SignInPerApp', { lastSignInDateTime: '2026-12-03T10:00:00Z' });

  await client.query(migration);
  migrated = (await client.query(
    `SELECT id, "principalId", "resourceId", "activityType", "outcome", "observationKind",
            "lastObservedAt", "measuredAt", "eventCount", "activityDetail"
       FROM "ActivityObservations" WHERE "systemId" = $1`, [systemId])).rows;
});

afterAll(async () => {
  await client?.query('ROLLBACK');
  client?.release();
  await pool?.end();
});

const own = (principalId) => migrated.filter(r => r.principalId === principalId && r.resourceId === null);
const toApp = (principalId) => migrated.filter(r => r.principalId === principalId && r.resourceId === APP)
  .map(r => [r.outcome, iso(r.lastObservedAt)]).sort();

describe('migration 133: the account\'s own sign-in', () => {
  it('becomes one row whose moment is the newest timestamp, with the separate ones kept by name', () => {
    const rows = own(USER);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect([row.activityType, row.outcome, row.observationKind]).toEqual(['SignIn', 'Success', 'LastKnown']);
    expect(iso(row.lastObservedAt)).toBe('2026-12-09T22:00:00.000Z');
    expect(iso(row.measuredAt)).toBe(MEASURED);
    expect(row.activityDetail.source).toBe('signInActivity');
    expect(iso(row.activityDetail.lastSignInDateTime)).toBe('2026-11-01T08:00:00.000Z');
    expect(iso(row.activityDetail.lastNonInteractiveSignInDateTime)).toBe('2026-12-09T22:00:00.000Z');
    expect(iso(row.activityDetail.lastSuccessfulSignInDateTime)).toBe('2026-12-01T08:00:00.000Z');
  });

  it('counts a service principal\'s application sign-in, and survives a timestamp that is none', () => {
    const [row] = own(APP);
    expect(iso(row.lastObservedAt)).toBe('2026-12-08T03:00:00.000Z');
    expect(row.activityDetail).toEqual({
      source: 'servicePrincipalSignInActivities',
      lastApplicationAuthSignInDateTime: '2026-12-08T03:00:00Z',
      lastDelegatedClientSignInDateTime: 'not a moment',
    });
  });

  it('folds a user row and a service-principal row of one account into the newer one', () => {
    const rows = own(BOTH);
    expect(rows).toHaveLength(1);
    expect(iso(rows[0].lastObservedAt)).toBe('2026-10-05T00:00:00.000Z');
    expect(rows[0].activityDetail.source).toBe('servicePrincipalSignInActivities');
  });

  it('carries no row for an account without any timestamp, nor for one that no longer exists', () => {
    expect(own(QUIET)).toEqual([]);
    expect(migrated.filter(r => r.principalId === GONE)).toEqual([]);
  });

  it('gets the id the ingest derives, so the next crawl lands on the copied row', async () => {
    const columns = writableCoreColumns(await discoverCoreColumns('ActivityObservations'));
    const [fromCrawler] = normalizeRecords([{
      principalId: USER, activityType: 'SignIn', observationKind: 'LastKnown',
      lastObservedAt: '2026-12-16T00:00:00Z', measuredAt: '2026-12-16T06:00:00Z',
    }], columns, { systemId });
    expect(own(USER)[0].id).toBe(fromCrawler.id);
  });
});

describe('migration 133: sign-ins to an application', () => {
  it('splits one old row into the last successful and the last failed sign-in', () => {
    expect(toApp(USER)).toEqual([
      ['Failure', '2026-12-09T10:00:00.000Z'],
      ['Success', '2026-12-07T10:00:00.000Z'],
    ]);
  });

  it('makes no successful sign-in out of failures only', () => {
    expect(toApp(QUIET)).toEqual([['Failure', '2026-12-02T10:00:00.000Z']]);
  });

  it('reads a row that knows neither outcome as a sign-in', () => {
    expect(toApp(BOTH)).toEqual([['Success', '2026-12-03T10:00:00.000Z']]);
  });

  it('carries no count: the old one was a total over a moving window', () => {
    expect(migrated.every(r => r.eventCount === null)).toBe(true);
  });

  it('gets the id the ingest derives, per outcome', async () => {
    const columns = writableCoreColumns(await discoverCoreColumns('ActivityObservations'));
    const [failure] = normalizeRecords([{
      principalId: USER, resourceId: APP, activityType: 'SignIn', outcome: 'Failure', observationKind: 'LastKnown',
      lastObservedAt: '2026-12-16T00:00:00Z', measuredAt: '2026-12-16T06:00:00Z',
    }], columns, { systemId });
    const copied = migrated.find(r => r.principalId === USER && r.resourceId === APP && r.outcome === 'Failure');
    expect(copied.id).toBe(failure.id);
  });
});

describe('migration 133: the old table', () => {
  it('is gone', async () => {
    const r = await client.query(`SELECT to_regclass('"PrincipalActivity"') AS t`);
    expect(r.rows[0].t).toBeNull();
  });
});
