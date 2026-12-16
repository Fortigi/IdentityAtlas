// Wording for the Activity tab (docs/architecture/usage-evidence.md). Pure: the
// components only lay out what these return.
//
// Two things the wording must never blur: a count exists only where the source
// counted events ("last seen" alone is no count), and "nothing seen" means "not
// used" only where the source was able to see it.

import { formatDateOnly } from '@ui/utils/formatters';

/** How each activity type reads in a sentence and in a table cell. */
export const ACTIVITY_LABELS = {
  SignIn: 'Signed in',
  Read: 'Read',
  Write: 'Changed',
  Delete: 'Deleted',
  Execute: 'Ran',
  Administer: 'Managed access',
};

/** Each activity type as something a permission allows ("can read, change"). */
export const ACTIVITY_VERBS = {
  SignIn: 'sign in',
  Read: 'read',
  Write: 'change',
  Delete: 'delete',
  Execute: 'run',
  Administer: 'manage access',
};

/** "read, change, delete" for a list of activity types; an unknown type reads as itself, in lower case. */
export function activityVerbs(types) {
  return (types || []).map(t => ACTIVITY_VERBS[t] || String(t).toLowerCase()).join(', ');
}

/** The label of an activity type; a type this build does not know reads as itself. */
export function activityLabel(type) {
  return ACTIVITY_LABELS[type] || type || '';
}

/**
 * How often, as counted by the source: "7 times since 14 Dec 2026", or null when
 * the source keeps only a latest moment (then there is nothing to count).
 */
export function countText(count, countedFrom) {
  if (count === null || count === undefined) return null;
  const times = Number(count) === 1 ? 'once' : `${count} times`;
  return countedFrom ? `${times} since ${formatDateOnly(countedFrom)}` : times;
}

/** Who a row of a resource's tab is about: a matched account, a logged name, or nobody. */
export function actorOf(row) {
  if (row.principalId) return { kind: 'account', label: row.displayName || row.principalId };
  if (row.actorRef) return { kind: 'unmatched', label: row.actorRef };
  return { kind: 'unknown', label: 'Unknown account' };
}

/** A stable React key for a row of either tab. */
export function rowKey(row) {
  return [row.resourceId, row.principalId, row.actorRef, row.activityType].map(v => v ?? '').join('|');
}

const KIND_TEXT = {
  Events: 'counted per day',
  LastKnown: 'latest moment only',
  Summary: 'totals over a period',
};

/**
 * One coverage declaration as a sentence: what is measured, how, since when, and
 * where the declaration comes from when that is not this resource.
 */
export function coverageText(coverage) {
  const parts = [`${activityLabel(coverage.activityType)}: measured since ${formatDateOnly(coverage.coveredFrom)}`];
  const how = KIND_TEXT[coverage.observationKind];
  if (how) parts.push(how);
  if (coverage.actorsKnown === false) parts.push('without who did it');
  if (coverage.scope === 'above' && coverage.declaredOnName) parts.push(`as part of ${coverage.declaredOnName}`);
  if (coverage.scope === 'system') parts.push('for the whole system');
  return parts.join(', ');
}

/**
 * The sentence shown when a resource's tab has no rows. Without coverage, an empty
 * list says nothing about use; with it, it says "not used since".
 */
export function emptyResourceText(coverage) {
  if (!coverage || coverage.length === 0) {
    return 'No activity recorded. Usage of this resource is not measured, so this does not mean it is unused.';
  }
  const earliest = coverage.map(c => c.coveredFrom).filter(Boolean).sort()[0];
  return earliest
    ? `No activity seen since ${formatDateOnly(earliest)}, when measuring started.`
    : 'No activity seen.';
}
