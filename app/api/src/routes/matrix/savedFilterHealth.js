// "Does this saved matrix still work?" — the check, its storage and how the
// list reads the outcome.
//
// A saved matrix is a stored question about data that keeps changing. Two
// things go wrong with one, and they call for different remedies:
//
//   broken — something it refers to is gone: a context it filters or groups
//            on, or an attribute it reads. The matrix silently drops that
//            condition and shows something other than what was saved.
//   empty  — everything resolves, but it matches no subjects or no resources.
//
// The check does not re-implement the matrix: it runs the filter through the
// same buildSubqueries the grid uses and takes the warnings that produces, so
// what the list calls broken is exactly what the matrix itself would report.
//
// Results are stored (migration 126) rather than computed when the list loads:
// a deployment holds saved matrices by the hundred and each check costs a
// couple of COUNTs over the whole scope.

import * as db from '../../db/connection.js';
import { UUID_RE } from '../../matrix/filterSql.js';
import { createParams } from '../../db/sqlParams.js';
import {
  parseFilter, buildSubqueries, subjectScopeClauses, resourceScopeWhere, runCount,
} from './shared.js';

export const HEALTH = Object.freeze({ OK: 'ok', BROKEN: 'broken', EMPTY: 'empty', UNCHECKED: 'unchecked' });

// Columns + join for the saved-matrix list; expects the matrix row as `f`.
// `healthCurrent` is false once the matrix was changed after its last check.
export const HEALTH_COLUMNS = `
             h."checkedAt" AS "healthCheckedAt", h."problems" AS "healthProblems",
             h."subjectCount" AS "healthSubjectCount", h."resourceCount" AS "healthResourceCount",
             (h."matrixUpdatedAt" IS NOT DISTINCT FROM f."updatedAt") AS "healthCurrent"`;

export const HEALTH_JOIN = `
        LEFT JOIN "SavedMatrixHealth" h ON h."savedFilterId" = f.id`;

// The matrices to check. `updatedAt` travels as text so it can be handed back
// to the upsert unrounded — see the migration on why that matters.
export const SELECT_FOR_CHECK_SQL = `
  SELECT f.id, f."filter", f."updatedAt"::text AS "updatedAt"
    FROM "SavedMatrixFilters" f
   WHERE $1::uuid[] IS NULL OR f.id = ANY($1::uuid[])
   ORDER BY f.id`;

// Store one check. The matrix may have been deleted while it was being
// checked; the SELECT then inserts nothing instead of failing on the FK.
export const STORE_CHECK_SQL = `
  INSERT INTO "SavedMatrixHealth"
         ("savedFilterId", "checkedAt", "matrixUpdatedAt", "subjectCount", "resourceCount", "problems")
  SELECT f.id, now(), $2::timestamptz, $3::int, $4::int, $5::jsonb
    FROM "SavedMatrixFilters" f WHERE f.id = $1
  ON CONFLICT ("savedFilterId") DO UPDATE
    SET "checkedAt"       = EXCLUDED."checkedAt",
        "matrixUpdatedAt" = EXCLUDED."matrixUpdatedAt",
        "subjectCount"    = EXCLUDED."subjectCount",
        "resourceCount"   = EXCLUDED."resourceCount",
        "problems"        = EXCLUDED."problems"`;

export const EXISTING_CONTEXTS_SQL = `SELECT id FROM "Contexts" WHERE id = ANY($1::uuid[])`;

// ─── Reading: the list ──────────────────────────────────────────────────────

// Past this many subject × resource cells a matrix is not opened on its own
// (the default matrix the Matrix tab would open on arrival). The grid
// virtualizes rows but draws every column, so a large matrix hangs the browser
// before the tab shows anything — and then the list to pick another matrix
// never appears either (#1859). Measured on a demo instance: ~1,900 × ~1,900
// (3.6M) opened fine; 4,956 × 5,386 (26.7M) hung. The matrix can still be
// opened from the list, deliberately.
export const MAX_AUTO_OPEN_CELLS = 10_000_000;

export function isTooLargeToOpen(subjectCount, resourceCount) {
  if (!Number.isFinite(subjectCount) || !Number.isFinite(resourceCount)) return false;
  return subjectCount * resourceCount > MAX_AUTO_OPEN_CELLS;
}

// Turn the joined health columns of one list row into the `health` object the
// UI renders, and take the raw columns off the row.
//
// Order matters: a broken matrix that also matches nothing is BROKEN — fixing
// the reference is the remedy, and the empty result is only its consequence.
export function withHealth(row) {
  const {
    healthCheckedAt, healthProblems, healthSubjectCount, healthResourceCount, healthCurrent, ...rest
  } = row;
  if (!healthCheckedAt || healthCurrent !== true) {
    return {
      ...rest,
      health: { status: HEALTH.UNCHECKED, problems: [], subjectCount: null, resourceCount: null, checkedAt: null, tooLargeToOpen: false },
    };
  }
  const problems = Array.isArray(healthProblems) ? healthProblems : [];
  const base = {
    problems, subjectCount: healthSubjectCount, resourceCount: healthResourceCount, checkedAt: healthCheckedAt,
    tooLargeToOpen: isTooLargeToOpen(healthSubjectCount, healthResourceCount),
  };
  if (problems.length > 0) return { ...rest, health: { status: HEALTH.BROKEN, ...base } };
  if (healthSubjectCount === 0 || healthResourceCount === 0) return { ...rest, health: { status: HEALTH.EMPTY, ...base } };
  return { ...rest, health: { status: HEALTH.OK, ...base } };
}

// ─── Checking ───────────────────────────────────────────────────────────────

// The contexts the matrix's LAYOUT hangs on, beyond the ones it filters on
// (those are covered by the filter warnings): the tree it rolls people up by,
// and the tree it sorts them by.
function layoutContexts(filter) {
  const refs = [];
  if (filter.rollupKind === 'context' && filter.rollupContextId) {
    refs.push({ id: filter.rollupContextId, problem: 'the context it groups by no longer exists' });
  }
  if (filter.sortHierarchy) {
    refs.push({ id: filter.sortHierarchy.contextId, problem: 'the context it sorts by no longer exists' });
  }
  return refs;
}

async function layoutProblems(filter) {
  const refs = layoutContexts(filter);
  if (refs.length === 0) return [];
  const ids = refs.map(r => r.id).filter(id => UUID_RE.test(id));
  const found = ids.length
    ? new Set((await db.query(EXISTING_CONTEXTS_SQL, [ids])).rows.map(r => r.id))
    : new Set();
  return refs.filter(r => !found.has(r.id)).map(r => r.problem);
}

// Check one stored filter. Returns { problems, subjectCount, resourceCount }.
export async function inspectSavedMatrix(storedFilter) {
  const filter = parseFilter({ filter: storedFilter });
  if (!filter) return { problems: ['the saved definition cannot be read'], subjectCount: null, resourceCount: null };

  const built = await buildSubqueries(filter);
  const problems = [...built.warnings, ...(await layoutProblems(filter))];

  const pool = await db.getPool();
  const sp = createParams();
  const subj = subjectScopeClauses(filter.rowType, built.subject(sp.bind).sql);
  const rp = createParams();
  const resourceSql = built.resource(rp.bind).sql;
  const [subjectCount, resourceCount] = await Promise.all([
    runCount(pool, 'saved-matrix-health-subjects', null,
      `SELECT COUNT(*)::int AS c FROM "${subj.subjectTable}"${subj.where}`, sp.params),
    runCount(pool, 'saved-matrix-health-resources', null,
      `SELECT COUNT(*)::int AS c FROM "Resources"${resourceScopeWhere(resourceSql)}`, rp.params),
  ]);
  return { problems, subjectCount, resourceCount };
}

// Check saved matrices and store the outcome: all of them, or just `ids`.
// One at a time — this runs behind a crawl or a save and must not compete with
// people using the app. A matrix whose check itself fails is stored as broken:
// a filter that cannot be counted will not render either.
export async function checkSavedMatrices(ids = null) {
  const { rows } = await db.query(SELECT_FOR_CHECK_SQL, [ids]);
  const summary = { checked: 0, broken: 0, empty: 0 };
  for (const row of rows) {
    let result;
    try {
      result = await inspectSavedMatrix(row.filter);
    } catch (err) {
      console.error(`[saved-matrix-health] check of ${row.id} failed:`, err.message);
      result = { problems: ['it could not be checked, and will probably not load'], subjectCount: null, resourceCount: null };
    }
    await db.query(STORE_CHECK_SQL, [
      row.id, row.updatedAt, result.subjectCount, result.resourceCount, JSON.stringify(result.problems),
    ]);
    summary.checked += 1;
    if (result.problems.length > 0) summary.broken += 1;
    else if (result.subjectCount === 0 || result.resourceCount === 0) summary.empty += 1;
  }
  return summary;
}

// Fire-and-forget check of one matrix, right after it was saved or changed.
// The save has already succeeded; a failed check must never turn it into an
// error, it just leaves the matrix "not checked" until the next one.
export function checkSavedMatrixSoon(id) {
  checkSavedMatrices([id]).catch(err => console.error('[saved-matrix-health] check after save failed:', err.message));
}
