// Who holds access at a resource and whether they use it — the pure part of the
// "Use of access" tab.
//
// The API (GET /api/resources/:id/holder-usage, app/api/src/usage/holderUsage.js)
// returns { place, forPermission, holders, counts, truncated }; a holder is
//   { principalId, displayName, principalType, grantId, grantName, grantType,
//     setOnId, setOnName, direct, usage }
// with `usage` the same answer the list of an account's holdings carries
// (accessGraph/holdingUsage.js), relative to the place.

import { safeCell } from '@ui/utils/excelHelpers';
import { USAGE_LABELS, usageLine } from '@ui/components/accessGraph/holdingUsage';

export const holderUsageUrl = (resourceId) => `/api/resources/${encodeURIComponent(resourceId)}/holder-usage`;

export const NO_HOLDERS = { place: null, forPermission: false, holders: [], truncated: false };

// The order somebody deciding reads in: what nobody uses first.
const USE_FIRST = ['notUsed', 'notMeasured', 'used'];

/** The list of an answer; none for a body without one (an older server, a proxy's error page). */
export const holdersOf = (data) => (Array.isArray(data?.holders) ? data.holders : []);

/** "Direct", or "Through a group" for what the account holds as a member of something. */
export const howHeld = (h) => (h.direct ? 'Direct' : 'Through a group');

/** The Use filter: All, then each answer that occurs, with how many rows it keeps. */
export function holderFacets(holders) {
  const options = [{ key: 'any', label: 'All', count: holders.length }];
  for (const key of USE_FIRST) {
    const count = holders.filter(h => h.usage?.status === key).length;
    if (count) options.push({ key, label: USAGE_LABELS[key], count });
  }
  return options;
}

/** The rows a filter keeps: by answer, and by a part of the account's or the permission's name. */
export function filterHolders(holders, { use = 'any', search = '' } = {}) {
  const q = search.trim().toLowerCase();
  return holders.filter(h => (use === 'any' || h.usage?.status === use)
    && (!q || `${h.displayName || ''} ${h.grantName || ''}`.toLowerCase().includes(q)));
}

/** One sentence on what the list is, naming the place. */
export function introText(data) {
  const place = data?.place?.displayName || 'this resource';
  if (data?.forPermission) {
    return `Who holds this permission, and whether they used it at ${place} or in anything below it.`;
  }
  return `Who can get into ${place}, and whether they did. Use is what was seen here or in anything below it.`;
}

/** The rows as CSV: every cell through the spreadsheet-formula guard. */
export function holdersCsv(rows) {
  const esc = (v) => `"${safeCell(String(v ?? '')).replace(/"/g, '""')}"`;
  const lines = ['Account,Permission,Set on,How it is held,Use'];
  for (const h of rows) {
    lines.push([h.displayName, h.grantName, h.setOnName || '', howHeld(h), usageLine(h.usage)].map(esc).join(','));
  }
  return lines.join('\r\n');
}
