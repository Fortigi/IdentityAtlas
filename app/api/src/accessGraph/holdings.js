// Access graph — everything one account holds, as one list.
//
// The graph folds an account's crowd of groups into a stacked card and draws
// business-role and nested holdings on their own paths, so no one card is "all
// her groups". This list is: every current assignment of the account, each with
// how she has it —
//   direct     a Direct (or governed) assignment no business role of hers delivers
//   role       a Direct one a business role of hers Contains (the matview rule
//              the graph uses), `through` = those roles
//   nested     an Indirect one, `through` = what she holds that holds it
//   eligible   an Eligible one (PIM)
//   owner      an ownership record, listed as the resource it is about
// for the list, its filters and the CSV export under the access graph. Pure:
// the rows come from queries.js loadHoldingRows.

import { isOwnershipResourceType } from './edges.js';

export const HOLDINGS_MAX = 20000;

const sorted = (list) => [...(list || [])].filter(Boolean).sort((a, b) => a.localeCompare(b));

/** One SQL row → one list row: { id, label, type, system, how, through }. */
export function holdingRow(row) {
  const base = { id: row.id, label: row.label || row.id, type: row.type || null, system: row.system || null, through: [] };
  if (isOwnershipResourceType(row.type)) {
    const o = row.owned;
    return o ? { ...base, id: o.id, label: o.label || o.id, type: o.type || null, how: 'owner' } : { ...base, how: 'owner' };
  }
  if (row.assignmentType === 'Eligible') return { ...base, how: 'eligible' };
  if (row.assignmentType === 'Indirect') return { ...base, how: 'nested', through: sorted(row.through) };
  if (row.roles?.length) return { ...base, how: 'role', through: sorted(row.roles) };
  return { ...base, how: 'direct' };
}

/**
 * Everything the account holds: { holdings, truncated }. `load` reads the rows
 * (queries.js loadHoldingRows in production, a double in the tests), at most
 * HOLDINGS_MAX + 1 of them.
 */
export async function accountHoldings(principalId, load) {
  const rows = await load(principalId);
  const kept = rows.slice(0, HOLDINGS_MAX);
  return { holdings: kept.map(holdingRow), truncated: rows.length > kept.length };
}
