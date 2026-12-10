// Contract test — "is anybody still using this saved matrix?" against the real
// migration-125 schema.
//
// The unit tests for routes/matrix/savedFilters.js mock the DB, so they prove
// nothing about these statements. This runs the exact SQL the route emits
// (imported from savedFilterUsage.js, not paraphrased): the upsert that records
// an open, and the list aggregate that reads the analysts' opens and the share
// recipients' accesses back as one answer.

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'crypto';
import { USAGE_COLUMNS, USAGE_JOIN, RECORD_OPEN_SQL } from '../src/routes/matrix/savedFilterUsage.js';

let pool;

// Every row this file writes is named under this prefix so cleanup can be
// surgical: SavedMatrixFilters is org-wide and shared with other suites.
const PREFIX = 'ctrOpens';

const LIST_SQL = `
  SELECT f.id,${USAGE_COLUMNS}
    FROM "SavedMatrixFilters" f${USAGE_JOIN}
   WHERE f.id = $1`;

async function savedMatrix(name) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO "SavedMatrixFilters" (id, "name", "filter") VALUES ($1, $2, '{}'::jsonb)`,
    [id, `${PREFIX} ${name}`],
  );
  return id;
}

async function usageOf(id) {
  const { rows } = await pool.query(LIST_SQL, [id]);
  return rows[0];
}

async function cleanup() {
  await pool.query(
    `DELETE FROM "MatrixShares" WHERE "savedFilterId" IN (SELECT id FROM "SavedMatrixFilters" WHERE "name" LIKE $1) OR "name" LIKE $1`,
    [`${PREFIX}%`],
  );
  await pool.query(`DELETE FROM "SavedMatrixFilters" WHERE "name" LIKE $1`, [`${PREFIX}%`]);
}

beforeAll(() => { pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL }); });
afterAll(async () => { await cleanup(); await pool.end(); });
beforeEach(cleanup);

describe('recording an open', () => {
  it('writes one row per matrix and person, and counts up on a repeat', async () => {
    const id = await savedMatrix('repeat');
    const first = await pool.query(RECORD_OPEN_SQL, [id, 'anna@example.com']);
    expect(first.rowCount).toBe(1);
    expect(first.rows[0].openCount).toBe(1);

    const second = await pool.query(RECORD_OPEN_SQL, [id, 'anna@example.com']);
    expect(second.rows[0].openCount).toBe(2);
    await pool.query(RECORD_OPEN_SQL, [id, 'wim@example.com']);

    const { rows } = await pool.query(
      `SELECT "userKey", "openCount" FROM "SavedMatrixOpens" WHERE "savedFilterId" = $1 ORDER BY "userKey"`, [id],
    );
    expect(rows).toEqual([
      { userKey: 'anna@example.com', openCount: 2 },
      { userKey: 'wim@example.com', openCount: 1 },
    ]);
  });

  it('writes nothing, and returns no row, for a matrix that does not exist', async () => {
    const ghost = randomUUID();
    const r = await pool.query(RECORD_OPEN_SQL, [ghost, 'anna@example.com']);
    expect(r.rowCount).toBe(0);
    const { rows } = await pool.query(`SELECT 1 FROM "SavedMatrixOpens" WHERE "savedFilterId" = $1`, [ghost]);
    expect(rows).toEqual([]);
  });

  it('is not a change to the matrix: no history event, updatedAt untouched', async () => {
    const id = await savedMatrix('untouched');
    const before = await pool.query(`SELECT "updatedAt" FROM "SavedMatrixFilters" WHERE id = $1`, [id]);
    const eventsBefore = await pool.query(
      `SELECT COUNT(*)::int AS n FROM "_history" WHERE "tableName" = 'SavedMatrixFilters' AND "rowId" = $1`, [id],
    );
    await pool.query(RECORD_OPEN_SQL, [id, 'anna@example.com']);
    const after = await pool.query(`SELECT "updatedAt" FROM "SavedMatrixFilters" WHERE id = $1`, [id]);
    const eventsAfter = await pool.query(
      `SELECT COUNT(*)::int AS n FROM "_history" WHERE "tableName" = 'SavedMatrixFilters' AND "rowId" = $1`, [id],
    );
    expect(after.rows[0].updatedAt).toEqual(before.rows[0].updatedAt);
    expect(eventsAfter.rows[0].n).toBe(eventsBefore.rows[0].n);
  });

  it('goes with its matrix when the matrix is deleted', async () => {
    const id = await savedMatrix('deleted');
    await pool.query(RECORD_OPEN_SQL, [id, 'anna@example.com']);
    await pool.query(`DELETE FROM "SavedMatrixFilters" WHERE id = $1`, [id]);
    const { rows } = await pool.query(`SELECT 1 FROM "SavedMatrixOpens" WHERE "savedFilterId" = $1`, [id]);
    expect(rows).toEqual([]);
  });
});

describe('the saved-matrix list usage columns', () => {
  it('reads nothing but zeroes for a matrix nobody has opened', async () => {
    const id = await savedMatrix('unopened');
    expect(await usageOf(id)).toEqual({ id, lastOpenedAt: null, lastOpenedBy: null, openCount: 0, openerCount: 0 });
  });

  it('names the most recent opener and adds up everybody\'s opens', async () => {
    const id = await savedMatrix('two people');
    await pool.query(RECORD_OPEN_SQL, [id, 'anna@example.com']);
    await pool.query(RECORD_OPEN_SQL, [id, 'anna@example.com']);
    await pool.query(RECORD_OPEN_SQL, [id, 'wim@example.com']);
    // Anna opened it twice but Wim more recently: the timestamps are set apart
    // by hand so "most recent" cannot fall out of insertion order or the count.
    await pool.query(
      `UPDATE "SavedMatrixOpens" SET "lastOpenedAt" = '2026-03-01T10:00:00Z' WHERE "savedFilterId" = $1 AND "userKey" = 'anna@example.com'`, [id],
    );
    await pool.query(
      `UPDATE "SavedMatrixOpens" SET "lastOpenedAt" = '2026-05-01T10:00:00Z' WHERE "savedFilterId" = $1 AND "userKey" = 'wim@example.com'`, [id],
    );
    const usage = await usageOf(id);
    expect(usage.lastOpenedBy).toBe('wim@example.com');
    expect(usage.lastOpenedAt.toISOString()).toBe('2026-05-01T10:00:00.000Z');
    expect(usage.openCount).toBe(3);
    expect(usage.openerCount).toBe(2);
  });

  it('counts a share recipient opening the link as use of the matrix, without naming them', async () => {
    const id = await savedMatrix('shared');
    const other = await savedMatrix('other');
    await pool.query(RECORD_OPEN_SQL, [id, 'anna@example.com']);
    await pool.query(
      `UPDATE "SavedMatrixOpens" SET "lastOpenedAt" = '2026-03-01T10:00:00Z' WHERE "savedFilterId" = $1`, [id],
    );
    const shareId = randomUUID();
    await pool.query(
      `INSERT INTO "MatrixShares" (id, "name", "filter", "savedFilterId") VALUES ($1, $2, '{}'::jsonb, $3)`,
      [shareId, `${PREFIX} share`, id],
    );
    await pool.query(
      `INSERT INTO "MatrixShareAccesses" ("shareId", "userKey", "lastAccessAt", "accessCount")
       VALUES ($1, 'guest@example.com', '2026-06-01T10:00:00Z', 4)`,
      [shareId],
    );
    const usage = await usageOf(id);
    // Who opened a share link is data.share information; this list needs only a
    // read role, so the recipient's open counts but is not named.
    expect(usage.lastOpenedBy).toBeNull();
    expect(usage.lastOpenedAt.toISOString()).toBe('2026-06-01T10:00:00.000Z');
    expect(usage.openCount).toBe(5);
    expect(usage.openerCount).toBe(2);
    // Another matrix does not pick up this one's usage.
    expect((await usageOf(other)).openCount).toBe(0);
  });
});
