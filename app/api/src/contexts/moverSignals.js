// The timing signal of the correlation API, as pure functions: who joined and who
// left a unit, what they gained or lost within a window after the move, and how
// that compares with everyone who did not move (contexts/movers.js reads the data).
//
//   a joiner   a person whose stint in the unit started within the look-back
//   a leaver   a person whose stint ended within it
//   gained     the last event on a resource, on the day of the move or within
//              `days` days after it, on one of the person's accounts, is an Added
//   lost       it is a Removed
//
// A move is only measured when the source's log reaches its window: a person who
// joined two years before the log starts tells nothing about what joiners gain.
//
// The strength is the one the holding signal uses (resourceLinks.js): cautious,
// so two of two movers is not a pattern. Dates are 'YYYY-MM-DD' text, in UTC.

import { scoreShares, compareLinks, DEFAULT_LIMIT, MAX_LIMIT } from './resourceLinks.js';

/** Days after a move in which a change counts as following from it. */
export const DEFAULT_DAYS = 90;
export const MAX_DAYS = 365;
/** How far back a move may lie, in days. */
export const DEFAULT_SINCE = 365;
export const MAX_SINCE = 3650;
/** A resource is reported when at least this many movers gained (or lost) it. */
export const MIN_MOVERS = 2;
/** At most this many joiners and this many leavers are measured, the latest first. */
export const MOVER_LIMIT = 500;
/** At most this many people are named as exceptions per resource. */
export const EXCEPTION_LIMIT = 50;

const DAY_MS = 86400000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clamp = (value, fallback, max) => {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? fallback : Math.min(Math.max(n, 1), max);
};

/** ?days (90, max 365), ?since (365, max 3650), ?limit (50, max 200), ?other (a context id). Pure. */
export function parseMoversQuery(query = {}) {
  const other = query.other === undefined || query.other === '' ? null : String(query.other);
  if (other !== null && !UUID_RE.test(other)) return { error: 'other must be a context id' };
  return {
    days: clamp(query.days, DEFAULT_DAYS, MAX_DAYS),
    since: clamp(query.since, DEFAULT_SINCE, MAX_SINCE),
    limit: clamp(query.limit, DEFAULT_LIMIT, MAX_LIMIT),
    other,
  };
}

/** A 'YYYY-MM-DD' day as a count of days, so two days can be subtracted. */
export const dayNumber = (day) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
/** The UTC day a moment falls on, as the same count. */
export const dayOf = (moment) => Math.floor(new Date(moment).getTime() / DAY_MS);
/** The day `n` days from a 'YYYY-MM-DD' day, as text. */
export const addDays = (day, n) => new Date((dayNumber(day) + n) * DAY_MS).toISOString().slice(0, 10);

// Where the record has the person before or after the unit: null when it has nothing there.
function place(row, prefix) {
  if (!row[`${prefix}Known`]) return null;
  return {
    department: row[`${prefix}Department`] ?? null,
    contextId: row[`${prefix}ContextId`] ?? null,
    managerIdentityId: row[`${prefix}ManagerIdentityId`] ?? null,
    managerName: row[`${prefix}ManagerName`] ?? null,
  };
}

// The latest move per person first; a person who came twice counts once, by the latest.
function latestPerPerson(moves) {
  const seen = new Set();
  return moves
    .sort((a, b) => b.date.localeCompare(a.date) || String(a.displayName).localeCompare(String(b.displayName)) || a.identityId.localeCompare(b.identityId))
    .filter(m => !seen.has(m.identityId) && seen.add(m.identityId));
}

/**
 * The stints of a unit → who joined and who left within the look-back.
 * `other` narrows both to the moves from (joiners) or to (leavers) that context. Pure.
 * @param {object[]} rows identityId, displayName, from, to, open, prev…, next…
 * @param {{ today: string, since: number, other?: string|null }} opts
 */
export function splitMovers(rows, { today, since, other = null }) {
  const earliest = addDays(today, -since);
  const within = (day) => day >= earliest && day <= today;
  const joiners = [];
  const leavers = [];
  for (const r of rows) {
    const who = { identityId: r.identityId, displayName: r.displayName ?? '' };
    const from = place(r, 'prev');
    const to = place(r, 'next');
    if (within(r.from) && (!other || from?.contextId === other)) joiners.push({ ...who, date: r.from, from });
    if (!r.open && r.to && within(r.to) && (!other || to?.contextId === other)) leavers.push({ ...who, date: r.to, to });
  }
  return { joiners: latestPerPerson(joiners), leavers: latestPerPerson(leavers) };
}

/** Whether the log reaches the window after this move: its last day is not before the log starts. Pure. */
export function isMeasurable(mover, days, logSince) {
  return logSince !== null && dayNumber(mover.date) + days >= dayOf(logSince);
}

// Events in time order; at the same moment a removal comes first, so a group that
// was rebuilt (removed and added back in one go) ends as held.
const inOrder = (a, b) => new Date(a.occurredAt) - new Date(b.occurredAt) || b.eventType.localeCompare(a.eventType);

function groupByPerson(events) {
  const byPerson = new Map();
  for (const e of events) {
    if (!byPerson.has(e.identityId)) byPerson.set(e.identityId, []);
    byPerson.get(e.identityId).push(e);
  }
  return byPerson;
}

// One person's last event per resource inside the window that starts on day `moved`.
function lastInWindow(events, moved, days) {
  const last = new Map();
  for (const e of [...events].sort(inOrder)) {
    const after = dayOf(e.occurredAt) - moved;
    if (after >= 0 && after <= days) last.set(e.resourceId, { eventType: e.eventType, after });
  }
  return last;
}

/**
 * What the movers gained (eventType 'Added') or lost ('Removed') in their window.
 * It is the net change that counts: the last event on a resource inside the window
 * decides, so access that was removed and given back is not a loss.
 * @returns {Map<string, { identityId: string, days: number }[]>} per resource: who, and how many days after the move
 */
export function changesAfterMove(movers, events, { eventType, days }) {
  const byPerson = groupByPerson(events);
  const out = new Map();
  for (const m of movers) {
    const last = lastInWindow(byPerson.get(m.identityId) || [], dayNumber(m.date), days);
    for (const [resourceId, change] of last) {
      if (change.eventType !== eventType) continue;
      if (!out.has(resourceId)) out.set(resourceId, []);
      out.get(resourceId).push({ identityId: m.identityId, days: change.after });
    }
  }
  return out;
}

/** The middle value; the mean of the two middle ones for an even count; null for none. Pure. */
export function median(numbers) {
  if (numbers.length === 0) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The resources enough movers changed, the most common first. Pure. */
export function candidateResources(changes, limit) {
  return [...changes]
    .filter(([, cases]) => cases.length >= MIN_MOVERS)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([resourceId]) => resourceId);
}

/**
 * One resource's numbers: `changed` of the `of` measured movers gained (or lost)
 * it, typically after `medianDays`; `otherChanged` of the `others` did in the
 * same span without moving. Pure.
 */
export function scoreChange(cases, measured, otherChanged, others) {
  const { holders, otherHolders, ...rest } = scoreShares({ holders: cases.length, otherHolders: otherChanged }, measured, others);
  return { changed: holders, of: measured, otherChanged: otherHolders, others, ...rest, medianDays: median(cases.map(c => c.days)) };
}

/**
 * The movers who differ from the pattern, capped: joiners who do not hold the
 * resource now (`holding: false`), or leavers who still do (`holding: true`). Pure.
 */
export function exceptionsOf(movers, holders, holding) {
  const all = movers.filter(m => holders.has(m.identityId) === holding);
  return {
    exceptions: all.slice(0, EXCEPTION_LIMIT).map(m => ({ identityId: m.identityId, displayName: m.displayName })),
    exceptionsTotal: all.length,
  };
}

/** Strongest first; equal strength: the larger gap, then the name. Pure. */
export const byPattern = (a, b) => compareLinks(a, b)
  || String(a.displayName).localeCompare(String(b.displayName)) || String(a.resourceId).localeCompare(String(b.resourceId));
