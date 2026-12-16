// Wording for the history of a person (GET /api/identities/:id/history). The API
// states what is known; these turn it into text and never derive a fact.

import { formatDateOnly, formatUtcDay } from '@ui/utils/formatters';

/** An employment period as the HR source states it: calendar days, the end left open. */
export function employmentPeriod(p) {
  return `${formatUtcDay(p.validFrom)} – ${p.validTo ? formatUtcDay(p.validTo) : 'now'}`;
}

/** When an access period started; the source's log may begin later than the access did. */
export function accessFrom(p) {
  return p.startKnown ? formatDateOnly(p.from) : 'Before the log starts';
}

/** When an access period ended: still held, a date, or an end the log missed. */
export function accessUntil(p) {
  if (p.current) return 'Now';
  return p.endKnown ? formatDateOnly(p.to) : 'Not recorded';
}

/** Periods with at least one date the source states, and those held with no date at all. */
export function splitAccess(access) {
  const dated = [];
  const undated = [];
  for (const p of access) (p.from || p.to ? dated : undated).push(p);
  return { dated, undated };
}

/** The name of the account a period belongs to; its id when the account is not listed. */
export function accountName(accounts, principalId) {
  return accounts.find(a => a.id === principalId)?.displayName || principalId;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** One sentence on how much access history there is. */
export function accessSummary(counts) {
  const total = counts.current + counts.ended;
  if (total === 0) return 'No access is recorded for this person’s accounts.';
  return `${plural(total, 'access period', 'access periods')}: ${counts.current} held now, ${counts.ended} ended. `
    + `${counts.startKnown} ${counts.startKnown === 1 ? 'has' : 'have'} a start date from the source.`;
}

/** What a period's key is in a list: a group held twice has two periods. */
export function periodKey(p) {
  return [p.principalId, p.resource.id, p.assignmentType, p.from || '', p.to || ''].join('|');
}
