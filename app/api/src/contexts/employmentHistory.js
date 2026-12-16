// Former members of a context, as an HR source's employment history states them.
//
//   loadFormerEmployment(db, context) → Map(key → row), key = "identityId:<uuid>"
//
// "EmploymentPeriods" (migration 131) holds, per person, the periods an HR source
// gives: which department (contextId) and which manager (managerIdentityId), from
// when until when. A person was a member of a context while a period of theirs
// points at it:
//
//   a synced unit (a department)     the period's contextId is the context
//   a reporting-lines node (persons) the period's manager is the node's manager —
//                                    person-manager-hierarchy names a node by its
//                                    manager's id (externalId), in the HR system.
//                                    Keyed to the plugin that built the node, not
//                                    to its contextType (an open vocabulary)
//
// Periods that touch are one stint. A person is FORMER here when every stint of
// theirs has ended and the context does not list them now. The row says when the
// last stint ran, what they did then, how many stints there were, and where the
// record takes them next (`next`: null when it ends — they left the organisation),
// and which of the two rules made them a member (`by`: 'unit' or 'manager').
//
// Only contexts of persons (targetType Identity): the history is the person's, not
// an account's. A unit the person could not have belonged to under these rules (a
// reporting-lines unit split off a manager's people, "<managerId>::<value>") has
// no sourced former members.
//
// Dates are 'YYYY-MM-DD' text; `to` is the first day the person was no longer in it.

import { PERSON_MANAGER_HIERARCHY_ALGORITHM } from './plugins/manager-hierarchy.helpers.js';

/** Persons whose record ended longest ago are cut off beyond this many. */
export const FORMER_EMPLOYMENT_LIMIT = 5000;

/**
 * The stints of a context of persons, as CTEs: `ctx` (the context, and its manager
 * when it is a reporting-lines node) and `stints` (identityId, systemId, from, to,
 * open, jobTitle). $1 the context, $2 the person-manager-hierarchy algorithm name.
 * Shared with contexts/movers.js, which reads who joined and who left.
 */
export const STINT_CTES = `
    WITH ctx AS (
      SELECT c.id, c."scopeSystemId",
             CASE WHEN a.name = $2
                   AND c."externalId" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  THEN c."externalId"::uuid END AS "managerId"
        FROM "Contexts" c
        LEFT JOIN "ContextAlgorithms" a ON a.id = c."sourceAlgorithmId"
       WHERE c.id = $1 AND c."targetType" = 'Identity'
    ),
    here AS (
      SELECT e."identityId", e."systemId", e."validFrom", e."validTo", e."jobTitle"
        FROM "EmploymentPeriods" e
        JOIN ctx ON e."contextId" = ctx.id
                 OR (e."managerIdentityId" = ctx."managerId" AND e."systemId" = ctx."scopeSystemId")
    ),
    marked AS (
      SELECT h.*,
             CASE WHEN lag(h."validTo") OVER w IS NOT DISTINCT FROM h."validFrom" THEN 0 ELSE 1 END AS "starts"
        FROM here h
      WINDOW w AS (PARTITION BY h."identityId" ORDER BY h."validFrom")
    ),
    numbered AS (
      SELECT m.*, sum(m."starts") OVER (PARTITION BY m."identityId" ORDER BY m."validFrom") AS "stint"
        FROM marked m
    ),
    stints AS (
      SELECT n."identityId", n."stint", min(n."systemId") AS "systemId",
             min(n."validFrom") AS "from", max(n."validTo") AS "to",
             bool_or(n."validTo" IS NULL OR n."validTo" > CURRENT_DATE) AS "open",
             (array_agg(n."jobTitle" ORDER BY n."validFrom" DESC))[1] AS "jobTitle"
        FROM numbered n
       GROUP BY n."identityId", n."stint"
    )`;

export const FORMER_EMPLOYMENT_SQL = `${STINT_CTES},
    former AS (
      SELECT s."identityId", count(*)::int AS "stints", min(s."systemId") AS "systemId",
             (array_agg(s."from" ORDER BY s."from" DESC))[1] AS "from",
             max(s."to") AS "to",
             (array_agg(s."jobTitle" ORDER BY s."from" DESC))[1] AS "jobTitle"
        FROM stints s
       GROUP BY s."identityId"
      HAVING NOT bool_or(s."open")
    )
    SELECT f."identityId", i."displayName", i.email, i."jobTitle" AS "currentJobTitle", i.department AS "currentDepartment",
           to_char(f."from", 'YYYY-MM-DD') AS "from", to_char(f."to", 'YYYY-MM-DD') AS "to",
           f."stints", f."jobTitle",
           nx.department AS "nextDepartment", nx."contextId" AS "nextContextId",
           nx."managerIdentityId" AS "nextManagerIdentityId", mgr."displayName" AS "nextManagerName",
           (nx."identityId" IS NOT NULL) AS "hasNext",
           ((SELECT "managerId" FROM ctx) IS NOT NULL) AS "byManager"
      FROM former f
      JOIN "Identities" i ON i.id = f."identityId"
      LEFT JOIN LATERAL (
             SELECT e."identityId", e.department, e."contextId", e."managerIdentityId"
               FROM "EmploymentPeriods" e
              WHERE e."identityId" = f."identityId" AND e."systemId" = f."systemId" AND e."validFrom" >= f."to"
              ORDER BY e."validFrom"
              LIMIT 1) nx ON true
      LEFT JOIN "Identities" mgr ON mgr.id = nx."managerIdentityId"
     WHERE NOT EXISTS (SELECT 1 FROM "ContextMembers" cm WHERE cm."contextId" = $1 AND cm."memberId" = f."identityId")
     ORDER BY f."to" DESC, i."displayName", f."identityId"
     LIMIT ${FORMER_EMPLOYMENT_LIMIT}`;

/** The key the People overview knows a person by. */
export const employmentKey = (identityId) => `identityId:${identityId}`;

// Where the record takes the person after this context: null when it ends here.
function nextOf(r) {
  if (!r.hasNext) return null;
  return {
    department: r.nextDepartment ?? null,
    contextId: r.nextContextId ?? null,
    managerIdentityId: r.nextManagerIdentityId ?? null,
    managerName: r.nextManagerName ?? null,
  };
}

/** One row of the read as the overview carries it: who, and what the record says. Pure. */
export function formerEmploymentRow(r) {
  return {
    identityId: r.identityId,
    displayName: r.displayName ?? '',
    email: r.email ?? null,
    jobTitle: r.currentJobTitle ?? null,
    department: r.currentDepartment ?? null,
    employment: {
      from: r.from, to: r.to, stints: r.stints, jobTitle: r.jobTitle ?? null,
      by: r.byManager ? 'manager' : 'unit', next: nextOf(r),
    },
  };
}

/**
 * @param {{ query: Function }} db
 * @param {{ id: string, targetType: string }} context
 * @returns {Promise<Map<string, object>>} the former members by key, most recent leaver first
 */
export async function loadFormerEmployment(db, context) {
  if (context.targetType !== 'Identity') return new Map();
  const { rows } = await db.query(FORMER_EMPLOYMENT_SQL, [context.id, PERSON_MANAGER_HIERARCHY_ALGORITHM]);
  return new Map(rows.map(r => [employmentKey(r.identityId), formerEmploymentRow(r)]));
}
