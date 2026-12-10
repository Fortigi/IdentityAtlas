// Access routes: HOW one principal comes to hold one resource.
//
// The matrix shows an Indirect badge when a person holds a resource through a
// group, but not which group. This module answers that for one (resource,
// principal) pair: every route, each as the chain of groups from the group the
// person is actually in up to the group that holds the resource.
//
// Only declared membership edges are walked. Crawlers also store derived
// `Indirect` group memberships (the Entra crawler flattens nesting so the
// matrix can show it); following those would make a nested member look like a
// direct member of the outer group and hide the real chain.
//
// Two crawlers write group nesting two ways, and both are walked. The core
// model (docs/architecture/core-ontology.md) states a group inside a group as
// a 'Contains' relationship between the two groups; the AD/LDAP crawler writes
// only that. The Entra crawler also writes the inner group as a member of the
// outer one. A 'Contains' hop counts as a plain Direct, ungoverned membership,
// and only between groups: a business role that contains a group gives its
// holders the group, not the other way round.
//
// A route is governed when the grant itself is governed or any membership hop
// on it is: access that reaches a person through a governed group is governed
// (decision 2026-11-23).

import * as db from '../db/connection.js';
import { DEFAULTS, GROUP_RESOURCE_TYPES } from './engine.js';

// One step up from the members in $1: the groups ($2 = the group resource
// types) they are declared members of, and the groups that contain them.
export const MEMBERSHIP_EDGES_SQL = `
    SELECT e.gid, e.pid, MIN(e."assignmentType") AS "assignmentType", bool_or(e.governed) AS governed
      FROM (
        SELECT ra."resourceId" AS gid, ra."principalId" AS pid, ra."assignmentType", ra."governed" AS governed
          FROM "ResourceAssignments" ra
          JOIN "Resources" r ON r.id = ra."resourceId"
         WHERE ra."principalId" = ANY($1)
           AND r."resourceType" = ANY($2)
           AND ra."assignmentType" <> 'Indirect'
           AND ra."deletedAt" IS NULL
           AND r."deletedAt" IS NULL
        UNION ALL
        SELECT rr."parentResourceId", rr."childResourceId", 'Direct', false
          FROM "ResourceRelationships" rr
          JOIN "Resources" r ON r.id = rr."parentResourceId"
          JOIN "Resources" c ON c.id = rr."childResourceId"
         WHERE rr."childResourceId" = ANY($1)
           AND rr."relationshipType" = 'Contains'
           AND r."resourceType" = ANY($2) AND c."resourceType" = ANY($2)
           AND r."deletedAt" IS NULL AND c."deletedAt" IS NULL
      ) e
     GROUP BY e.gid, e.pid
     ORDER BY e.gid, e.pid`;

// The groups among $2 that group $1 contains ($3 = the group resource types):
// holding one of them is holding $1, with no assignment on $1 to say so.
export const CONTAINED_GROUP_GRANTS_SQL = `
    SELECT rr."childResourceId" AS holder, 'Direct' AS "assignmentType", false AS governed
      FROM "ResourceRelationships" rr
      JOIN "Resources" r ON r.id = rr."parentResourceId"
      JOIN "Resources" c ON c.id = rr."childResourceId"
     WHERE rr."parentResourceId" = $1
       AND rr."childResourceId" = ANY($2)
       AND rr."relationshipType" = 'Contains'
       AND r."resourceType" = ANY($3) AND c."resourceType" = ANY($3)
       AND c."deletedAt" IS NULL`;

/**
 * The grants plus a contained group's, each (holder, assignmentType) once: a
 * nesting the Entra crawler stated both ways must not show as two routes. Pure.
 */
export function mergeGrants(grants, containedGrants) {
  const seen = new Set(grants.map((g) => `${g.holder}|${g.assignmentType}`));
  return [...grants, ...containedGrants.filter((g) => !seen.has(`${g.holder}|${g.assignmentType}`))];
}

// ── membership graph (I/O) ──────────────────────────────────────────────────
/**
 * Breadth-first walk from a principal up its declared group memberships.
 * Records, per group, the edge it was first reached through, so the shortest
 * chain back to the principal can be rebuilt. Cycle-safe and bounded.
 * @returns {Promise<{edges: Map<string, {from: string, assignmentType: string, governed: boolean}>, truncated: boolean}>}
 */
export async function membershipEdges(principalId, opts = {}) {
  const max = opts.maxHolders ?? DEFAULTS.maxHoldersPerExpansion;
  const edges = new Map();
  const seen = new Set([principalId]);
  let frontier = [principalId];
  let truncated = false;

  while (frontier.length > 0 && !truncated) {
    const { rows } = await db.query(MEMBERSHIP_EDGES_SQL, [frontier, GROUP_RESOURCE_TYPES]);
    const next = [];
    for (const r of rows) {
      const gid = String(r.gid);
      if (seen.has(gid)) continue; // cycle, or already reached by a shorter chain
      if (seen.size > max) { truncated = true; break; }
      seen.add(gid);
      edges.set(gid, { from: String(r.pid), assignmentType: r.assignmentType, governed: r.governed === true });
      next.push(gid);
    }
    frontier = next;
  }
  return { edges, truncated };
}

// ── route building (pure) ───────────────────────────────────────────────────
/**
 * The chain of membership hops from the principal to `groupId`, innermost
 * first: [{ id, assignmentType, governed }] where each entry is a group and the
 * membership that put the previous link (or the principal) in it.
 */
export function chainTo(groupId, edges, principalId) {
  const chain = [];
  const guard = new Set();
  let cur = groupId;
  while (cur !== principalId && edges.has(cur) && !guard.has(cur)) {
    guard.add(cur);
    const e = edges.get(cur);
    chain.unshift({ id: cur, assignmentType: e.assignmentType, governed: e.governed });
    cur = e.from;
  }
  return cur === principalId ? chain : null;
}

/**
 * Turn the holding grants into routes. `grants` are the non-Indirect rows on
 * the resource held by the principal or one of its groups.
 * Direct routes come first, then via-group routes, shortest first.
 */
export function buildRoutes(principalId, grants, edges, names) {
  const routes = [];
  for (const g of grants) {
    const holder = String(g.holder);
    const grant = { assignmentType: g.assignmentType, governed: g.governed === true };
    if (holder === principalId) {
      routes.push({ kind: 'direct', grant, governed: grant.governed, groups: [] });
      continue;
    }
    const chain = chainTo(holder, edges, principalId);
    if (!chain) continue;
    const groups = chain.map((h) => ({ ...h, displayName: names.get(h.id) ?? null }));
    routes.push({
      kind: 'group',
      grant,
      governed: grant.governed || groups.some((h) => h.governed),
      eligible: grant.assignmentType === 'Eligible' || groups.some((h) => h.assignmentType === 'Eligible'),
      groups,
    });
  }
  return routes.sort((a, b) => a.groups.length - b.groups.length);
}

// ── entry point (I/O) ───────────────────────────────────────────────────────
/**
 * Every route by which `principalId` holds `resourceId`.
 * @returns {Promise<{resourceId: string, principalId: string, routes: object[], truncated: boolean}>}
 */
export async function accessRoutes(resourceId, principalId, opts = {}) {
  const { edges, truncated } = await membershipEdges(principalId, opts);
  const holders = [principalId, ...edges.keys()];

  const { rows: assigned } = await db.query(
    `SELECT ra."principalId" AS holder, ra."assignmentType" AS "assignmentType",
            bool_or(ra."governed") AS governed
       FROM "ResourceAssignments" ra
      WHERE ra."resourceId" = $1
        AND ra."principalId" = ANY($2)
        AND ra."assignmentType" <> 'Indirect'
        AND ra."deletedAt" IS NULL
      GROUP BY ra."principalId", ra."assignmentType"`,
    [resourceId, holders],
  );
  const groupIds = [...edges.keys()];
  const contained = groupIds.length > 0
    ? (await db.query(CONTAINED_GROUP_GRANTS_SQL, [resourceId, groupIds, GROUP_RESOURCE_TYPES])).rows
    : [];
  const grants = mergeGrants(assigned, contained);

  const names = new Map();
  if (groupIds.length > 0 && grants.length > 0) {
    const { rows } = await db.query(
      `SELECT id, "displayName" FROM "Resources" WHERE id = ANY($1)`,
      [groupIds],
    );
    for (const r of rows) names.set(String(r.id), r.displayName);
  }

  return { resourceId, principalId, routes: buildRoutes(principalId, grants, edges, names), truncated };
}
