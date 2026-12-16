// Movers of a unit — the timing signal of the correlation API
// (GET /api/contexts/:id/movers): who joined and who left, what the joiners
// gained and the leavers lost shortly after, how that compares with the people
// who did not move, and who differs from the pattern.
//
//   who moved      the stints the HR source's employment history gives
//                  (employmentHistory.js: a department by its context, a
//                  reporting-lines node by its manager)
//   what changed   the source's own log of membership changes (AssignmentEvents),
//                  on any account of the person
//   compared with  everyone else in the unit's tree who did not make the move:
//                  how many of them gained (lost) the same resource in the span
//                  the movers' windows cover. The span is longer than one
//                  mover's window, which counts in favour of the others: cautious.
//   exceptions     joiners who do not hold now what joiners gained; leavers who
//                  still hold what leavers lost (effective access: Direct or Indirect)
//
// Nothing is stored. The scoring is in moverSignals.js; this file reads.
// Only events on the resource itself are seen: a person who gains access through
// a group they were already in is not a "gain" here.

import { PERSON_MANAGER_HIERARCHY_ALGORITHM } from './plugins/manager-hierarchy.helpers.js';
import { STINT_CTES } from './employmentHistory.js';
import { LIVE, peopleCtes, readUnderTimeout } from './resourceLinks.js';
import {
  parseMoversQuery, splitMovers, isMeasurable, changesAfterMove, candidateResources, scoreChange, exceptionsOf, byPattern,
  addDays, MOVER_LIMIT,
} from './moverSignals.js';

/** At most this many resources per direction are compared with the rest of the tree. */
export const CANDIDATE_LIMIT = 500;

const PLACE = (alias, prefix) => `
           (${alias}."identityId" IS NOT NULL) AS "${prefix}Known", ${alias}.department AS "${prefix}Department",
           ${alias}."contextId" AS "${prefix}ContextId", ${alias}."managerIdentityId" AS "${prefix}ManagerIdentityId",
           ${prefix}mgr."displayName" AS "${prefix}ManagerName"`;

// The unit's stints that started or ended on or after $3, with where the record has the person before and after.
export const MOVERS_SQL = `${STINT_CTES}
    SELECT s."identityId", i."displayName", to_char(s."from", 'YYYY-MM-DD') AS "from", to_char(s."to", 'YYYY-MM-DD') AS "to", s."open",${PLACE('pv', 'prev')},${PLACE('nx', 'next')}
      FROM stints s
      JOIN "Identities" i ON i.id = s."identityId"
      LEFT JOIN LATERAL (
             SELECT e."identityId", e.department, e."contextId", e."managerIdentityId"
               FROM "EmploymentPeriods" e
              WHERE e."identityId" = s."identityId" AND e."systemId" = s."systemId" AND e."validTo" <= s."from"
              ORDER BY e."validFrom" DESC
              LIMIT 1) pv ON true
      LEFT JOIN LATERAL (
             SELECT e."identityId", e.department, e."contextId", e."managerIdentityId"
               FROM "EmploymentPeriods" e
              WHERE e."identityId" = s."identityId" AND e."systemId" = s."systemId" AND e."validFrom" >= s."to"
              ORDER BY e."validFrom"
              LIMIT 1) nx ON true
      LEFT JOIN "Identities" prevmgr ON prevmgr.id = pv."managerIdentityId"
      LEFT JOIN "Identities" nextmgr ON nextmgr.id = nx."managerIdentityId"
     WHERE s."from" >= $3::date OR (NOT s."open" AND s."to" >= $3::date)`;

export const LOG_SINCE_SQL = `SELECT min(e."occurredAt") AS "logSince" FROM "AssignmentEvents" e`;

// The membership changes of these persons' accounts from day $2 up to and including day $3.
export const EVENTS_SQL = `
    SELECT im."identityId", e."resourceId", e."eventType", e."occurredAt"
      FROM "IdentityMembers" im
      JOIN "AssignmentEvents" e ON e."principalId" = im."principalId"
     WHERE im."identityId" = ANY($1::uuid[]) AND e."occurredAt" >= $2::date AND e."occurredAt" < ($3::date + 1)`;

const population = `${peopleCtes('Identity')},
    population AS (
      SELECT DISTINCT cm."memberId" AS id FROM "ContextMembers" cm
       WHERE cm."contextId" IN (SELECT id FROM tree) AND cm."memberType" = 'Identity' AND cm."memberId" <> ALL($2::uuid[])
    )`;

// The people of the tree who are not among the movers ($2): how many, and the root. Always one row.
export const OTHERS_SQL = `${population}
    SELECT (SELECT count(*)::int FROM population) AS others, (SELECT id FROM root) AS "rootId"`;

// Of those others: how many had the same change ($4) on each resource ($3) from day $5 up to and including day $6.
export const OTHERS_CHANGED_SQL = `${population}
    SELECT e."resourceId", count(DISTINCT im."identityId")::int AS people
      FROM "AssignmentEvents" e
      JOIN "IdentityMembers" im ON im."principalId" = e."principalId"
     WHERE e."resourceId" = ANY($3::uuid[]) AND e."eventType" = $4
       AND e."occurredAt" >= $5::date AND e."occurredAt" < ($6::date + 1)
       AND im."identityId" IN (SELECT id FROM population)
     GROUP BY e."resourceId"`;

// Which of these persons ($1) hold which of these resources ($2) now, through any account.
export const HOLDING_SQL = `
    SELECT DISTINCT im."identityId", ra."resourceId"
      FROM "IdentityMembers" im
      JOIN "ResourceAssignments" ra ON ra."principalId" = im."principalId" AND ${LIVE}
     WHERE im."identityId" = ANY($1::uuid[]) AND ra."resourceId" = ANY($2::uuid[])`;

export const RESOURCES_SQL = `
    SELECT r.id, r."displayName", r."resourceType", r."deletedAt" IS NOT NULL AS deleted, s."displayName" AS "systemName"
      FROM "Resources" r
      LEFT JOIN "Systems" s ON s.id = r."systemId"
     WHERE r.id = ANY($1::uuid[])`;

const idsOf = (movers) => movers.map(m => m.identityId);

// One direction (joiners gaining, or leavers losing): the patterns, strongest first.
async function patterns(client, contextId, { movers, events, eventType, days, holding }) {
  if (movers.length === 0) return { rows: [], others: 0, rootId: null, resourceIds: [] };
  const changes = changesAfterMove(movers, events, { eventType, days });
  const resourceIds = candidateResources(changes, CANDIDATE_LIMIT);
  const ids = idsOf(movers);
  const { others, rootId } = (await client.query(OTHERS_SQL, [contextId, ids])).rows[0];
  if (resourceIds.length === 0) return { rows: [], others, rootId, resourceIds };
  // The span all windows cover together: from the earliest move to the end of the latest window.
  const dates = movers.map(m => m.date).sort();
  const span = [dates[0], addDays(dates[dates.length - 1], days)];
  const otherChanged = new Map((await client.query(OTHERS_CHANGED_SQL, [contextId, ids, resourceIds, eventType, ...span])).rows
    .map(r => [r.resourceId, r.people]));
  const holders = new Map(resourceIds.map(id => [id, new Set()]));
  for (const h of (await client.query(HOLDING_SQL, [ids, resourceIds])).rows) holders.get(h.resourceId).add(h.identityId);
  const rows = resourceIds.map(resourceId => ({
    resourceId,
    ...scoreChange(changes.get(resourceId), movers.length, otherChanged.get(resourceId) || 0, others),
    ...exceptionsOf(movers, holders.get(resourceId), holding),
  }));
  return { rows, others, rootId, resourceIds };
}

function named(rows, known, limit) {
  const out = rows.map(({ resourceId, ...numbers }) => {
    const r = known.get(resourceId);
    return {
      resourceId, displayName: r?.displayName ?? resourceId, resourceType: r?.resourceType ?? null,
      system: r?.systemName ?? null, deleted: r ? r.deleted : true, ...numbers,
    };
  }).sort(byPattern);
  return { total: out.length, rows: out.slice(0, limit), truncated: out.length > limit };
}

const side = (all, measured) => ({
  total: all.length, measured: measured.length, truncated: all.length > MOVER_LIMIT, people: all.slice(0, MOVER_LIMIT),
});

/**
 * @param {{ getPool: Function }} db
 * @param {{ id: string }} context a context of persons
 * @param {object} query ?days, ?since, ?limit, ?other (validated here: `{ error }` when one is not usable)
 * @param {string} [today] 'YYYY-MM-DD'; the UTC day by default
 */
export async function loadMovers(db, context, query, today = new Date().toISOString().slice(0, 10)) {
  const parsed = parseMoversQuery(query);
  if (parsed.error) return parsed;
  const { days, since, limit, other } = parsed;
  return readUnderTimeout(db, async (client) => {
    const stints = (await client.query(MOVERS_SQL, [context.id, PERSON_MANAGER_HIERARCHY_ALGORITHM, addDays(today, -since)])).rows;
    const { joiners, leavers } = splitMovers(stints, { today, since, other });
    const logSince = (await client.query(LOG_SINCE_SQL)).rows[0]?.logSince ?? null;
    const measurable = (movers) => movers.slice(0, MOVER_LIMIT).filter(m => isMeasurable(m, days, logSince));
    const measured = { joiners: measurable(joiners), leavers: measurable(leavers) };

    const everyone = [...measured.joiners, ...measured.leavers];
    let events = [];
    if (everyone.length > 0) {
      const dates = everyone.map(m => m.date).sort();
      events = (await client.query(EVENTS_SQL, [[...new Set(idsOf(everyone))], dates[0], addDays(dates[dates.length - 1], days)])).rows;
    }
    const gained = await patterns(client, context.id, { movers: measured.joiners, events, eventType: 'Added', days, holding: false });
    const lost = await patterns(client, context.id, { movers: measured.leavers, events, eventType: 'Removed', days, holding: true });

    const resourceIds = [...new Set([...gained.resourceIds, ...lost.resourceIds])];
    const known = resourceIds.length === 0 ? new Map()
      : new Map((await client.query(RESOURCES_SQL, [resourceIds])).rows.map(r => [r.id, r]));
    const g = named(gained.rows, known, limit);
    const l = named(lost.rows, known, limit);
    return {
      rootId: gained.rootId ?? lost.rootId,
      window: { days, since, logSince: logSince ? new Date(logSince).toISOString() : null },
      other,
      joiners: side(joiners, measured.joiners),
      leavers: side(leavers, measured.leavers),
      gained: { total: g.total, truncated: g.truncated, others: gained.others, patterns: g.rows },
      lost: { total: l.total, truncated: l.truncated, others: lost.others, patterns: l.rows },
    };
  });
}
