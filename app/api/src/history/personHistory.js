// The history of one person: where they worked (EmploymentPeriods, as the HR
// source states it) and what their accounts held (access periods derived from
// AssignmentEvents and today's assignments, history/accessPeriods.js).
// Read-only; nothing is stored.

import { accessPeriods, countPeriods } from './accessPeriods.js';

/** At most this many access periods in one answer; `truncated` says when more exist. */
export const PERIOD_LIMIT = 2000;

const ACCOUNTS_SQL = `
  SELECT m."principalId" AS id, COALESCE(m."displayName", p."displayName") AS "displayName", s."displayName" AS system
    FROM "IdentityMembers" m
    LEFT JOIN "Principals" p ON p.id = m."principalId"
    LEFT JOIN "Systems" s ON s.id = p."systemId"
   WHERE m."identityId" = $1
   ORDER BY 2, 1`;

const EMPLOYMENT_SQL = `
  SELECT ep."validFrom"::text AS "validFrom", ep."validTo"::text AS "validTo", ep.department, ep."contextId", ep."jobTitle",
         ep."employeeType", ep."companyName", ep."managerIdentityId", mgr."displayName" AS "managerName", s."displayName" AS system
    FROM "EmploymentPeriods" ep
    LEFT JOIN "Identities" mgr ON mgr.id = ep."managerIdentityId"
    LEFT JOIN "Systems" s ON s.id = ep."systemId"
   WHERE ep."identityId" = $1
   ORDER BY ep."validFrom" DESC, ep.id`;

const EVENTS_SQL = `
  SELECT e."principalId", e."resourceId", e."assignmentType", e."eventType", e."occurredAt", e."actorName", e."resourceName"
    FROM "AssignmentEvents" e
   WHERE e."principalId" = ANY($1::uuid[])`;

// What the accounts hold themselves today. Indirect holdings follow from a group
// and have no event of their own: the group's membership has.
const HOLDINGS_SQL = `
  SELECT ra."principalId", ra."resourceId", ra."assignmentType"
    FROM "ResourceAssignments" ra
   WHERE ra."principalId" = ANY($1::uuid[]) AND ra."deletedAt" IS NULL AND ra."assignmentType" IN ('Direct','Eligible')`;

const RESOURCES_SQL = `
  SELECT r.id, r."displayName", r."resourceType", r."deletedAt" IS NOT NULL AS deleted
    FROM "Resources" r WHERE r.id = ANY($1::uuid[])`;

function employmentRow(r) {
  return {
    validFrom: r.validFrom, validTo: r.validTo, department: r.department, contextId: r.contextId, jobTitle: r.jobTitle,
    employeeType: r.employeeType, companyName: r.companyName, system: r.system,
    manager: r.managerIdentityId ? { id: r.managerIdentityId, displayName: r.managerName } : null,
  };
}

/**
 * The resource of a period as a reader can show it: the record we hold, else the
 * name the source's log gave (a group deleted before the first crawl), else its id.
 */
export function resourceOf(resourceId, known, logNames) {
  const r = known.get(resourceId);
  if (r) return { id: r.id, displayName: r.displayName, resourceType: r.resourceType, deleted: r.deleted, known: true };
  return { id: resourceId, displayName: logNames.get(resourceId) || resourceId, resourceType: null, deleted: true, known: false };
}

/** The first moment the source's log reaches for these accounts; null without events. */
export function earliestEvent(events) {
  if (events.length === 0) return null;
  return new Date(Math.min(...events.map(e => new Date(e.occurredAt).getTime()))).toISOString();
}

/**
 * @param {{ query: Function }} db
 * @param {string} identityId an existing person
 * @returns {Promise<{ accounts, employment, access, counts, sourcedSince, truncated }>}
 */
export async function loadPersonHistory(db, identityId) {
  const accounts = (await db.query(ACCOUNTS_SQL, [identityId])).rows;
  const employment = (await db.query(EMPLOYMENT_SQL, [identityId])).rows.map(employmentRow);
  const ids = accounts.map(a => a.id);
  if (ids.length === 0) {
    return { accounts, employment, access: [], counts: countPeriods([]), sourcedSince: null, truncated: false };
  }
  const events = (await db.query(EVENTS_SQL, [ids])).rows;
  const holdings = (await db.query(HOLDINGS_SQL, [ids])).rows;
  const periods = accessPeriods(events, holdings);
  const shown = periods.slice(0, PERIOD_LIMIT);

  const resourceIds = [...new Set(shown.map(p => p.resourceId))];
  const known = new Map((await db.query(RESOURCES_SQL, [resourceIds])).rows.map(r => [r.id, r]));
  const logNames = new Map(events.filter(e => e.resourceName).map(e => [e.resourceId, e.resourceName]));
  const access = shown.map(({ resourceId, ...p }) => ({ resource: resourceOf(resourceId, known, logNames), ...p }));

  return {
    accounts, employment, access, counts: countPeriods(periods),
    sourcedSince: earliestEvent(events), truncated: periods.length > PERIOD_LIMIT,
  };
}
