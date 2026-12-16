// Who holds access here, and do they use it?
// (docs/architecture/usage-evidence.md, "Who holds it and does not use it")
//
// The resource side of grantUsage.js. That file answers for one account, per
// permission it holds; this one answers for one PLACE (a share, a folder, a site,
// a list), per account that holds a permission there. It is the list an owner
// decides from: these people can get in, these of them did.
//
// The page it is asked for is either
//   - a place:       every permission that applies there is listed, the ones set
//                    on the place itself and the ones it inherits from above;
//   - a permission:  only that permission, at the place it is set on.
//
// The answer is relative to the place: "used" means the account was seen at this
// place or below it, doing something the permission allows. So a permission set on
// a share reads "used" on the share for somebody who only ever opens one folder,
// and "not used" on every other folder of that share. That is the point: it shows
// where a wide permission could be narrow.
//
// Same three rules for "not used" as grantUsage.js (a counted period that names
// the actor; a refusal is not use), and its answer per grant is built by the same
// function, so the two sides cannot disagree about what a verdict means.
//
// Which permissions reach a place from above follows what the crawlers record:
//   - a Contains edge with `propagates = false` is where inheritance was broken:
//     nothing set above it applies below it. So a permission from above is not
//     listed on such a place, and activity past such a break further down is not
//     counted as use of a permission that does not reach it;
//   - an assignment with `propagationScope = 'self'` applies to the place it is
//     set on only.
// Only accounts are listed. A group that holds a permission is on the permission's
// own page; its members are listed here, because the crawlers store what a member
// holds through a group as that member's own (Indirect) row.

import * as db from '../db/connection.js';
import { SIGN_IN } from '../lib/signInActivity.js';
import { MAX_DEPTH, NOT_MEASURED, NOT_USED, USED, absenceCoverage, grantVerdict, inheritsAcross } from './grantUsage.js';

/** Most holder rows one answer carries. One more is fetched to know whether there were more. */
export const HOLDER_LIMIT = 1000;

// What somebody deciding looks at first: access nobody uses, then access nobody
// can say anything about, then the access that is in use.
const STATUS_ORDER = [NOT_USED, NOT_MEASURED, USED];

export const NO_HOLDER_USAGE = {
  place: null, forPermission: false, holders: [], truncated: false,
  counts: { [USED]: 0, [NOT_USED]: 0, [NOT_MEASURED]: 0 },
};

/**
 * SQL: the resource a page is about and, when it is a permission, the place that
 * permission is set on. $1 = the resource id.
 */
export function viewedSql() {
  return `
    SELECT r.id, r."displayName", r."resourceType",
           tn.id AS "placeId", tn."displayName" AS "placeName", tn."resourceType" AS "placeType"
      FROM "Resources" r
      LEFT JOIN "Resources" tn ON tn.id::text = r."targetNodeId"
     WHERE r.id = $1::uuid`;
}

/**
 * SQL: per account that holds a permission at a place, per permission and per
 * activity type it allows: what was seen at the place or below, and what was
 * covered. $1 = the place, $2 = one permission to keep (null = all that apply),
 * $3 = the most (account, permission) pairs.
 */
export function holderUsageSql() {
  return `
    WITH RECURSIVE below(id, depth) AS (
      SELECT $1::uuid, 0
      UNION
      SELECT rr."childResourceId", b.depth + 1
        FROM below b
        JOIN "ResourceRelationships" rr ON rr."parentResourceId" = b.id AND rr."relationshipType" = 'Contains'
       WHERE b.depth < ${MAX_DEPTH} AND ${inheritsAcross('rr')}
    ),
    scope AS (SELECT DISTINCT id FROM below),
    above(id, depth, inherits) AS (
      SELECT $1::uuid, 0, TRUE
      UNION
      SELECT rr."parentResourceId", a.depth + 1,
             a.inherits AND ${inheritsAcross('rr')}
        FROM above a
        JOIN "ResourceRelationships" rr ON rr."childResourceId" = a.id AND rr."relationshipType" = 'Contains'
       WHERE a.depth < ${MAX_DEPTH}
    ),
    placed AS (SELECT id, MIN(depth) AS depth, bool_or(inherits) AS inherits FROM above GROUP BY id),
    grants AS (
      SELECT r.id, r."displayName", r."resourceType", r."enabledActivities", p.id AS "setOnId", p.depth
        FROM placed p
        JOIN "Resources" r ON r."targetNodeId" = p.id::text AND r."deletedAt" IS NULL
       WHERE p.inherits
         AND jsonb_typeof(r."enabledActivities") = 'array'
         AND jsonb_array_length(r."enabledActivities") > 0
         AND ($2::uuid IS NULL OR r.id = $2::uuid)
    ),
    pairs AS (
      SELECT ra."principalId", g.id AS "grantId", bool_or(ra."assignmentType" = 'Direct') AS direct
        FROM grants g
        JOIN "ResourceAssignments" ra ON ra."resourceId" = g.id AND ra."deletedAt" IS NULL
         AND (g.depth = 0 OR COALESCE(ra."propagationScope", 'selfAndDescendants') <> 'self')
        JOIN "Principals" pr ON pr.id = ra."principalId" AND pr."deletedAt" IS NULL
       GROUP BY ra."principalId", g.id
    ),
    picked AS (SELECT * FROM pairs ORDER BY "principalId", "grantId" LIMIT $3),
    seen AS (
      SELECT ao."principalId", ao."activityType",
             MAX(ao."lastObservedAt") AS "lastSeen",
             (SUM(ao."eventCount") FILTER (WHERE ao."observationKind" = 'Events'))::int AS events
        FROM scope s
        JOIN "ActivityObservations" ao ON ao."resourceId" = s.id
       WHERE ao."principalId" IS NOT NULL
         AND ao."outcome" = 'Success' AND ao."activityType" <> '${SIGN_IN}'
       GROUP BY ao."principalId", ao."activityType"
    ),
    declared AS (
      SELECT ac."activityType", ac."coveredFrom", p.depth
        FROM placed p
        JOIN "ActivityCoverage" ac ON ac."resourceId" = p.id
       WHERE ${absenceCoverage('ac')}
      UNION ALL
      SELECT ac."activityType", ac."coveredFrom", ${MAX_DEPTH + 1}
        FROM "Resources" me
        JOIN "ActivityCoverage" ac ON ac."resourceId" IS NULL AND ac."systemId" = me."systemId"
       WHERE me.id = $1::uuid AND ${absenceCoverage('ac')}
    ),
    cov AS (
      SELECT DISTINCT ON (d."activityType") d."activityType", d."coveredFrom"
        FROM declared d
       ORDER BY d."activityType", d.depth, d."coveredFrom"
    )
    SELECT pk."principalId", pr."displayName", pr."principalType",
           pk."grantId", g."displayName" AS "grantName", g."resourceType" AS "grantType",
           CASE WHEN g.depth > 0 THEN g."setOnId" END AS "setOnId",
           CASE WHEN g.depth > 0 THEN so."displayName" END AS "setOnName",
           pk.direct, t.type AS "activityType", s."lastSeen", s.events, c."coveredFrom"
      FROM picked pk
      JOIN grants g ON g.id = pk."grantId"
      JOIN "Principals" pr ON pr.id = pk."principalId"
      JOIN "Resources" so ON so.id = g."setOnId"
     CROSS JOIN LATERAL jsonb_array_elements_text(g."enabledActivities") AS t(type)
      LEFT JOIN seen s ON s."principalId" = pk."principalId" AND s."activityType" = t.type
      LEFT JOIN cov c ON c."activityType" = t.type
     ORDER BY pk."principalId", pk."grantId", t.type`;
}

const byName = (a, b) => (a.displayName || '').localeCompare(b.displayName || '')
  || (a.grantName || '').localeCompare(b.grantName || '');

/**
 * Rows of holderUsageSql() → one entry per account and permission, the unused
 * first. At most `limit` entries; `truncated` says there were more.
 */
export function holderRows(rows, limit = HOLDER_LIMIT) {
  const pairs = new Map();
  for (const row of rows) {
    const key = `${row.principalId}|${row.grantId}`;
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(row);
  }
  const kept = [...pairs.values()].slice(0, limit);
  const holders = kept.map((list) => {
    const [first] = list;
    return {
      principalId: first.principalId,
      displayName: first.displayName,
      principalType: first.principalType,
      grantId: first.grantId,
      grantName: first.grantName,
      grantType: first.grantType,
      setOnId: first.setOnId ?? null,
      setOnName: first.setOnName ?? null,
      direct: first.direct === true,
      usage: grantVerdict(list),
    };
  });
  holders.sort((a, b) => STATUS_ORDER.indexOf(a.usage.status) - STATUS_ORDER.indexOf(b.usage.status) || byName(a, b));
  const counts = { ...NO_HOLDER_USAGE.counts };
  for (const h of holders) counts[h.usage.status] += 1;
  return { holders, counts, truncated: pairs.size > limit };
}

/**
 * Who holds access at the place a resource page is about, and whether they use it.
 *
 * @returns {{place: {id, displayName, resourceType}|null, forPermission: boolean,
 *   holders: object[], counts: object, truncated: boolean}}
 *   `place` is null for a resource that does not exist; `forPermission` says the
 *   page is one permission (the list is its holders only).
 */
export async function fetchHolderUsage(resourceId) {
  const viewed = (await db.query(viewedSql(), [resourceId])).rows[0];
  if (!viewed) return NO_HOLDER_USAGE;
  const forPermission = Boolean(viewed.placeId);
  const place = forPermission
    ? { id: viewed.placeId, displayName: viewed.placeName, resourceType: viewed.placeType }
    : { id: viewed.id, displayName: viewed.displayName, resourceType: viewed.resourceType };
  const r = await db.query(holderUsageSql(), [place.id, forPermission ? viewed.id : null, HOLDER_LIMIT + 1]);
  return { place, forPermission, ...holderRows(r.rows) };
}
