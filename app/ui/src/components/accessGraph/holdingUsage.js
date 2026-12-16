// Access graph — whether a permission the account holds is used, as words.
//
// The API puts `usage` on the rows it has an answer for (a permission that says
// where it applies and what it allows; app/api/src/usage/grantUsage.js):
//   { status: used | notUsed | notMeasured, lastSeen, events, usedTypes,
//     idleTypes, since, unmeasuredTypes }
//
// The wording never says more than the answer: "not used" always carries the day
// measuring started, a count appears only where the source counted, and what could
// not be measured is named as such, not as unused.

import { formatDateOnly } from '@ui/utils/formatters';
import { activityVerbs } from '@ui/components/activity/activity.helpers';

export const USAGE_LABELS = { used: 'Used', notUsed: 'Not used', notMeasured: 'Not measured' };
export const USAGE_ORDER = ['used', 'notUsed', 'notMeasured'];

/** The Use filter key of a holding; null for one that has no answer. */
export const usageKey = (h) => h.usage?.status || null;

function times(events) {
  if (events === null || events === undefined) return '';
  return Number(events) === 1 ? ' · once' : ` · ${events} times`;
}

/** The whole answer as one line, for a CSV cell: "Used; read, last 14 Dec 2026 · 3 times; Not seen since …: delete". */
export function usageLine(usage) {
  const text = usageText(usage);
  return text ? [text.main, text.detail, text.also].filter(Boolean).join('; ') : '';
}

/**
 * The answer in words: { key, main, detail, also }, or null without an answer.
 *   main    the verdict ("Used", "Not used since 15 Dec 2026", "Not measured");
 *   detail  when and how often it was used, or what could not be measured;
 *   also    on a used permission: what it allows on top, measured and not seen.
 *           A candidate to lower the permission.
 */
export function usageText(usage) {
  if (!usage) return null;
  if (usage.status === 'used') {
    return {
      key: 'used',
      main: 'Used',
      detail: `${activityVerbs(usage.usedTypes)}, last ${formatDateOnly(usage.lastSeen)}${times(usage.events)}`,
      also: usage.idleTypes?.length ? `Not seen since ${formatDateOnly(usage.since)}: ${activityVerbs(usage.idleTypes)}` : '',
    };
  }
  if (usage.status === 'notUsed') {
    return {
      key: 'notUsed',
      main: `Not used since ${formatDateOnly(usage.since)}`,
      detail: usage.unmeasuredTypes?.length ? `Not measured: ${activityVerbs(usage.unmeasuredTypes)}` : '',
      also: '',
    };
  }
  return { key: 'notMeasured', main: 'Not measured', detail: '', also: '' };
}
