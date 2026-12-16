// Is a grant used? (docs/architecture/usage-evidence.md, "Used, not used, not measured")
//
// For one account and each permission it holds, one of three answers:
//   used          the account was seen doing something the permission allows, at
//                 the place the permission applies to or below it;
//   notUsed       nothing was seen, and the source would have seen it: the period
//                 it counted events for, with the actor's name, covers the place;
//   notMeasured   nothing was seen and nothing says the source could have seen it.
//
// This is the small, query-time form of usage attribution. It answers per grant,
// from today's access, and does not yet tell which of several grants allowed an
// activity: every grant that could explain it reads as used.
//
// Three rules keep "not used" honest:
//   - only a counted period (observationKind Events) can show absence. A source
//     that keeps the latest moment only ("last modified by") knows the last
//     writer, not that nobody else wrote before;
//   - only coverage that names the actor counts: without a name, activity cannot
//     be laid next to one account's grant;
//   - a refused attempt is not use.
//
// "The place it applies to" is the permission's `targetNodeId`; "below" follows
// Contains edges, as the Activity tab does, but not past a folder that stopped
// inheriting from its parent (the edge carries `propagates = false`): a permission
// set higher up does not reach there, so activity there was not through it.

import * as db from '../db/connection.js';
import { SIGN_IN } from '../lib/signInActivity.js';

export const USED = 'used';
export const NOT_USED = 'notUsed';
export const NOT_MEASURED = 'notMeasured';

// How far up "above" reaches; the bound is what ends a cycle in the data.
export const MAX_DEPTH = 12;

/**
 * SQL condition: a Contains edge (aliased as given) that permissions inherit across.
 * The crawlers put `propagates = false` on the edge to a place that broke inheritance.
 */
export const inheritsAcross = (alias) => `COALESCE((${alias}."extendedAttributes" ->> 'propagates')::boolean, TRUE)`;

/**
 * SQL condition: a coverage row (aliased as given) that can show absence. Only a
 * counted period that names the actor can; see the rules above.
 */
export const absenceCoverage = (alias) => `${alias}."observationKind" = 'Events' AND ${alias}."actorsKnown" IS TRUE`;

/**
 * SQL: per permission the account holds and per activity type it allows, what was
 * seen and what was covered. $1 = the principal id.
 *
 * It walks UP from the few resources the account was seen on, not down from every
 * place a permission applies to: a share-wide permission has thousands of folders
 * below it, an account a handful of observations.
 */
export function grantUsageSql() {
  return `
    WITH RECURSIVE grants AS (
      SELECT DISTINCT r.id, tn.id AS target, tn."systemId", r."enabledActivities"
        FROM "ResourceAssignments" ra
        JOIN "Resources" r ON r.id = ra."resourceId" AND r."deletedAt" IS NULL
        JOIN "Resources" tn ON tn.id::text = r."targetNodeId"
       WHERE ra."principalId" = $1::uuid AND ra."deletedAt" IS NULL
         AND jsonb_typeof(r."enabledActivities") = 'array'
         AND jsonb_array_length(r."enabledActivities") > 0
    ),
    allowed AS (
      SELECT g.id, g.target, t.type
        FROM grants g, jsonb_array_elements_text(g."enabledActivities") AS t(type)
    ),
    obs AS (
      SELECT ao."resourceId", ao."activityType", ao."observationKind", ao."lastObservedAt", ao."eventCount"
        FROM "ActivityObservations" ao
       WHERE ao."principalId" = $1::uuid AND ao."resourceId" IS NOT NULL
         AND ao."outcome" = 'Success' AND ao."activityType" <> '${SIGN_IN}'
    ),
    up(start, id, depth) AS (
      SELECT DISTINCT o."resourceId", o."resourceId", 0 FROM obs o
      UNION
      SELECT u.start, rr."parentResourceId", u.depth + 1
        FROM up u
        JOIN "ResourceRelationships" rr ON rr."childResourceId" = u.id AND rr."relationshipType" = 'Contains'
       WHERE u.depth < ${MAX_DEPTH} AND ${inheritsAcross('rr')}
    ),
    reach AS (SELECT DISTINCT start, id FROM up),
    seen AS (
      SELECT rc.id AS node, o."activityType",
             MAX(o."lastObservedAt") AS "lastSeen",
             (SUM(o."eventCount") FILTER (WHERE o."observationKind" = 'Events'))::int AS events
        FROM reach rc
        JOIN obs o ON o."resourceId" = rc.start
       GROUP BY rc.id, o."activityType"
    ),
    targets AS (SELECT DISTINCT target, "systemId" FROM grants),
    above(target, id, depth) AS (
      SELECT t.target, t.target, 0 FROM targets t
      UNION
      SELECT a.target, rr."parentResourceId", a.depth + 1
        FROM above a
        JOIN "ResourceRelationships" rr ON rr."childResourceId" = a.id AND rr."relationshipType" = 'Contains'
       WHERE a.depth < ${MAX_DEPTH}
    ),
    declared AS (
      SELECT a.target, ac."activityType", ac."coveredFrom", MIN(a.depth) AS depth
        FROM above a
        JOIN "ActivityCoverage" ac ON ac."resourceId" = a.id
       WHERE ${absenceCoverage('ac')}
       GROUP BY a.target, ac."activityType", ac."coveredFrom"
      UNION ALL
      SELECT t.target, ac."activityType", ac."coveredFrom", ${MAX_DEPTH + 1}
        FROM targets t
        JOIN "ActivityCoverage" ac ON ac."resourceId" IS NULL AND ac."systemId" = t."systemId"
       WHERE ${absenceCoverage('ac')}
    ),
    cov AS (
      SELECT DISTINCT ON (d.target, d."activityType") d.target, d."activityType", d."coveredFrom"
        FROM declared d
       ORDER BY d.target, d."activityType", d.depth, d."coveredFrom"
    )
    SELECT al.id AS "grantId", al.type AS "activityType", s."lastSeen", s.events, c."coveredFrom"
      FROM allowed al
      LEFT JOIN seen s ON s.node = al.target AND s."activityType" = al.type
      LEFT JOIN cov c ON c.target = al.target AND c."activityType" = al.type
     ORDER BY al.id, al.type`;
}

const time = (v) => new Date(v).getTime();
const iso = (v) => new Date(v).toISOString();
const latest = (values) => iso(Math.max(...values.map(time)));

/**
 * The answer for one grant, from its rows of grantUsageSql() (one per activity type
 * it allows).
 *
 * @returns {{status: string, lastSeen: string|null, events: number|null,
 *   usedTypes: string[], idleTypes: string[], since: string|null, unmeasuredTypes: string[]}}
 *   usedTypes        what the account was seen doing;
 *   idleTypes        what the grant allows, was measured, and was not seen;
 *   since            the day from which that absence holds for ALL idle types (the
 *                    latest start among them);
 *   unmeasuredTypes  what the grant allows that no source could have seen;
 *   events           how often, where counted; null when only a latest moment is known.
 */
export function grantVerdict(rows) {
  const used = rows.filter(r => r.lastSeen);
  const idle = rows.filter(r => !r.lastSeen && r.coveredFrom);
  const unmeasured = rows.filter(r => !r.lastSeen && !r.coveredFrom);
  const counted = used.filter(r => r.events !== null && r.events !== undefined);
  const types = (list) => list.map(r => r.activityType);
  let status = NOT_MEASURED;
  if (used.length) status = USED;
  else if (idle.length) status = NOT_USED;
  return {
    status,
    lastSeen: used.length ? latest(used.map(r => r.lastSeen)) : null,
    events: counted.length ? counted.reduce((sum, r) => sum + Number(r.events), 0) : null,
    usedTypes: types(used),
    idleTypes: types(idle),
    since: idle.length ? latest(idle.map(r => r.coveredFrom)) : null,
    unmeasuredTypes: types(unmeasured),
  };
}

/** Rows of grantUsageSql() → Map of grant resource id → its answer. */
export function grantVerdicts(rows) {
  const byGrant = new Map();
  for (const row of rows) {
    if (!byGrant.has(row.grantId)) byGrant.set(row.grantId, []);
    byGrant.get(row.grantId).push(row);
  }
  return new Map([...byGrant].map(([id, list]) => [id, grantVerdict(list)]));
}

/**
 * Whether each permission the account holds is used: Map of grant resource id →
 * answer. A resource that is no permission with a place and a list of allowed
 * activities (a group, a role) is not in the map: there is nothing to say about it.
 */
export async function loadGrantUsage(principalId) {
  const r = await db.query(grantUsageSql(), [principalId]);
  return grantVerdicts(r.rows);
}
