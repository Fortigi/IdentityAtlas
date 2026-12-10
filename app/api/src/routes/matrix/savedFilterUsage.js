// "Is anybody still using this saved matrix?" — the SQL behind that answer.
//
// Two sources, read as one: SavedMatrixOpens (migration 125), written when an
// analyst opens a saved matrix, and MatrixShareAccesses (062), written when a
// share recipient opens the link to one. A matrix that only its recipients
// look at is in use, and must not read as abandoned in the list.
//
// Kept apart from savedFilters.js so the contract test can run these exact
// statements against real PostgreSQL.

// LATERAL join for the saved-matrix list; expects the matrix row as `f`.
//
//   lastOpenedAt / lastOpenedBy — the most recent open, and whose it was
//   openCount                   — opens in total
//   openerCount                 — distinct people behind them
//
// All NULL / 0 for a matrix nobody has opened since tracking began.
export const USAGE_COLUMNS = `
             op."lastOpenedAt", op."lastOpenedBy",
             COALESCE(op."openCount", 0)::int AS "openCount",
             COALESCE(op."openerCount", 0)::int AS "openerCount"`;

export const USAGE_JOIN = `
        LEFT JOIN LATERAL (
          SELECT MAX(u."at") AS "lastOpenedAt",
                 (ARRAY_AGG(u."userKey" ORDER BY u."at" DESC))[1] AS "lastOpenedBy",
                 SUM(u."n") AS "openCount",
                 COUNT(DISTINCT u."userKey") AS "openerCount"
            FROM (
              SELECT o."userKey", o."lastOpenedAt" AS "at", o."openCount" AS "n"
                FROM "SavedMatrixOpens" o
               WHERE o."savedFilterId" = f.id
              UNION ALL
              SELECT a."userKey", a."lastAccessAt" AS "at", a."accessCount" AS "n"
                FROM "MatrixShareAccesses" a
                JOIN "MatrixShares" s ON s.id = a."shareId"
               WHERE s."savedFilterId" = f.id
            ) u
        ) op ON TRUE`;

// Record one open of saved matrix $1 by actor $2. Returns no row when the
// matrix does not exist (the SELECT finds nothing to insert), which is how the
// route tells a stale id from a recorded open without a second round trip.
export const RECORD_OPEN_SQL = `
  INSERT INTO "SavedMatrixOpens" ("savedFilterId", "userKey", "openCount")
  SELECT f.id, $2::text, 1 FROM "SavedMatrixFilters" f WHERE f.id = $1
  ON CONFLICT ("savedFilterId", "userKey") DO UPDATE
    SET "lastOpenedAt" = now(),
        "openCount"    = "SavedMatrixOpens"."openCount" + 1
  RETURNING "lastOpenedAt", "openCount"`;
