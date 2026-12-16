// Sign-in activity for one principal: the query behind GET /api/user/:id/activity.
//
// Reads `ActivityObservations`, not anything Entra-shaped: any crawler posting
// `SignIn` rows to `ingest/activity-observations` shows up here. The account's own
// row carries the newest sign-in moment plus whatever separate timestamps the
// source had, in "activityDetail" (interactive, non-interactive, and for a service
// principal the application-auth and delegated-client variants); the rows with a
// target answer "when did this account last use app X?".
//
// Every timestamp travels with `measuredAt`, because a sign-in time without its
// measurement moment is actively misleading: someone who signed in an hour ago
// reads as untouched for weeks if the last crawl was weeks ago.

import * as db from '../../db/connection.js';
import { isMissingSchema } from '../../db/schemaErrors.js';
import { parseJsonbColumn } from '../../lib/jsonb.js';
import {
  SIGN_IN, SIGN_IN_DETAIL_TIMESTAMPS, appSignInRowWhere, lastSignInRowWhere,
} from '../../lib/signInActivity.js';

// Keys of "activityDetail" that are not a fact to show: where the row came from.
const DETAIL_BOOKKEEPING = new Set(['source']);

/**
 * One account-level sign-in row as the page reads it: the three named timestamps,
 * and everything else the source supplied under `extendedAttributes`.
 *
 * A source that sends no separate timestamps at all still has a last sign-in: the
 * row's own "lastObservedAt".
 */
export function toAggregate(row) {
  const detail = parseJsonbColumn(row.activityDetail) || {};
  const named = Object.fromEntries(SIGN_IN_DETAIL_TIMESTAMPS.map(key => [key, detail[key] ?? null]));
  if (SIGN_IN_DETAIL_TIMESTAMPS.every(key => named[key] === null)) {
    named.lastSignInDateTime = row.lastObservedAt ?? null;
  }
  const extra = Object.entries(detail)
    .filter(([key]) => !SIGN_IN_DETAIL_TIMESTAMPS.includes(key) && !DETAIL_BOOKKEEPING.has(key));
  return {
    activityType: SIGN_IN,
    systemId: row.systemId,
    ...named,
    extendedAttributes: extra.length ? Object.fromEntries(extra) : null,
    measuredAt: row.measuredAt,
  };
}

/**
 * The one line the account's header shows: its newest sign-in and when that was
 * measured, or null when none is recorded (or the tables are not there yet).
 *
 * @returns {Promise<{lastActivityDateTime: Date, measuredAt: Date} | null>}
 */
export async function fetchLastSignIn(principalId) {
  try {
    const r = await db.query(`
      SELECT MAX(ao."lastObservedAt") AS "lastActivityDateTime", MAX(ao."measuredAt") AS "measuredAt"
        FROM "ActivityObservations" ao
       WHERE ao."principalId"::text = $1 AND ${lastSignInRowWhere('ao')}`, [principalId]);
    const row = r.rows[0];
    return row?.lastActivityDateTime ? row : null;
  } catch (err) {
    if (isMissingSchema(err)) return null;
    throw err;
  }
}

/**
 * @returns {Promise<{aggregates: Object[], perApp: Object[]}>} both lists,
 *          empty when the principal has no activity at all: "no activity
 *          recorded" is a normal state, not an error.
 */
export async function fetchPrincipalActivity(principalId) {
  const [aggregate, perApp] = await Promise.all([
    db.query(`
      SELECT ao."systemId", ao."lastObservedAt", ao."activityDetail", ao."measuredAt"
        FROM "ActivityObservations" ao
       WHERE ao."principalId"::text = $1 AND ${lastSignInRowWhere('ao')}
       ORDER BY ao."systemId"`, [principalId]),
    // The target is the app's service principal, which lives in Principals (an SP
    // represents an app in Entra), but it may also be a Resources row for other
    // sources, so both are tried before falling back to the raw id. LEFT JOINs so
    // an app we never crawled still lists its usage. One line per app: a
    // successful and a failed sign-in are separate rows in the table.
    db.query(`
      SELECT ao."resourceId",
             MAX(COALESCE(sp."displayName", r."displayName")) AS "appDisplayName",
             MAX(ao."lastObservedAt") AS "lastSignInDateTime",
             MAX(ao."lastObservedAt") FILTER (WHERE ao."outcome" = 'Success') AS "lastSuccessfulSignInDateTime",
             MAX(ao."lastObservedAt") FILTER (WHERE ao."outcome" = 'Failure') AS "lastFailedSignInDateTime",
             MAX(ao."measuredAt") AS "measuredAt"
        FROM "ActivityObservations" ao
        LEFT JOIN "Principals" sp ON sp.id = ao."resourceId"
        LEFT JOIN "Resources"  r  ON r.id  = ao."resourceId"
       WHERE ao."principalId"::text = $1 AND ${appSignInRowWhere('ao')}
       GROUP BY ao."resourceId"
       ORDER BY MAX(ao."lastObservedAt") DESC`, [principalId]),
  ]);

  return {
    aggregates: aggregate.rows.map(toAggregate),
    perApp: perApp.rows.map(row => ({
      ...row,
      appDisplayName: row.appDisplayName || null,
    })),
  };
}
