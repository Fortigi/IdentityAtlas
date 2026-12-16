// Access periods of accounts, derived from the events a source's log records
// (AssignmentEvents, migration 133) and what the accounts hold today.
//
// Nothing here is stored. An event says "added" or "removed" at a moment; a
// period is an Added paired with the next Removed for the same account, resource
// and assignment type. Where the log does not reach, the end of a period is left
// open and marked as not known, never guessed:
//
//   Added … Removed               a closed period, both ends known
//   Added, still held             the current period, start known
//   Added, no longer held         ended, but when is not in the log
//   Removed without an Added      it ended then; the start is before the log
//   held, no event at all         the current period, start before the log
//
// All functions are pure.

/** One account holding one resource one way. */
export const holdingKey = (h) => `${h.principalId}|${h.resourceId}|${h.assignmentType}`;

const time = (value) => new Date(value).getTime();

// In time order. At the same instant an Added goes before a Removed: an account
// added and removed in one step held it for no time at all, which is what the
// log says; the reverse reading would invent a period that is still open.
function inOrder(a, b) {
  return time(a.occurredAt) - time(b.occurredAt) || a.eventType.localeCompare(b.eventType);
}

const iso = (value) => new Date(value).toISOString();

function period(first, over) {
  return {
    principalId: first.principalId, resourceId: first.resourceId, assignmentType: first.assignmentType,
    from: null, to: null, startKnown: false, endKnown: false, current: false, startedBy: null, endedBy: null,
    ...over,
  };
}

/**
 * The periods of ONE holding (same account, resource and assignment type).
 * @param {object[]} events its events, any order
 * @param {boolean} held whether the account holds it today
 */
export function periodsOfHolding(events, held) {
  // Without an event there is nothing to say which holding this is.
  if (events.length === 0) return [];
  const periods = [];
  let open = null;
  for (const e of [...events].sort(inOrder)) {
    if (e.eventType === 'Added') {
      // A second Added while one is open adds nothing: the earlier start stands.
      open ??= period(e, { from: iso(e.occurredAt), startKnown: true, startedBy: e.actorName || null });
    } else if (open) {
      periods.push({ ...open, to: iso(e.occurredAt), endKnown: true, endedBy: e.actorName || null });
      open = null;
    } else {
      periods.push(period(e, { to: iso(e.occurredAt), endKnown: true, endedBy: e.actorName || null }));
    }
  }
  if (open) periods.push({ ...open, current: held });
  else if (held) periods.push(period(events[0], { current: true }));
  return periods;
}

/**
 * Every period of a set of accounts.
 * @param {object[]} events AssignmentEvents rows: principalId, resourceId, assignmentType, eventType, occurredAt, actorName
 * @param {object[]} holdings what the accounts hold today: principalId, resourceId, assignmentType
 */
export function accessPeriods(events, holdings) {
  const byKey = new Map();
  for (const e of events) {
    const key = holdingKey(e);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(e);
  }
  const held = new Map(holdings.map(h => [holdingKey(h), h]));
  const periods = [];
  for (const [key, list] of byKey) periods.push(...periodsOfHolding(list, held.has(key)));
  // Held today, and the log says nothing about it: it started before the log.
  for (const [key, h] of held) if (!byKey.has(key)) periods.push(period(h, { current: true }));
  return periods.sort(newestFirst);
}

// The moment a period is known by: its end, else its start; none when neither is known.
const anchor = (p) => p.to || p.from;

// Dated periods first, the latest change on top; then what has no date at all.
function newestFirst(a, b) {
  const [x, y] = [anchor(a), anchor(b)];
  if (x && y) return y.localeCompare(x) || holdingKey(a).localeCompare(holdingKey(b));
  if (x || y) return x ? -1 : 1;
  return holdingKey(a).localeCompare(holdingKey(b));
}

/** How many periods run now, how many ended, and how many have a start the source states. */
export function countPeriods(periods) {
  return {
    current: periods.filter(p => p.current).length,
    ended: periods.filter(p => !p.current).length,
    startKnown: periods.filter(p => p.startKnown).length,
  };
}
