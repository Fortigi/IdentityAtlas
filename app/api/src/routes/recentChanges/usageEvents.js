// Usage on the Timeline tab of an account and of a resource
// (docs/architecture/usage-evidence.md).
//
// The timeline shows what CHANGED. Usage is a different kind of fact: what was
// done with the access that was there. It is only added when the reader asks for it
// (?usage=1), and it is never counted with the changes.
//
// One event per observation row: an account, a resource, an activity type and an
// outcome, in one period. Two things the wording keeps apart:
//   - a counted row ("3 times") and a row that is only the latest moment a source
//     knows. The second says nothing about earlier days, and says so;
//   - done and refused. Being refused is evidence that someone tried.
//
// A resource's timeline also carries what happened below it (Contains edges), like
// its Activity tab: usage lands on the deepest resource the crawler knows.

import * as db from '../../db/connection.js';
import { BELOW_SCOPE } from '../details/activityQueries.js';
import { resourceCounterpartyKind } from './shared.js';

/** Most usage events one timeline carries. */
export const USAGE_EVENT_LIMIT = 500;

/** Which timelines can carry usage: the two an observation points at. */
export const USAGE_TIMELINE_KINDS = new Set(['user', 'resource']);

/**
 * How each activity type reads after a name ("Tessa read"). One entry per value of
 * the activity-types vocabulary; usageEvents.test.js fails when they differ.
 */
export const ACTIVITY_PAST = Object.freeze({
  SignIn: 'signed in',
  Read: 'read',
  Write: 'changed',
  Delete: 'deleted',
  Execute: 'ran',
  Administer: 'managed access',
});

const COLUMNS = `ao."principalId", ao."actorRef", ao."resourceId", ao."activityType", ao."outcome",
           ao."observationKind", ao."lastObservedAt", ao."eventCount",
           r."displayName" AS "resourceName", r."resourceType",
           p."displayName" AS "principalName"`;

const JOINS = `LEFT JOIN "Resources" r ON r.id = ao."resourceId"
      LEFT JOIN "Principals" p ON p.id = ao."principalId"`;

const IN_WINDOW = `ao."lastObservedAt" > now() - ($2::int || ' days')::interval`;

/** SQL: what one account did. $1 = principal id, $2 = days back, $3 = row limit. */
export function accountUsageSql() {
  return `
    SELECT ${COLUMNS}, false AS "below"
      FROM "ActivityObservations" ao
      ${JOINS}
     WHERE ao."principalId" = $1::uuid AND ${IN_WINDOW}
     ORDER BY ao."lastObservedAt" DESC
     LIMIT $3`;
}

/** SQL: what was done on one resource and below it. Same parameters, $1 = resource id. */
export function resourceUsageSql() {
  return `
    WITH RECURSIVE ${BELOW_SCOPE}
    SELECT ${COLUMNS}, (sc.depth > 0) AS "below"
      FROM scope sc
      JOIN "ActivityObservations" ao ON ao."resourceId" = sc.id
      ${JOINS}
     WHERE ${IN_WINDOW}
     ORDER BY ao."lastObservedAt" DESC
     LIMIT $3`;
}

const SQL = { user: accountUsageSql, resource: resourceUsageSql };

function past(row) {
  return ACTIVITY_PAST[row.activityType] || String(row.activityType || 'was active').toLowerCase();
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// On an account's timeline the other side is the resource. An account's own
// sign-in has none.
function accountSide(row) {
  const what = past(row);
  const name = row.resourceId ? (row.resourceName || row.resourceId) : null;
  const refused = row.outcome === 'Failure';
  const lead = refused ? `Refused (${what})` : capitalize(what);
  return {
    summary: name ? `${lead}: ${name}` : lead,
    counterpartyKind: name ? resourceCounterpartyKind(row.resourceType) : null,
    counterpartyId: row.resourceId || null,
    counterpartyLabel: name,
  };
}

// On a resource's timeline the other side is who did it: a matched account, the
// name the source logged, or nobody (a "last modified" without a "modified by").
function resourceSide(row) {
  const what = past(row);
  const name = row.principalId ? (row.principalName || row.principalId) : (row.actorRef || 'Unknown account');
  const where = row.below ? ' further down' : '';
  const refused = row.outcome === 'Failure';
  return {
    summary: refused ? `${name} was refused${where} (${what})` : `${name} ${what}${where}`,
    counterpartyKind: row.principalId ? 'user' : null,
    counterpartyId: row.principalId || null,
    counterpartyLabel: row.principalId ? name : null,
  };
}

// How much the row says: a count where the source counted, a caution where it
// only keeps the latest moment.
function usageDetail(row) {
  if (row.observationKind === 'LastKnown') return 'The latest moment the source knows; earlier use is not recorded.';
  if (row.eventCount === null || row.eventCount === undefined) return null;
  const n = Number(row.eventCount);
  if (!Number.isFinite(n)) return null;
  return n === 1 ? 'Once in this period.' : `${n} times in this period.`;
}

/**
 * One observation row → one timeline event.
 *
 * @param {'user'|'resource'} entityKind  whose timeline it is
 */
export function usageEvent(entityKind, row) {
  const side = entityKind === 'user' ? accountSide(row) : resourceSide(row);
  return {
    at: row.lastObservedAt,
    operation: row.outcome === 'Failure' ? 'refused' : 'used',
    eventKind: 'usage',
    ...side,
    detail: usageDetail(row),
  };
}

/**
 * The usage events of one account or resource, newest first; none for a kind of
 * timeline that carries no usage.
 */
export async function loadUsageEvents(entityKind, id, sinceDays) {
  const sql = SQL[entityKind];
  if (!sql) return [];
  const r = await db.query(sql(), [id, sinceDays, USAGE_EVENT_LIMIT]);
  return r.rows.map(row => usageEvent(entityKind, row));
}
