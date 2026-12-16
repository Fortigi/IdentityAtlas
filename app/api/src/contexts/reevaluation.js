// Access to re-evaluate — the "action" layer on top of the correlation API
// (GET /api/contexts/:id/reevaluation): what former members of a unit still hold
// that is strongly linked to the unit, and that nothing else about them explains.
//
// A holding is flagged when all of these hold:
//   1  the resource is linked to the unit (the holding signal, resourceLinks.js:
//      its members hold it far more often than the rest of the tree)
//   2  the person has left the unit, according to the HR source's employment
//      history (employmentHistory.js), and does not sit in it now
//   3  the person is in no context that explains the resource either: no unit,
//      in any tree, whose members hold it clearly more often than the rest of
//      that tree (contextLinks.js). A unit under this one counts too, so someone
//      who moved to a team below it is not flagged.
//   4  the grace period has passed since they left. It is a fixed number of days
//      for now; the timing signal (movers.js) can supply the usual delay per
//      resource once the source's log holds enough removals.
//
// A flag is a signal for a reviewer, with the evidence it rests on. Nothing is
// stored and nothing is changed. Computed on request.

import { loadFormerEmployment } from './employmentHistory.js';
import { loadResourceLinks, LIVE, MAX_LIMIT, DEFAULT_LIMIT } from './resourceLinks.js';
import { loadContextLinks } from './contextLinks.js';
import { addDays, dayNumber } from './moverSignals.js';

/** Days after leaving before a holding is flagged. */
export const DEFAULT_GRACE = 30;
export const MAX_GRACE = 365;
/** At most this many linked resources that former members still hold are examined, the strongest link first. */
export const RESOURCE_LIMIT = 50;
/** A link of one of these levels makes a holding suspect; 'moderate' includes strong. */
export const FLAG_LEVELS = Object.freeze({ strong: ['strong'], moderate: ['strong', 'moderate'] });
/** A context explains a resource for its members from this level up: the benefit of the doubt. */
const EXPLAINING = FLAG_LEVELS.moderate;

const clamp = (value, fallback, min, max) => {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? fallback : Math.min(Math.max(n, min), max);
};

/** ?grace (30 days, 0–365), ?level ('strong', or 'moderate' to include those), ?limit (50, max 200). Pure. */
export function parseReevaluationQuery(query = {}) {
  const level = query.level === undefined || query.level === '' ? 'strong' : String(query.level);
  if (!Object.hasOwn(FLAG_LEVELS, level)) return { error: 'level must be strong or moderate' };
  return { grace: clamp(query.grace, DEFAULT_GRACE, 0, MAX_GRACE), level, limit: clamp(query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT) };
}

/**
 * The former members whose grace period has passed, and how many are still inside it.
 * A person who left on day D is considered from day D + grace on. Pure.
 */
export function pastGrace(former, today, grace) {
  const considered = [];
  let inGrace = 0;
  for (const person of former) {
    const days = dayNumber(today) - dayNumber(person.employment.to);
    if (days >= grace) considered.push({ ...person, daysSince: days });
    else inGrace += 1;
  }
  return { considered, inGrace };
}

// Which of these persons ($1) hold which of these resources ($2) now, on which account and how.
export const HELD_SQL = `
    SELECT im."identityId", ra."resourceId", ra."principalId", ra."assignmentType"
      FROM "IdentityMembers" im
      JOIN "ResourceAssignments" ra ON ra."principalId" = im."principalId" AND ${LIVE}
     WHERE im."identityId" = ANY($1::uuid[]) AND ra."resourceId" = ANY($2::uuid[])
     ORDER BY ra."assignmentType", ra."principalId"`;

// Which of these persons ($2) sit in which of these contexts ($1), themselves or
// through an account, in the context or in one under it.
export const MEMBERSHIP_SQL = `
    WITH RECURSIVE down AS (
      SELECT t.id AS top, t.id FROM unnest($1::uuid[]) AS t(id)
      UNION
      SELECT d.top, c.id FROM down d JOIN "Contexts" c ON c."parentContextId" = d.id
    ),
    who AS (
      SELECT p.id AS member, p.id AS "identityId" FROM unnest($2::uuid[]) AS p(id)
      UNION ALL
      SELECT im."principalId", im."identityId" FROM "IdentityMembers" im WHERE im."identityId" = ANY($2::uuid[])
    )
    SELECT DISTINCT d.top AS "contextId", w."identityId"
      FROM down d
      JOIN "ContextMembers" cm ON cm."contextId" = d.id
      JOIN who w ON w.member = cm."memberId"`;

/** Per person and resource: the accounts that hold it and how. Pure. */
export function groupHoldings(rows) {
  const out = new Map();
  for (const r of rows) {
    const key = `${r.identityId}|${r.resourceId}`;
    if (!out.has(key)) out.set(key, { identityId: r.identityId, resourceId: r.resourceId, accounts: [] });
    out.get(key).accounts.push({ principalId: r.principalId, assignmentType: r.assignmentType });
  }
  return [...out.values()];
}

const pct = (share) => `${Math.round(share * 100)}%`;
const ago = (days) => (days === 1 ? '1 day ago' : `${days} days ago`);

/** The flag's evidence as one readable line. Pure. */
export function explain({ person, link, unit }) {
  const elsewhere = link.otherShare === null ? '' : `, against ${pct(link.otherShare)} of the rest of its tree`;
  return `${link.displayName} is ${link.level === 'strong' ? 'strongly' : 'moderately'} linked to ${unit}: ${link.holders} of its ${link.members} members hold it (${pct(link.share)})${elsewhere}. `
    + `${person.displayName} left ${unit} ${ago(person.daysSince)} (${person.employment.to}) and is in no other unit whose members typically hold it.`;
}

/**
 * Holdings → flags and the count of those something else explains.
 * @param {object[]} holdings from groupHoldings
 * @param {Map<string, object>} people identityId → former member (with daysSince)
 * @param {Map<string, object>} links resourceId → the unit's link (with members)
 * @param {Map<string, Set<string>>} explained resourceId → identityIds a context explains it for
 * @param {string} unit the unit's name
 */
export function buildFlags(holdings, people, links, explained, unit) {
  const flags = [];
  let explainedCount = 0;
  for (const h of holdings) {
    if (explained.get(h.resourceId)?.has(h.identityId)) { explainedCount += 1; continue; }
    const person = people.get(h.identityId);
    const link = links.get(h.resourceId);
    flags.push({
      identityId: person.identityId, displayName: person.displayName,
      left: person.employment.to, daysSince: person.daysSince, next: person.employment.next,
      resource: { id: link.resourceId, displayName: link.displayName, resourceType: link.resourceType, system: link.system },
      link: { strength: link.strength, level: link.level, holders: link.holders, members: link.members, share: link.share, otherShare: link.otherShare },
      accounts: h.accounts,
      explanation: explain({ person, link, unit }),
    });
  }
  flags.sort((a, b) => b.link.strength - a.link.strength || b.daysSince - a.daysSince
    || a.displayName.localeCompare(b.displayName) || a.resource.id.localeCompare(b.resource.id) || a.identityId.localeCompare(b.identityId));
  return { flags, explained: explainedCount };
}

const empty = (extra) => ({ resources: 0, resourcesTruncated: false, explained: 0, total: 0, truncated: false, flags: [], ...extra });

// Per resource: the contexts that explain it (from a moderate link up).
async function explainingContexts(db, resources) {
  const out = new Map();
  for (const l of resources) {
    const { links: contexts } = await loadContextLinks(db, l.resourceId, { limit: MAX_LIMIT });
    out.set(l.resourceId, contexts.filter(c => EXPLAINING.includes(c.level)).map(c => c.contextId));
  }
  return out;
}

// Who of these persons sits in which of these contexts: contextId → Set(identityId).
async function membersOf(db, contextIds, identityIds) {
  const inContext = new Map();
  if (contextIds.length === 0) return inContext;
  for (const r of (await db.query(MEMBERSHIP_SQL, [contextIds, identityIds])).rows) {
    if (!inContext.has(r.contextId)) inContext.set(r.contextId, new Set());
    inContext.get(r.contextId).add(r.identityId);
  }
  return inContext;
}

/** Per resource: the holders some context explains it for. resourceId → Set(identityId). */
async function explainedHolders(db, resources, holdings) {
  const explaining = await explainingContexts(db, resources);
  const contextIds = [...new Set([...explaining.values()].flat())];
  const inContext = await membersOf(db, contextIds, [...new Set(holdings.map(h => h.identityId))]);
  return new Map([...explaining].map(([resourceId, ids]) => [
    resourceId, new Set(ids.flatMap(id => [...(inContext.get(id) || [])])),
  ]));
}

/**
 * @param {{ getPool: Function, query: Function }} db
 * @param {{ id: string, displayName: string, targetType: string }} context a context of persons
 * @param {object} query ?grace, ?level, ?limit (`{ error }` when one is not usable)
 * @param {string} [today] 'YYYY-MM-DD'; the UTC day by default
 */
export async function loadReevaluation(db, context, query, today = new Date().toISOString().slice(0, 10)) {
  const parsed = parseReevaluationQuery(query);
  if (parsed.error) return parsed;
  const { grace, level, limit } = parsed;

  const former = [...(await loadFormerEmployment(db, context)).values()];
  const { considered, inGrace } = pastGrace(former, today, grace);
  const base = { grace, level, since: addDays(today, -grace), former: { total: former.length, inGrace, considered: considered.length } };
  if (considered.length === 0) return { rootId: null, linked: 0, ...empty(base) };

  const all = await loadResourceLinks(db, context, { limit: MAX_LIMIT });
  const linked = all.links.filter(l => FLAG_LEVELS[level].includes(l.level)).map(l => ({ ...l, members: all.members }));
  if (linked.length === 0) return { rootId: all.rootId, linked: 0, ...empty(base) };

  const people = new Map(considered.map(p => [p.identityId, p]));
  const held = groupHoldings((await db.query(HELD_SQL, [[...people.keys()], linked.map(l => l.resourceId)])).rows);
  // The strongest links first; `linked` is in that order already.
  const heldIds = new Set(held.map(h => h.resourceId));
  const stillHeld = linked.filter(l => heldIds.has(l.resourceId));
  const examined = stillHeld.slice(0, RESOURCE_LIMIT);
  const links = new Map(examined.map(l => [l.resourceId, l]));
  const holdings = held.filter(h => links.has(h.resourceId));

  const explained = await explainedHolders(db, examined, holdings);
  const { flags, explained: explainedCount } = buildFlags(holdings, people, links, explained, context.displayName);
  return {
    rootId: all.rootId, linked: linked.length, ...base,
    resources: examined.length, resourcesTruncated: stillHeld.length > RESOURCE_LIMIT,
    explained: explainedCount, total: flags.length, truncated: flags.length > limit, flags: flags.slice(0, limit),
  };
}
