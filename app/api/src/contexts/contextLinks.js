// Which contexts explain a resource — the reverse of contexts/resourceLinks.js
// (GET /api/resources/:id/context-links). Same holding signal, same numbers.
//
// For one resource: every context of persons or accounts in which enough of its
// holders sit, in every tree. Per context: of its members (sub-contexts included),
// what share holds the resource, against the share of everyone else in the same
// tree. A team where everyone holds it explains the resource better than the
// department around it, where a third does; the organisation's root, where it is
// simply "some people", explains nothing and gets no strength (nobody to compare with).
//
//   holders    whoever holds it by a live Direct or Indirect assignment: each account,
//              and the person behind it (or the person it is assigned to)
//   coverage   which share of the resource's holders the context contains. A strong
//              link that covers a tenth of the holders explains a tenth of them.
//   bestInTree the strongest context of each tree; when equal, the smaller one
//
// The read walks UP from the holders' own memberships, so its cost follows the number
// of holders, not the size of the trees. Under the same statement timeout.

import {
  LIVE, MIN_HOLDERS, PEOPLE_TARGETS, compareLinks, parseLinksQuery, readUnderTimeout, round, scoreShares,
} from './resourceLinks.js';

/** At most this many contexts are scored (those holding most of the holders first). */
export const CONTEXT_CANDIDATE_LIMIT = 500;

const KINDS_SQL = `(${PEOPLE_TARGETS.map(t => `'${t}'`).join(', ')})`;

// $1 the resource. Accounts that hold it, and the persons who do (through an account, or directly).
const HOLDERS_CTE = `
    holders AS (
      SELECT 'Principal' AS kind, ra."principalId" AS id
        FROM "ResourceAssignments" ra
       WHERE ${LIVE} AND ra."resourceId" = $1 AND ra."principalId" IS NOT NULL
      UNION
      SELECT 'Identity', im."identityId"
        FROM "IdentityMembers" im
        JOIN "ResourceAssignments" ra ON ra."principalId" = im."principalId" AND ${LIVE}
       WHERE ra."resourceId" = $1
      UNION
      SELECT 'Identity', ra."identityId"
        FROM "ResourceAssignments" ra
       WHERE ${LIVE} AND ra."resourceId" = $1 AND ra."identityId" IS NOT NULL
    )`;

/** How many persons and how many accounts hold the resource. $1 the resource. Always one row. */
export const HOLDER_COUNTS_SQL = `
    WITH ${HOLDERS_CTE}
    SELECT count(*) FILTER (WHERE kind = 'Identity')::int AS persons,
           count(*) FILTER (WHERE kind = 'Principal')::int AS accounts
      FROM holders`;

/**
 * $1 the resource, $2 the least number of holders in a context, $3 how many contexts at most.
 * One row per context: its holders and members, and those of its whole tree.
 */
export const CONTEXT_LINKS_SQL = `
    WITH RECURSIVE ${HOLDERS_CTE},
    -- Each holder counts in the context that lists them and in every context above it.
    -- UNION (not ALL): one row per (context, holder), which also ends a parent cycle.
    walk AS (
      SELECT cm."contextId" AS id, h.id AS holder
        FROM holders h
        JOIN "ContextMembers" cm ON cm."memberId" = h.id AND cm."memberType" = h.kind
        JOIN "Contexts" c ON c.id = cm."contextId" AND c."targetType" = h.kind
      UNION
      SELECT c."parentContextId", w.holder
        FROM walk w JOIN "Contexts" c ON c.id = w.id
       WHERE c."parentContextId" IS NOT NULL
    ),
    held AS (SELECT id, count(*)::int AS holders FROM walk GROUP BY id),
    candidates AS (
      SELECT h.id, h.holders FROM held h
        JOIN "Contexts" c ON c.id = h.id AND c."targetType" IN ${KINDS_SQL}
       WHERE h.holders >= $2
       ORDER BY h.holders DESC, h.id
       LIMIT $3
    ),
    up AS (
      SELECT c.id AS start, c.id, c."parentContextId", 0 AS depth
        FROM "Contexts" c WHERE c.id IN (SELECT id FROM candidates)
      UNION ALL
      SELECT up.start, p.id, p."parentContextId", up.depth + 1
        FROM up JOIN "Contexts" p ON p.id = up."parentContextId"
    ) CYCLE start, id SET "isCycle" USING "cyclePath",
    roots AS (SELECT start AS id, id AS "rootId", depth FROM up WHERE "parentContextId" IS NULL AND NOT "isCycle"),
    scope AS (SELECT id FROM candidates UNION SELECT "rootId" FROM roots),
    down AS (
      SELECT s.id AS top, s.id FROM scope s
      UNION
      SELECT d.top, c.id FROM down d JOIN "Contexts" c ON c."parentContextId" = d.id
    ),
    sizes AS (
      SELECT d.top AS id, count(DISTINCT cm."memberId")::int AS members
        FROM down d
        JOIN "Contexts" t ON t.id = d.top
        JOIN "ContextMembers" cm ON cm."contextId" = d.id AND cm."memberType" = t."targetType"
       GROUP BY d.top
    )
    SELECT c.id AS "contextId", c."displayName", c."contextType", c."targetType",
           r."rootId", rc."displayName" AS "rootName", r.depth,
           cand.holders, COALESCE(s.members, 0) AS members,
           COALESCE(rh.holders, 0) AS "treeHolders", COALESCE(rs.members, 0) AS "treeMembers"
      FROM candidates cand
      JOIN "Contexts" c ON c.id = cand.id
      JOIN roots r ON r.id = cand.id
      JOIN "Contexts" rc ON rc.id = r."rootId"
      LEFT JOIN sizes s ON s.id = cand.id
      LEFT JOIN sizes rs ON rs.id = r."rootId"
      LEFT JOIN held rh ON rh.id = r."rootId"`;

/**
 * One row of the read as a link: the context's members against the rest of its tree.
 * `totals` = { persons, accounts } holders of the resource. Pure.
 */
export function scoreContextLink(row, totals) {
  const others = Math.max(0, row.treeMembers - row.members);
  const otherHolders = Math.max(0, row.treeHolders - row.holders);
  const allHolders = row.targetType === 'Identity' ? totals.persons : totals.accounts;
  return {
    contextId: row.contextId,
    displayName: row.displayName,
    contextType: row.contextType,
    targetType: row.targetType,
    tree: { id: row.rootId, displayName: row.rootName },
    depth: row.depth,
    members: row.members,
    others,
    ...scoreShares({ holders: row.holders, otherHolders }, row.members, others),
    coverage: allHolders > 0 ? round(row.holders / allHolders) : 0,
  };
}

// Strongest first; equal: the larger gap, then the smaller (more specific) context.
const byStrength = (a, b) => compareLinks(a, b) || a.members - b.members
  || String(a.displayName).localeCompare(String(b.displayName)) || String(a.contextId).localeCompare(String(b.contextId));

/**
 * Sorts the links and marks, per tree, the one that explains the resource best:
 * the strongest with a strength above 0. A tree where nothing scores has none. Pure.
 */
export function rankContextLinks(links) {
  const seen = new Set();
  return [...links].sort(byStrength).map((l) => {
    const best = l.strength > 0 && !seen.has(l.tree.id);
    if (best) seen.add(l.tree.id);
    return { ...l, bestInTree: best };
  });
}

/**
 * @param {{ getPool: Function }} db
 * @param {string} resourceId
 * @param {object} query ?limit, ?minShare (the least share of a context's members that must hold it)
 * @returns {Promise<{ holders, minShare, minHolders, total, links, truncated, candidatesTruncated }>}
 */
export async function loadContextLinks(db, resourceId, query) {
  const { limit, minShare } = parseLinksQuery(query);
  return readUnderTimeout(db, async (client) => {
    const holders = (await client.query(HOLDER_COUNTS_SQL, [resourceId])).rows[0];
    // One more than the cap says whether it bit.
    const { rows } = await client.query(CONTEXT_LINKS_SQL, [resourceId, MIN_HOLDERS, CONTEXT_CANDIDATE_LIMIT + 1]);
    const scored = rows.slice(0, CONTEXT_CANDIDATE_LIMIT).map(r => scoreContextLink(r, holders)).filter(l => l.share >= minShare);
    const links = rankContextLinks(scored);
    return {
      holders: { persons: holders.persons, accounts: holders.accounts }, minShare, minHolders: MIN_HOLDERS,
      total: links.length, links: links.slice(0, limit),
      truncated: links.length > limit, candidatesTruncated: rows.length > CONTEXT_CANDIDATE_LIMIT,
    };
  });
}
