// What the Activity tab of an account and of a resource reads
// (docs/architecture/usage-evidence.md).
//
// Both tabs read one table, `ActivityObservations`, from opposite ends:
//   - an account's tab:  what this account did, per resource and activity type;
//   - a resource's tab:  who was active on it, per account and activity type,
//                        and what the source was able to see there (coverage).
//
// A row of the answer is one counterpart and one activity type. It never adds rows
// of different kinds together: the count comes from counted events only, the "last
// seen" moment from every kind. A refused attempt is kept apart from a successful
// one: being refused is evidence that someone tried, not that access was used.
//
// A resource's tab also counts what happened BELOW it. Usage lands on the deepest
// resource the crawler knows (a folder, a list); a share or site would otherwise
// look unused while everything in it is busy. "Below" follows `Contains` edges,
// which is how the file share and SharePoint crawlers nest what they read.

import * as db from '../../db/connection.js';
import { SIGN_IN } from '../../lib/signInActivity.js';

/** Most rows one tab shows. One more is fetched to know whether there were more. */
export const ACTIVITY_ROW_LIMIT = 500;

// How far "below" and "above" reach. A file tree is rarely deeper; the bound is
// what keeps a cycle in the data from running forever.
const MAX_DEPTH = 12;

// The aggregate columns both tabs share, over observation rows aliased `ao`.
const MEASURES = `
       MAX(ao."lastObservedAt") FILTER (WHERE ao."outcome" = 'Success') AS "lastSeen",
       MAX(ao."lastObservedAt") FILTER (WHERE ao."outcome" = 'Failure') AS "lastRefused",
       (SUM(ao."eventCount") FILTER (WHERE ao."observationKind" = 'Events' AND ao."outcome" = 'Success'))::int AS "events",
       (SUM(ao."eventCount") FILTER (WHERE ao."observationKind" = 'Events' AND ao."outcome" = 'Failure'))::int AS "refused",
       MIN(ao."periodStart") FILTER (WHERE ao."observationKind" = 'Events') AS "countedFrom",
       MAX(ao."measuredAt") AS "measuredAt"`;

// Newest first; a counterpart that was only ever refused sorts on that moment.
const NEWEST_FIRST = `GREATEST(MAX(ao."lastObservedAt") FILTER (WHERE ao."outcome" = 'Success'),
                MAX(ao."lastObservedAt") FILTER (WHERE ao."outcome" = 'Failure')) DESC`;

/**
 * SQL: what one account did on resources. $1 = the principal id, $2 = the row limit.
 *
 * Sign-ins are left out: the account's own sign-in and its sign-ins to applications
 * are the top of the same tab, read by userActivity.js.
 */
export function accountActivitySql() {
  return `
    SELECT ao."resourceId", ao."activityType",
           MAX(r."displayName") AS "displayName", MAX(r."resourceType") AS "resourceType",
           MAX(s."displayName") AS "systemName",${MEASURES}
      FROM "ActivityObservations" ao
      LEFT JOIN "Resources" r ON r.id = ao."resourceId"
      LEFT JOIN "Systems" s ON s.id = ao."systemId"
     WHERE ao."principalId" = $1::uuid
       AND ao."resourceId" IS NOT NULL
       AND ao."activityType" <> '${SIGN_IN}'
     GROUP BY ao."resourceId", ao."activityType"
     ORDER BY ${NEWEST_FIRST}, MAX(r."displayName"), ao."activityType"
     LIMIT $2`;
}

// The resource itself ($1) and everything it contains, with how deep each one sits.
// Shared with the timeline (routes/recentChanges/usageEvents.js).
// UNION (not UNION ALL) drops a resource reached twice at the same depth; the depth
// bound stops a cycle.
export const BELOW_SCOPE = `
    below(id, depth) AS (
      SELECT $1::uuid, 0
      UNION
      SELECT rr."childResourceId", b.depth + 1
        FROM below b
        JOIN "ResourceRelationships" rr ON rr."parentResourceId" = b.id AND rr."relationshipType" = 'Contains'
       WHERE b.depth < ${MAX_DEPTH}
    ),
    scope AS (SELECT id, MIN(depth) AS depth FROM below GROUP BY id)`;

/**
 * SQL: who was active on one resource and on what it contains. $1 = the resource
 * id, $2 = the row limit.
 *
 * One row per actor and activity type. The actor is an account when the crawler
 * matched one, else the name the source logged ("actorRef"), else nobody: a "last
 * modified" moment without a "modified by". `"below"` says that at least part of
 * the row comes from a resource further down.
 */
export function resourceActivitySql() {
  return `
    WITH RECURSIVE ${BELOW_SCOPE}
    SELECT ao."principalId", ao."actorRef", ao."activityType",
           MAX(p."displayName") AS "displayName", MAX(p."principalType") AS "principalType",
           BOOL_OR(sc.depth > 0) AS "below",
           (COUNT(DISTINCT ao."resourceId"))::int AS "resourceCount",${MEASURES}
      FROM scope sc
      JOIN "ActivityObservations" ao ON ao."resourceId" = sc.id
      LEFT JOIN "Principals" p ON p.id = ao."principalId"
     GROUP BY ao."principalId", ao."actorRef", ao."activityType"
     ORDER BY ${NEWEST_FIRST}, MAX(p."displayName"), ao."actorRef", ao."activityType"
     LIMIT $2`;
}

/**
 * SQL: what a source was able to see on one resource. $1 = the resource id.
 *
 * Coverage declared on the resource itself, on anything that contains it (a share's
 * coverage holds for its folders), or for its whole system. Nearest first.
 */
export function resourceCoverageSql() {
  return `
    WITH RECURSIVE above(id, depth) AS (
      SELECT $1::uuid, 0
      UNION
      SELECT rr."parentResourceId", a.depth + 1
        FROM above a
        JOIN "ResourceRelationships" rr ON rr."childResourceId" = a.id AND rr."relationshipType" = 'Contains'
       WHERE a.depth < ${MAX_DEPTH}
    ),
    scope AS (SELECT id, MIN(depth) AS depth FROM above GROUP BY id)
    SELECT ac."activityType", ac."observationKind", ac."coveredFrom", ac."coveredTo",
           ac."actorsKnown", ac."note", ac."resourceId" AS "declaredOnId",
           r."displayName" AS "declaredOnName", sc.depth
      FROM "ActivityCoverage" ac
      LEFT JOIN scope sc ON sc.id = ac."resourceId"
      LEFT JOIN "Resources" r ON r.id = ac."resourceId"
     WHERE sc.id IS NOT NULL
        OR (ac."resourceId" IS NULL
            AND ac."systemId" = (SELECT own."systemId" FROM "Resources" own WHERE own.id = $1::uuid))
     ORDER BY ac."activityType", sc.depth NULLS LAST, ac."observationKind"`;
}

/** Where a coverage row was declared, seen from the resource the tab is about. */
export function coverageScope(row) {
  if (row.declaredOnId === null || row.declaredOnId === undefined) return 'system';
  return Number(row.depth) === 0 ? 'resource' : 'above';
}

/**
 * The nearest coverage per activity type and kind: a declaration on the resource
 * itself wins over one further up, which wins over the system's.
 *
 * @param {object[]} rows  rows of resourceCoverageSql(), nearest first per type
 */
export function nearestCoverage(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = `${row.activityType}|${row.observationKind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      activityType: row.activityType,
      observationKind: row.observationKind,
      coveredFrom: row.coveredFrom,
      coveredTo: row.coveredTo,
      actorsKnown: row.actorsKnown,
      note: row.note || null,
      scope: coverageScope(row),
      declaredOnId: row.declaredOnId ?? null,
      declaredOnName: row.declaredOnName || null,
    });
  }
  return out;
}

// Cut a fetched page back to the limit, and say whether there was more.
function page(rows) {
  return { rows: rows.slice(0, ACTIVITY_ROW_LIMIT), truncated: rows.length > ACTIVITY_ROW_LIMIT };
}

/**
 * @returns {Promise<{resources: object[], truncated: boolean}>} what the account
 *          did, newest first; empty when nothing was recorded.
 */
export async function fetchAccountActivity(principalId) {
  const r = await db.query(accountActivitySql(), [principalId, ACTIVITY_ROW_LIMIT + 1]);
  const { rows, truncated } = page(r.rows);
  return { resources: rows, truncated };
}

/**
 * @returns {Promise<{actors: object[], coverage: object[], truncated: boolean}>}
 *          who was active on the resource and below it, and what was measured.
 */
export async function fetchResourceActivity(resourceId) {
  const [actors, coverage] = await Promise.all([
    db.query(resourceActivitySql(), [resourceId, ACTIVITY_ROW_LIMIT + 1]),
    db.query(resourceCoverageSql(), [resourceId]),
  ]);
  const { rows, truncated } = page(actors.rows);
  return { actors: rows, coverage: nearestCoverage(coverage.rows), truncated };
}
