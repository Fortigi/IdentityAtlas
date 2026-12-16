// Wording for the access to re-evaluate of a unit (GET /api/contexts/:id/reevaluation).
// The API decides what is flagged and why; these group and word its answer.

import { formatUtcDay } from '@ui/utils/formatters';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The flags per person, in the order the API gave them (strongest link first):
 * a person comes where their first flag is. Pure.
 */
export function groupByPerson(flags) {
  const people = new Map();
  for (const f of flags) {
    if (!people.has(f.identityId)) {
      people.set(f.identityId, { identityId: f.identityId, displayName: f.displayName, left: f.left, daysSince: f.daysSince, next: f.next, flags: [] });
    }
    people.get(f.identityId).flags.push(f);
  }
  return [...people.values()];
}

/** How many left, how many of them are considered, and what came of it. */
export function reevaluationSummary(data) {
  const { former, grace, total, explained } = data;
  if (former.total === 0) return 'According to the HR source nobody has left this unit.';
  const left = `${plural(former.total, 'person has', 'people have')} left this unit according to the HR source`;
  const waiting = former.inGrace > 0 ? `; ${former.inGrace} left less than ${plural(grace, 'day', 'days')} ago and ${former.inGrace === 1 ? 'is' : 'are'} not considered yet` : '';
  if (former.considered === 0) return `${left}${waiting}.`;
  const found = total === 0
    ? 'None of them still holds anything that belongs to this unit alone.'
    : `${plural(total, 'holding', 'holdings')} to re-evaluate.`;
  const others = explained > 0 ? ` ${plural(explained, 'other holding is', 'other holdings are')} explained by a unit they are in now.` : '';
  return `${left}${waiting}. ${found}${others}`;
}

/** When the person left, and where the record has them after. */
export function departureText(person) {
  const days = person.daysSince === 0 ? 'today' : `${plural(person.daysSince, 'day', 'days')} ago`;
  const when = `Left ${days} (${formatUtcDay(person.left)})`;
  if (!person.next) return `${when}; the record ends there`;
  const where = person.next.department || (person.next.managerName ? `the team of ${person.next.managerName}` : null);
  return where ? `${when}, to ${where}` : when;
}

/** How the person's accounts hold it: directly, through a group, or both. */
export function heldText(accounts) {
  const kinds = new Set(accounts.map(a => a.assignmentType));
  const parts = [];
  if (kinds.has('Direct')) parts.push('directly');
  if (kinds.has('Indirect')) parts.push('through a group');
  const how = parts.join(' and ') || '—';
  return accounts.length > 1 ? `${how}, on ${accounts.length} accounts` : how;
}

/** The lines under the list when the answer was cut off. */
export function truncationNotes(data) {
  const notes = [];
  if (data.truncated) notes.push(`The first ${data.flags.length} of ${data.total} holdings are listed.`);
  if (data.resourcesTruncated) notes.push(`Only the ${data.resources} most strongly linked resources were examined.`);
  return notes;
}
