// Access graph — what was seen of a permission the account holds, as words.
//
// The API puts `usage` on the rows it has an answer for (a permission that says
// where it applies and what it allows; app/api/src/usage/grantUsage.js):
//   { status: used | notUsed | notMeasured, lastSeen, events, usedTypes,
//     idleTypes, since, unmeasuredTypes }
//
// The page states facts and draws no conclusion: what was seen and when, or that
// nothing was seen since measuring started, or that it is not measured. Something
// used twice a year can show nothing for months; whether that matters is the
// reader's call, so nothing here is coloured or called "unused".
import { formatDateOnly } from '@ui/utils/formatters';
import { activityVerbs } from '@ui/components/activity/activity.helpers';

export const USAGE_LABELS = { used: 'Seen', notUsed: 'Nothing seen', notMeasured: 'Not measured' };
export const USAGE_ORDER = ['used', 'notUsed', 'notMeasured'];

/** The Use filter key of a holding; null for one that has no answer. */
export const usageKey = (h) => h.usage?.status || null;

function times(events) {
  if (events === null || events === undefined) return '';
  return Number(events) === 1 ? ' · once' : ` · ${events} times`;
}

/** The whole answer as one line, for a CSV cell: "Last seen 14 Dec 2026; read · 3 times; Nothing seen of delete, measured since …". */
export function usageLine(usage) {
  const text = usageText(usage);
  return text ? [text.main, text.detail, text.also].filter(Boolean).join('; ') : '';
}

/**
 * The answer in words: { key, main, detail, also }, or null without an answer.
 *   main    what was seen ("Last seen 14 Dec 2026", "Nothing seen", "Not measured");
 *   detail  what was seen and how often, or since when it is measured;
 *   also    on a permission with activity: what else it allows that was measured
 *           and not seen.
 */
export function usageText(usage) {
  if (!usage) return null;
  if (usage.status === 'used') {
    return {
      key: 'used',
      main: `Last seen ${formatDateOnly(usage.lastSeen)}`,
      detail: `${activityVerbs(usage.usedTypes)}${times(usage.events)}`,
      also: usage.idleTypes?.length ? `Nothing seen of ${activityVerbs(usage.idleTypes)}, measured since ${formatDateOnly(usage.since)}` : '',
    };
  }
  if (usage.status === 'notUsed') {
    const unmeasured = usage.unmeasuredTypes?.length ? `; not measured: ${activityVerbs(usage.unmeasuredTypes)}` : '';
    return { key: 'notUsed', main: 'Nothing seen', detail: `Measured since ${formatDateOnly(usage.since)}${unmeasured}`, also: '' };
  }
  return { key: 'notMeasured', main: 'Not measured', detail: '', also: '' };
}
