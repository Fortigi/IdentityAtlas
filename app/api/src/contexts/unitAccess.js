// What the people of a unit hold of the unit's own resources: the overview of a
// project (or any unit) that is held as people AND as resources (two contexts
// linked SameUnitAs, as an uploaded project list makes them). Its people down,
// each with the role they have in it (ContextMembers.roleNames); the resources
// of its resource half across; in each cell how that person holds it. Under
// each resource: how many people outside the unit hold it too.
//
// A person (Identity member) holds through any of their accounts; an account
// (Principal member) through itself. Holding is a current Direct, Indirect or
// Eligible assignment; ownership records are left out, as in the access graph.
// Read with GET /api/contexts/:id/unit-access (routes/contexts/unitAccess.js).

import { ASSIGNMENT_TYPES, assignmentTypeSqlList } from '../ingest/validation.js';

export const MAX_UNIT_PEOPLE = 200;
export const MAX_UNIT_RESOURCES = 100;

const PEOPLE_SQL = `
  SELECT cm."memberId" AS id, cm."memberType" AS "memberType", cm."roleNames",
         COALESCE(i."displayName", p."displayName", cm."memberId"::text) AS "displayName"
    FROM "ContextMembers" cm
    LEFT JOIN "Identities" i ON cm."memberType" = 'Identity' AND i.id = cm."memberId"
    LEFT JOIN "Principals" p ON cm."memberType" = 'Principal' AND p.id = cm."memberId"
   WHERE cm."contextId" = $1 AND cm."memberType" IN ('Identity', 'Principal')
   ORDER BY 4, 1
   LIMIT ${MAX_UNIT_PEOPLE + 1}`;

// The unit's resource halves (either side of the SameUnitAs link).
const RESOURCE_HALVES_SQL = `
  SELECT c.id, c."displayName"
    FROM "ContextRelationships" r
    JOIN "Contexts" c ON c.id = CASE WHEN r."contextId" = $1 THEN r."relatedContextId" ELSE r."contextId" END
   WHERE r."relationshipType" = 'SameUnitAs'
     AND (r."contextId" = $1 OR r."relatedContextId" = $1)
     AND c."targetType" = 'Resource'
   ORDER BY c."displayName", c.id`;

const RESOURCES_SQL = `
  SELECT DISTINCT res.id, res."displayName", res."resourceType", s."displayName" AS system
    FROM "ContextMembers" cm
    JOIN "Resources" res ON res.id = cm."memberId" AND res."deletedAt" IS NULL
    LEFT JOIN "Systems" s ON s.id = res."systemId"
   WHERE cm."contextId" = ANY($1::uuid[]) AND cm."memberType" = 'Resource'
   ORDER BY res."displayName", res.id
   LIMIT ${MAX_UNIT_RESOURCES + 1}`;

// Each member's live accounts: a person's through IdentityMembers, an account itself.
const ACCOUNTS_SQL = `
  SELECT im."identityId" AS "memberId", im."principalId"
    FROM "IdentityMembers" im
    JOIN "Principals" p ON p.id = im."principalId" AND p."deletedAt" IS NULL
   WHERE im."identityId" = ANY($1::uuid[])
  UNION
  SELECT p.id, p.id FROM "Principals" p WHERE p.id = ANY($1::uuid[]) AND p."deletedAt" IS NULL`;

// Current holds of the resources ($1) by live accounts; `join` adds a join.
const holdsOf = (join = '') => `
      FROM "ResourceAssignments" ra
      JOIN "Principals" p ON p.id = ra."principalId" AND p."deletedAt" IS NULL${join}
     WHERE ra."resourceId" = ANY($1::uuid[])
       AND ra."deletedAt" IS NULL
       AND ra."assignmentType" IN (${assignmentTypeSqlList()})`;

const ASSIGNMENTS_SQL = `
  SELECT ra."principalId", ra."resourceId", ra."assignmentType", ra.governed
  ${holdsOf()}
       AND ra."principalId" = ANY($2::uuid[])`;

// Per resource, the people (a person once, however many accounts) outside the unit holding it.
const OTHERS_SQL = `
  SELECT ra."resourceId", COUNT(DISTINCT COALESCE(im."identityId", ra."principalId"))::int AS others
  ${holdsOf(`
      LEFT JOIN "IdentityMembers" im ON im."principalId" = ra."principalId"`)}
       AND NOT (ra."principalId" = ANY($2::uuid[]))
       AND NOT (COALESCE(im."identityId", ra."principalId") = ANY($3::uuid[]))
   GROUP BY ra."resourceId"`;

// How a person holds a resource, the strongest of their accounts' rows: Direct
// before Indirect before Eligible; governed when any of those rows is.
//
// The order IS the vocabulary's order — assignment-types.json lists the values
// strongest first and says so (#1887 D13). A hand-kept map had to be edited for
// a fourth type and, until it was, left STRENGTH[…] undefined, every comparison
// in strongest() false, and whichever row arrived first the winner regardless of
// real strength. Ranking by position gives a new type a defined rank the day it
// is added; reordering the JSON re-ranks live assignments, which is why the test
// beside this pins today's Direct > Indirect > Eligible.
export const strengthRanks = (types = ASSIGNMENT_TYPES) =>
  Object.fromEntries(types.map((type, rank) => [type, rank]));
const STRENGTH = strengthRanks();
export function strongest(a, b) {
  if (!a) return b;
  const pick = STRENGTH[b.how] < STRENGTH[a.how] ? b : a;
  return { how: pick.how, governed: a.governed || b.governed };
}

/** The cells: memberId → resourceId → { how, governed }. Pure. */
export function holdingsByMember(assignments, accounts) {
  const membersOf = new Map();
  for (const a of accounts) {
    if (!membersOf.has(a.principalId)) membersOf.set(a.principalId, []);
    membersOf.get(a.principalId).push(a.memberId);
  }
  const out = {};
  for (const row of assignments) {
    for (const m of membersOf.get(row.principalId) ?? []) {
      out[m] ??= {};
      out[m][row.resourceId] = strongest(out[m][row.resourceId], { how: row.assignmentType, governed: !!row.governed });
    }
  }
  return out;
}

const roleNamesOf = (v) => (Array.isArray(v) ? v.filter(s => typeof s === 'string') : []);

/**
 * The overview of one context. `resourceContexts` is empty when the unit has no
 * resource half: the page then keeps its team overview.
 */
export async function loadUnitAccess(db, contextId) {
  const halves = (await db.query(RESOURCE_HALVES_SQL, [contextId])).rows;
  const empty = { resourceContexts: halves, people: [], resources: [], holdings: {}, others: {}, unheld: 0, truncated: false };
  if (!halves.length) return empty;
  const [peopleRows, resourceRows] = await Promise.all([
    db.query(PEOPLE_SQL, [contextId]).then(r => r.rows),
    db.query(RESOURCES_SQL, [halves.map(h => h.id)]).then(r => r.rows),
  ]);
  const people = peopleRows.slice(0, MAX_UNIT_PEOPLE).map(p => ({
    id: p.id, kind: p.memberType === 'Identity' ? 'identity' : 'user', displayName: p.displayName, roleNames: roleNamesOf(p.roleNames),
  }));
  const resources = resourceRows.slice(0, MAX_UNIT_RESOURCES);
  const truncated = peopleRows.length > MAX_UNIT_PEOPLE || resourceRows.length > MAX_UNIT_RESOURCES;
  if (!people.length || !resources.length) return { ...empty, people, resources, truncated };

  const memberIds = people.map(p => p.id);
  const resourceIds = resources.map(r => r.id);
  const accounts = (await db.query(ACCOUNTS_SQL, [memberIds])).rows;
  const accountIds = [...new Set(accounts.map(a => a.principalId))];
  const [assignments, others] = await Promise.all([
    db.query(ASSIGNMENTS_SQL, [resourceIds, accountIds]).then(r => r.rows),
    db.query(OTHERS_SQL, [resourceIds, accountIds, memberIds]).then(r => r.rows),
  ]);
  const holdings = holdingsByMember(assignments, accounts);
  const othersBy = Object.fromEntries(others.map(o => [o.resourceId, o.others]));
  const held = heldResources(resources, holdings, othersBy);
  return {
    resourceContexts: halves,
    people,
    resources: held,
    holdings,
    others: othersBy,
    unheld: resources.length - held.length,
    truncated,
  };
}

// The resources somebody holds, inside the unit or out. A resource nobody holds (a
// folder whose rights sit on its own permission entries) would be an empty column.
function heldResources(resources, holdings, others) {
  const inside = new Set(Object.values(holdings).flatMap(h => Object.keys(h)));
  return resources.filter(r => inside.has(r.id) || others[r.id] > 0);
}

export const UNIT_ACCESS_SQL = { PEOPLE_SQL, RESOURCE_HALVES_SQL, RESOURCES_SQL, ACCOUNTS_SQL, ASSIGNMENTS_SQL, OTHERS_SQL };
