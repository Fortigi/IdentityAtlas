// Contract test — "does this saved matrix still work?" against the real
// migration-126 schema and the real matrix filter SQL.
//
// The unit tests stub buildSubqueries and the DB, so they prove nothing about
// what a deleted context or a renamed attribute actually does. This runs the
// whole check (checkSavedMatrices) against PostgreSQL and reads the outcome
// back through the exact list columns the route selects.

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'crypto';

let pool;
let health;

// Every row this file writes carries this marker so cleanup can be surgical.
const PREFIX = 'ctrHealth';

const filterOn = (subject = [], extra = {}) => ({
  rowType: 'principal',
  subject: { include: subject, exclude: [] },
  resource: { include: [], exclude: [] },
  ...extra,
});

async function savedMatrix(name, filter) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO "SavedMatrixFilters" (id, "name", "filter") VALUES ($1, $2, $3)`,
    [id, `${PREFIX} ${name}`, filter],
  );
  return id;
}

async function healthOf(id) {
  const { rows } = await pool.query(
    `SELECT f.id,${health.HEALTH_COLUMNS}
       FROM "SavedMatrixFilters" f${health.HEALTH_JOIN}
      WHERE f.id = $1`, [id],
  );
  return health.withHealth(rows[0]).health;
}

async function cleanup() {
  await pool.query(`DELETE FROM "SavedMatrixFilters" WHERE "name" LIKE $1`, [`${PREFIX}%`]);
}

beforeAll(async () => {
  process.env.USE_SQL = 'true';
  process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
  vi.resetModules();
  health = await import('../src/routes/matrix/savedFilterHealth.js');
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
});
afterAll(async () => {
  await cleanup();
  await pool.end();
  const { closePool } = await import('../src/db/connection.js');
  await closePool();
  // USE_SQL leaks across files in the shared process (see contractApp.js).
  delete process.env.USE_SQL;
});
beforeEach(cleanup);

describe('the saved-matrix check', () => {
  it('leaves a matrix unchecked until it is checked, then vouches for it', async () => {
    const id = await savedMatrix('fresh', filterOn());
    expect((await healthOf(id)).status).toBe('unchecked');

    await health.checkSavedMatrices([id]);
    const after = await healthOf(id);
    expect(after.problems).toEqual([]);
    expect(after.checkedAt).toBeInstanceOf(Date);
    expect(typeof after.subjectCount).toBe('number');
    expect(typeof after.resourceCount).toBe('number');
  });

  it('calls a matrix broken when a context it filters on is gone', async () => {
    const gone = randomUUID();
    const id = await savedMatrix('lost context', filterOn([{ kind: 'context', contextId: gone, includeChildren: true }]));
    await health.checkSavedMatrices([id]);
    const result = await healthOf(id);
    expect(result.status).toBe('broken');
    expect(result.problems).toEqual([`context ${gone} not found — dropped`]);
  });

  it('calls a matrix broken when an attribute it filters on is not a column', async () => {
    const id = await savedMatrix('lost attribute', filterOn([{ kind: 'attribute', field: 'noSuchColumn', values: ['x'] }]));
    await health.checkSavedMatrices([id]);
    expect(await healthOf(id)).toMatchObject({ status: 'broken', problems: ['attribute condition for noSuchColumn dropped'] });
  });

  it('calls a matrix broken when the context it groups by is gone', async () => {
    const id = await savedMatrix('lost rollup', filterOn([], { rollupKind: 'context', rollupContextId: randomUUID() }));
    await health.checkSavedMatrices([id]);
    expect(await healthOf(id)).toMatchObject({ status: 'broken', problems: ['the context it groups by no longer exists'] });
  });

  it('calls a matrix empty when it resolves but matches nobody', async () => {
    const id = await savedMatrix('nobody', filterOn([{ kind: 'attribute', field: 'displayName', values: [`${PREFIX} nobody by this name`] }]));
    await health.checkSavedMatrices([id]);
    expect(await healthOf(id)).toMatchObject({ status: 'empty', problems: [], subjectCount: 0 });
  });

  it('reads a changed matrix as unchecked again, and a re-check restores it', async () => {
    const id = await savedMatrix('changed', filterOn());
    await health.checkSavedMatrices([id]);
    expect((await healthOf(id)).status).not.toBe('unchecked');

    await pool.query(`UPDATE "SavedMatrixFilters" SET "name" = $2, "updatedAt" = now() WHERE id = $1`, [id, `${PREFIX} changed twice`]);
    expect((await healthOf(id)).status).toBe('unchecked');

    await health.checkSavedMatrices([id]);
    expect((await healthOf(id)).status).not.toBe('unchecked');
    // One row per matrix: the re-check replaced the first, it did not add one.
    const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM "SavedMatrixHealth" WHERE "savedFilterId" = $1`, [id]);
    expect(rows[0].n).toBe(1);
  });

  it('checks only the matrices it was asked for', async () => {
    const asked = await savedMatrix('asked', filterOn());
    const other = await savedMatrix('other', filterOn());
    await health.checkSavedMatrices([asked]);
    expect((await healthOf(other)).status).toBe('unchecked');
  });

  it('forgets a check along with its matrix', async () => {
    const id = await savedMatrix('deleted', filterOn());
    await health.checkSavedMatrices([id]);
    await pool.query(`DELETE FROM "SavedMatrixFilters" WHERE id = $1`, [id]);
    const { rows } = await pool.query(`SELECT 1 FROM "SavedMatrixHealth" WHERE "savedFilterId" = $1`, [id]);
    expect(rows).toEqual([]);
  });
});
