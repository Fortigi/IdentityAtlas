// Which resources belong to a context — the "holding" signal of the correlation
// API (GET /api/contexts/:id/resource-links).
//
// For one context of people (persons or accounts): of its members, what share
// holds each resource, and what share of everyone else in the same tree holds it?
// A resource nearly every member holds and hardly anyone else does is linked to
// the context; one everybody holds everywhere is not, however many members hold it.
//
//   members   the context's members and those of every context under it
//   others    the other people in the same tree (everything under the same root)
//   holding   a live Direct or Indirect assignment — effective access, so nested
//             groups count. For a person: held by any of their accounts, or on the
//             person itself. Ownership rows are not access and are left out.
//
// The link strength is deliberately cautious: the lower bound of the members'
// share minus the upper bound of the others' share (Wilson score intervals, 95%).
// Three of three members is not a strong link; it becomes one as cases accumulate.
// The thresholds (LINK_LEVELS) are working values: they are an open decision.
//
// Computed on request, for one context. Two steps inside one statement: first what
// the MEMBERS hold (bounded by the context), then, only for the candidates that
// enough members hold, who else in the tree holds them. Under a statement timeout:
// a huge tree can exceed it, and then the answer is "took too long", not a wait.

import { OWNERSHIP_TYPES_SQL } from '../lib/ownershipTypes.js';

export const STATEMENT_TIMEOUT = '20s';
/** PostgreSQL's "canceling statement due to statement timeout": what a read that ran into it throws. */
export const QUERY_CANCELED = '57014';
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;
/** A resource is a candidate when at least this share of the members holds it … */
export const DEFAULT_MIN_SHARE = 0.1;
/** … and never fewer than this many of them. */
export const MIN_HOLDERS = 3;
/**
 * At most this many candidates are compared with the rest of the tree (those most
 * members hold first). Without the others' count there is no telling which of them
 * are the interesting ones, so the cap is generous; `candidatesTruncated` says when it bit.
 */
export const CANDIDATE_LIMIT = 2000;
/** Strength at or above which a link is called strong / moderate; below: weak. */
export const LINK_LEVELS = Object.freeze({ strong: 0.5, moderate: 0.25 });

const Z = 1.96; // 95%

/** The Wilson score interval of k successes in n trials: [lower, upper]; [0, 1] when n is 0. Pure. */
export function wilson(k, n) {
  if (!(n > 0)) return [0, 1];
  const p = k / n;
  const z2 = Z * Z;
  const centre = p + z2 / (2 * n);
  const margin = Z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n);
  const denom = 1 + z2 / n;
  return [Math.max(0, (centre - margin) / denom), Math.min(1, (centre + margin) / denom)];
}

export const round = (x, digits = 3) => Math.round(x * 10 ** digits) / 10 ** digits;

/**
 * How strongly a resource belongs to the members rather than to the others:
 * lower bound of the members' share minus upper bound of the others' share,
 * never below 0. Null when there is nobody to compare with. Pure.
 */
export function linkStrength({ holders, members, otherHolders, others }) {
  if (!(members > 0) || !(others > 0)) return null;
  const [low] = wilson(holders, members);
  const [, high] = wilson(otherHolders, others);
  return round(Math.max(0, low - high));
}

/** 'strong' | 'moderate' | 'weak' | null (no strength). Pure. */
export function linkLevel(strength) {
  if (strength === null || strength === undefined) return null;
  if (strength >= LINK_LEVELS.strong) return 'strong';
  return strength >= LINK_LEVELS.moderate ? 'moderate' : 'weak';
}

/**
 * The numbers of one context–resource pair: `holders` of the `members` hold it,
 * `otherHolders` of the `others`. Shared by both directions of the question
 * (this file and contextLinks.js). Pure.
 */
export function scoreShares({ holders, otherHolders }, members, others) {
  const share = members > 0 ? holders / members : 0;
  const otherShare = others > 0 ? otherHolders / others : null;
  const strength = linkStrength({ holders, members, otherHolders, others });
  return {
    holders,
    otherHolders,
    share: round(share),
    otherShare: otherShare === null ? null : round(otherShare),
    // How many times more common among the members; null when nobody else holds it (or nobody else exists).
    lift: otherShare ? round(share / otherShare, 1) : null,
    strength,
    level: linkLevel(strength),
  };
}

/** One row of the read with its shares, lift and strength. Pure. */
export function scoreLink(row, members, others) {
  return {
    resourceId: row.resourceId,
    displayName: row.displayName,
    resourceType: row.resourceType,
    system: row.systemName ?? null,
    ...scoreShares(row, members, others),
  };
}

// Strongest first. Equal strength (small units often all score 0): the larger gap between
// the two shares first, so what everybody holds everywhere sinks to the bottom.
const gap = l => l.share - (l.otherShare ?? 0);
export const compareLinks = (a, b) => (b.strength ?? -1) - (a.strength ?? -1) || gap(b) - gap(a);
const byStrength = (a, b) => compareLinks(a, b)
  || String(a.displayName).localeCompare(String(b.displayName)) || String(a.resourceId).localeCompare(String(b.resourceId));

/** ?limit (50, max 200) and ?minShare (0.1, between 0 and 1) → validated. Pure. */
export function parseLinksQuery(query = {}) {
  const n = parseInt(query.limit, 10);
  const limit = Number.isNaN(n) ? DEFAULT_LIMIT : Math.min(Math.max(n, 1), MAX_LIMIT);
  const s = Number.parseFloat(query.minShare);
  const minShare = Number.isNaN(s) ? DEFAULT_MIN_SHARE : Math.min(Math.max(s, 0), 1);
  return { limit, minShare };
}

// Who holds what, for the holders in `ids` (a relation with an "id" column).
// A person holds what any of their accounts holds, and what is assigned to the person.
export const LIVE = `ra."deletedAt" IS NULL AND ra."assignmentType" IN ('Direct','Indirect')`;
const HELD_BY = Object.freeze({
  Principal: (ids, resources) => `
      SELECT ra."principalId" AS holder, ra."resourceId"
        FROM "ResourceAssignments" ra
       WHERE ${LIVE} AND ra."principalId" IN (SELECT id FROM ${ids})${resources}`,
  Identity: (ids, resources) => `
      SELECT im."identityId" AS holder, ra."resourceId"
        FROM "IdentityMembers" im
        JOIN "ResourceAssignments" ra ON ra."principalId" = im."principalId" AND ${LIVE}
       WHERE im."identityId" IN (SELECT id FROM ${ids})${resources}
      UNION
      SELECT ra."identityId", ra."resourceId"
        FROM "ResourceAssignments" ra
       WHERE ${LIVE} AND ra."identityId" IN (SELECT id FROM ${ids})${resources}`,
});

/** The targetTypes whose members are people. */
export const PEOPLE_TARGETS = Object.freeze(Object.keys(HELD_BY));

// The context's tree, its members (sub-contexts included) and the other people in the tree. $1 the context.
export const peopleCtes = targetType => `
    WITH RECURSIVE up AS (
      SELECT c.id, c."parentContextId" FROM "Contexts" c WHERE c.id = $1
      UNION ALL
      SELECT p.id, p."parentContextId" FROM "Contexts" p JOIN up ON p.id = up."parentContextId"
    ) CYCLE id SET "isCycle" USING "cyclePath",
    root AS (SELECT id FROM up WHERE "parentContextId" IS NULL AND NOT "isCycle" LIMIT 1),
    tree AS (
      SELECT id FROM root
      UNION ALL
      SELECT c.id FROM "Contexts" c JOIN tree t ON c."parentContextId" = t.id
    ) CYCLE id SET "isCycle2" USING "cyclePath2",
    subtree AS (
      SELECT c.id FROM "Contexts" c WHERE c.id = $1
      UNION ALL
      SELECT c.id FROM "Contexts" c JOIN subtree s ON c."parentContextId" = s.id
    ) CYCLE id SET "isCycle3" USING "cyclePath3",
    members AS (
      SELECT DISTINCT cm."memberId" AS id FROM "ContextMembers" cm
       WHERE cm."contextId" IN (SELECT id FROM subtree) AND cm."memberType" = '${targetType}'
    ),
    others AS (
      SELECT DISTINCT cm."memberId" AS id FROM "ContextMembers" cm
       WHERE cm."contextId" IN (SELECT id FROM tree) AND cm."memberType" = '${targetType}'
         AND cm."memberId" NOT IN (SELECT id FROM members)
    )`;

function holdersOf(targetType) {
  if (!Object.hasOwn(HELD_BY, targetType)) throw new Error(`no resource links for a context of ${targetType} members`);
  return HELD_BY[targetType];
}

// $1 the context, $2 the least number of member holders, $3 how many candidates at most.
export function resourceLinksSql(targetType) {
  const heldBy = holdersOf(targetType);
  return `${peopleCtes(targetType)},
    member_held AS (${heldBy('members', '')}
    ),
    candidates AS (
      SELECT mh."resourceId", count(DISTINCT mh.holder)::int AS holders
        FROM member_held mh
       GROUP BY mh."resourceId"
      HAVING count(DISTINCT mh.holder) >= $2
       ORDER BY holders DESC, mh."resourceId"
       LIMIT $3
    ),
    other_held AS (${heldBy('others', ` AND ra."resourceId" IN (SELECT "resourceId" FROM candidates)`)}
    ),
    other_counts AS (
      SELECT oh."resourceId", count(DISTINCT oh.holder)::int AS holders FROM other_held oh GROUP BY oh."resourceId"
    )
    SELECT c."resourceId", r."displayName", r."resourceType", s."displayName" AS "systemName",
           c.holders, COALESCE(oc.holders, 0) AS "otherHolders"
      FROM candidates c
      JOIN "Resources" r ON r.id = c."resourceId" AND r."deletedAt" IS NULL AND r."resourceType" NOT IN ${OWNERSHIP_TYPES_SQL}
      LEFT JOIN "Systems" s ON s.id = r."systemId"
      LEFT JOIN other_counts oc ON oc."resourceId" = c."resourceId"`;
}

// How many members, how many others, and the root they are compared within. Always one row.
export function sizesSql(targetType) {
  holdersOf(targetType);
  return `${peopleCtes(targetType)}
    SELECT (SELECT count(*)::int FROM members) AS members,
           (SELECT count(*)::int FROM others) AS others,
           (SELECT id FROM root) AS "rootId"`;
}

/** The least number of member holders that makes a resource a candidate. Pure. */
export function minHolders(members, minShare) {
  return Math.max(MIN_HOLDERS, Math.ceil(members * minShare));
}

/**
 * Runs `read(client)` in a read-only transaction under the statement timeout and
 * returns what it returns. A failure rolls back and is passed on.
 */
export async function readUnderTimeout(db, read) {
  const pool = await db.getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`);
    const out = await read(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * @param {{ getPool: Function }} db
 * @param {{ id: string, targetType: string }} context a context of people (PEOPLE_TARGETS)
 * @param {object} query ?limit, ?minShare
 * @returns {Promise<{ members, others, rootId, minShare, minHolders, total, links, truncated, candidatesTruncated }>}
 */
export async function loadResourceLinks(db, context, query) {
  const { limit, minShare } = parseLinksQuery(query);
  return readUnderTimeout(db, async (client) => {
    const { members, others, rootId } = (await client.query(sizesSql(context.targetType), [context.id])).rows[0];
    const least = minHolders(members, minShare);
    // One more than the cap says whether it bit.
    const { rows } = await client.query(resourceLinksSql(context.targetType), [context.id, least, CANDIDATE_LIMIT + 1]);
    const links = rows.slice(0, CANDIDATE_LIMIT).map(r => scoreLink(r, members, others)).sort(byStrength);
    return {
      members, others, rootId, minShare, minHolders: least,
      total: links.length, links: links.slice(0, limit),
      truncated: links.length > limit, candidatesTruncated: rows.length > CANDIDATE_LIMIT,
    };
  });
}
