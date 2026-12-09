// Grants a group holds, handed down to the people in the group (#1785).
//
// A source that grants a role to a GROUP stores one row: the group holds it.
// Azure RM does this for every role assigned to a group, and so do the CSV and
// SQL connectors. The people in the group hold that role too, through the group,
// but nothing stored says so, and the matrix reads stored rows only
// (docs/architecture/matrix.md). The Entra crawler works around this for its own
// app roles and group nesting by writing an Indirect row per member itself;
// every other source would have needed its own copy of that code.
//
// This is the one copy. After every ingest (routes/ingest/matrixViews.js,
// before the matrix views are rebuilt) it computes, in SQL:
//
//   holders  — groups (GROUP_RESOURCE_TYPES, live) that hold a live Direct grant;
//   members  — every account in a holder, through Direct memberships at any
//              depth (a group in a group in the holder counts);
//   desired  — one Indirect row per (resource, account), the holding groups
//              recorded as extendedAttributes.viaGroupIds.
//
// and makes the derived rows in ResourceAssignments ("derived" = true,
// migration 123) equal to `desired`: inserts what is missing, rewrites what
// changed, deletes what no longer follows. Rows a source sent are never touched.
//
// Rules, each a decision rather than an accident:
//   * Only Direct edges count, for the grant and every membership hop. An
//     Eligible membership or grant is not access today, so nothing derived from
//     it is either. Derived and Indirect rows are never followed: the Entra
//     crawler's flattened nesting would otherwise be counted twice.
//   * An account that already holds the resource Direct or Indirect in a row a
//     source sent gets no derived row. That is what keeps the Entra crawler's
//     own app-role and nesting rows from being doubled, and leaves its existing
//     group rows looking exactly as they did.
//   * governed: true when the grant or any membership on the way is governed —
//     access that reaches a person through a governed group is governed
//     (decision 2026-11-23). One row per (resource, account) either way.
//   * effect / propagationScope are copied from the grant, so the
//     effective-access engine folds a group's Azure role down the scope tree
//     for each member (matrix/inheritedAccess.js skips group holders; their
//     members are holders of their own now). A deny anywhere wins.
//   * Nothing is invented: a group the directory does not know (deleted in
//     Entra, role still in Azure) is not a holder, so its grant stays visible
//     as the group's own row with nobody derived under it.
//   * Bounded: if `desired` would exceed maxRows the run changes nothing and
//     says so (the last good derivation stays). The very first run on an
//     install records no per-row history, like a system's initial load.

import * as db from '../db/connection.js';
import { GROUP_RESOURCE_TYPES } from '../effectiveAccess/engine.js';

export const DEFAULT_MAX_DERIVED_ROWS = 20_000_000;

/** The cap from the environment, or the default. Pure. */
export function maxDerivedRows(env = process.env) {
  const n = Number.parseInt(env.GROUP_GRANT_EXPANSION_MAX_ROWS ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_DERIVED_ROWS;
}

// A live, source-sent Direct row (grant or membership), aliased `a`.
const LIVE_DIRECT = (a) =>
  `${a}."assignmentType" = 'Direct' AND ${a}."deletedAt" IS NULL AND NOT ${a}."derived" AND ${a}."principalId" IS NOT NULL`;

// $1 = GROUP_RESOURCE_TYPES
export const HOLDERS_SQL = `
  CREATE TEMP TABLE _gge_holders ON COMMIT DROP AS
  SELECT DISTINCT ra."principalId" AS gid
    FROM "ResourceAssignments" ra
    JOIN "Resources" g ON g.id = ra."principalId" AND g."resourceType" = ANY($1) AND g."deletedAt" IS NULL
   WHERE ${LIVE_DIRECT('ra')}`;

// Transitive members of each holder. UNION (not UNION ALL) drops repeated
// (holder, member, governed) triples, which is what ends a membership cycle.
// $1 = GROUP_RESOURCE_TYPES
export const MEMBERS_SQL = `
  CREATE TEMP TABLE _gge_members ON COMMIT DROP AS
  WITH RECURSIVE c(holder, member, governed) AS (
    SELECT m."resourceId", m."principalId", m."governed"
      FROM "ResourceAssignments" m
      JOIN _gge_holders h ON h.gid = m."resourceId"
     WHERE ${LIVE_DIRECT('m')}
    UNION
    SELECT c.holder, m."principalId", c.governed OR m."governed"
      FROM c
      JOIN "Resources" sub ON sub.id = c.member AND sub."resourceType" = ANY($1) AND sub."deletedAt" IS NULL
      JOIN "ResourceAssignments" m ON m."resourceId" = c.member
     WHERE ${LIVE_DIRECT('m')}
  )
  SELECT holder, member, bool_or(governed) AS governed FROM c GROUP BY holder, member`;

// One row per (resource, account). Accounts only: a nested group is a member
// for the walk, never a holder of a derived row itself.
export const DESIRED_SQL = `
  CREATE TEMP TABLE _gge_desired ON COMMIT DROP AS
  SELECT d.* FROM (
    SELECT g."resourceId",
           c.member                                     AS "principalId",
           p."principalType",
           COALESCE(r."systemId", min(g."systemId"))    AS "systemId",
           r."resourceType",
           bool_or(g."governed" OR c.governed)          AS governed,
           CASE WHEN bool_or(g."effect" = 'deny') THEN 'deny' ELSE min(g."effect") END AS effect,
           min(g."propagationScope")                    AS "propagationScope",
           jsonb_build_object('viaGroupIds', to_jsonb(array_agg(DISTINCT g."principalId"::text ORDER BY g."principalId"::text))) AS "extendedAttributes"
      FROM "ResourceAssignments" g
      JOIN _gge_members c ON c.holder = g."principalId"
      JOIN "Principals" p ON p.id = c.member AND p."deletedAt" IS NULL
      JOIN "Resources" r ON r.id = g."resourceId" AND r."deletedAt" IS NULL
     WHERE ${LIVE_DIRECT('g')}
     GROUP BY g."resourceId", c.member, p."principalType", r."systemId", r."resourceType"
  ) d
  WHERE NOT EXISTS (
    SELECT 1 FROM "ResourceAssignments" x
     WHERE x."resourceId" = d."resourceId" AND x."principalId" = d."principalId"
       AND x."assignmentType" IN ('Direct', 'Indirect') AND NOT x."derived" AND x."deletedAt" IS NULL)`;

export const COUNT_DESIRED_SQL = 'SELECT count(*)::bigint AS n FROM _gge_desired';
export const HAS_DERIVED_SQL = 'SELECT EXISTS (SELECT 1 FROM "ResourceAssignments" WHERE "derived") AS any';

// Derived rows that no longer follow — including one whose governed flag flipped
// (governed is part of the key, so that is a delete plus an insert).
export const DELETE_STALE_SQL = `
  DELETE FROM "ResourceAssignments" t
   WHERE t."derived"
     AND NOT EXISTS (SELECT 1 FROM _gge_desired d
                      WHERE d."resourceId" = t."resourceId" AND d."principalId" = t."principalId"
                        AND t."assignmentType" = 'Indirect' AND d.governed = t."governed")`;

const PAYLOAD = ['principalType', 'systemId', 'resourceType', 'effect', 'propagationScope', 'extendedAttributes'];

export const UPDATE_CHANGED_SQL = `
  UPDATE "ResourceAssignments" t
     SET ${PAYLOAD.map(c => `"${c}" = d."${c}"`).join(', ')}, "updatedAt" = now()
    FROM _gge_desired d
   WHERE t."derived" AND t."assignmentType" = 'Indirect'
     AND t."resourceId" = d."resourceId" AND t."principalId" = d."principalId" AND t."governed" = d.governed
     AND (${PAYLOAD.map(c => `t."${c}" IS DISTINCT FROM d."${c}"`).join(' OR ')})`;

// A soft-deleted source row with the same key is taken over (revived as derived);
// a live one cannot exist here, DESIRED_SQL excluded it.
export const INSERT_MISSING_SQL = `
  INSERT INTO "ResourceAssignments"
         ("resourceId", "principalId", "assignmentType", "governed", "derived", ${PAYLOAD.map(c => `"${c}"`).join(', ')})
  SELECT d."resourceId", d."principalId", 'Indirect', d.governed, true, ${PAYLOAD.map(c => `d."${c}"`).join(', ')}
    FROM _gge_desired d
   WHERE NOT EXISTS (SELECT 1 FROM "ResourceAssignments" t
                      WHERE t."derived" AND t."resourceId" = d."resourceId" AND t."principalId" = d."principalId"
                        AND t."assignmentType" = 'Indirect' AND t."governed" = d.governed)
  ON CONFLICT ("resourceId", "principalId", "assignmentType", "governed") WHERE "principalId" IS NOT NULL
  DO UPDATE SET "derived" = true, "deletedAt" = NULL, "updatedAt" = now(),
                ${PAYLOAD.map(c => `"${c}" = EXCLUDED."${c}"`).join(', ')}
   WHERE "ResourceAssignments"."deletedAt" IS NOT NULL`;

/**
 * Make the derived rows match the grants groups hold now.
 * @returns {Promise<{status: 'ok'|'capped', desired: number, inserted?: number, updated?: number, deleted?: number, maxRows: number}>}
 */
export async function expandGroupHeldGrants({ maxRows = maxDerivedRows() } = {}) {
  return db.tx(async (client) => {
    // One derivation at a time, whatever calls it.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('identity_atlas.group_grant_expansion'))`);
    await client.query(HOLDERS_SQL, [GROUP_RESOURCE_TYPES]);
    await client.query(MEMBERS_SQL, [GROUP_RESOURCE_TYPES]);
    await client.query(DESIRED_SQL);
    const desired = Number((await client.query(COUNT_DESIRED_SQL)).rows[0].n);
    if (desired > maxRows) return { status: 'capped', desired, maxRows };

    const { rows } = await client.query(HAS_DERIVED_SQL);
    if (!rows[0].any) await client.query(`SET LOCAL identity_atlas.initial_load = 'on'`);

    const deleted = (await client.query(DELETE_STALE_SQL)).rowCount || 0;
    const updated = (await client.query(UPDATE_CHANGED_SQL)).rowCount || 0;
    const inserted = (await client.query(INSERT_MISSING_SQL)).rowCount || 0;
    return { status: 'ok', desired, inserted, updated, deleted, maxRows };
  });
}
