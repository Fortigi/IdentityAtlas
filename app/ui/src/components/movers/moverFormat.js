// Wording for the movers of a unit (GET /api/contexts/:id/movers). The API
// counts and scores; these turn its answer into text and derive no fact.

import { formatDateOnly, formatUtcDay } from '@ui/utils/formatters';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const people = (n) => plural(n, 'person', 'people');

/** How many joined and left, and over what period. */
export function moversSummary({ joiners, leavers, window, other }) {
  const where = other ? ` from or to ${other.displayName}` : '';
  if (joiners.total === 0 && leavers.total === 0) return `Nobody joined or left${where} in the last ${window.since} days, according to the HR source.`;
  return `${people(joiners.total)} joined and ${people(leavers.total)} left${where} in the last ${window.since} days, according to the HR source.`;
}

/**
 * What can be said about access after those moves: nothing without a log, else
 * how many moves the log reaches and from when.
 */
export function measuredNote({ joiners, leavers, window }) {
  if (!window.logSince) return 'No source has delivered a log of access changes yet, so what they gained and lost is not known.';
  const all = joiners.total + leavers.total;
  const measured = joiners.measured + leavers.measured;
  const since = `The log of access changes starts on ${formatDateOnly(window.logSince)}`;
  if (measured === all) return `${since}; changes within ${window.days} days after a move are counted.`;
  return `${since}: ${measured} of the ${all} moves are recent enough to measure. Changes within ${window.days} days after a move are counted.`;
}

/** Where the record has a person before or after the unit; `none` when it has nothing there. */
export function placeText(place, none) {
  if (!place) return none;
  if (place.department) return place.department;
  return place.managerName ? `Team of ${place.managerName}` : 'Elsewhere';
}

/** How long after the move the change typically came. */
export function delayText(medianDays) {
  if (medianDays === null || medianDays === undefined) return '—';
  if (medianDays === 0) return 'The same day';
  return `After ${plural(Math.round(medianDays), 'day', 'days')}`;
}

/** The exceptions to name in the cell, and how many more there are. */
export function shownExceptions(pattern, max = 5) {
  const names = pattern.exceptions.slice(0, max);
  return { names, more: pattern.exceptionsTotal - names.length };
}

/** A mover's day, as the HR source states it. */
export const moveDay = (mover) => formatUtcDay(mover.date);
