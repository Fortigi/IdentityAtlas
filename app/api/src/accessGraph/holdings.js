// Access graph — everything one account holds, as one list.
//
// The graph folds an account's crowd of groups into a stacked card and draws
// business-role and nested holdings on their own paths, so no one card is "all
// her groups". This list is: every current assignment of the account, each with
// how she has it —
//   direct     a Direct (or governed) assignment no business role of hers delivers
//   role       a Direct one a business role of hers Contains (the matview rule
//              the graph uses), `through` = those roles
//   nested     an Indirect one, `through` = what she holds that holds it: a
//              group of hers that is a member of it, or a chain of GrantsAccessTo
//              links from something she holds directly ("Ops → itil")
//   eligible   an Eligible one (PIM)
//   owner      an ownership record, listed as the resource it is about
// for the list, its filters and the CSV export under the access graph. Pure:
// the rows and links come from queries.js loadHoldingRows.

import { isOwnershipResourceType } from './edges.js';

export const HOLDINGS_MAX = 20000;
export const PATH_SEPARATOR = ' → ';

const sorted = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b));

/**
 * One SQL row → one list row: { id, label, type, system, how, through }, plus
 * syncedFrom { id, label, system } for a copy of a group in another system.
 * `granted` = its GrantsAccessTo paths.
 */
export function holdingRow(row, granted = []) {
  const base = { id: row.id, label: row.label || row.id, type: row.type || null, system: row.system || null, through: [],
    ...(row.syncedFrom ? { syncedFrom: row.syncedFrom } : {}) };
  if (isOwnershipResourceType(row.type)) {
    const o = row.owned;
    return o ? { ...base, id: o.id, label: o.label || o.id, type: o.type || null, how: 'owner' } : { ...base, how: 'owner' };
  }
  if (row.assignmentType === 'Eligible') return { ...base, how: 'eligible' };
  if (row.assignmentType === 'Indirect') return { ...base, how: 'nested', through: sorted([...(row.through || []), ...granted]) };
  if (row.roles?.length) return { ...base, how: 'role', through: sorted(row.roles) };
  return { ...base, how: 'direct' };
}

/**
 * The GrantsAccessTo paths from what she holds directly: Map resourceId →
 * ["Root → … → parent", …], one shortest path per root that reaches it.
 * `links` = [{ parent, child, parentLabel }], `roots` = the ids she holds
 * directly. A root reached from another root still gets its own entry; the
 * caller only reads the entries of Indirect holdings.
 */
export function grantPaths(links, roots) {
  const children = new Map();
  const label = new Map();
  for (const l of links) {
    push(children, l.parent, l.child);
    label.set(l.parent, l.parentLabel || l.parent);
  }
  const out = new Map();
  for (const root of roots) {
    if (children.has(root)) walkFrom(root, children, label, out);
  }
  return out;
}

function push(map, key, value) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
}

// Breadth-first from one root, so each node gets its shortest chain from it.
function walkFrom(root, children, label, out) {
  const via = new Map([[root, label.get(root)]]); // node → path up to and including it
  const queue = [root];
  while (queue.length) {
    const node = queue.shift();
    for (const child of children.get(node) || []) {
      if (via.has(child)) continue;
      push(out, child, via.get(node));
      // A child with children of its own is a parent of a link, so it has a label.
      via.set(child, `${via.get(node)}${PATH_SEPARATOR}${label.get(child)}`);
      queue.push(child);
    }
  }
}

// Whether each permission is used (usage/grantUsage.js). The list must not fail
// because usage could not be read: then it is the list without that column.
async function usageOf(principalId, loadUsage) {
  if (!loadUsage) return new Map();
  try {
    return await loadUsage(principalId);
  } catch (err) {
    console.error('holdings: usage per grant failed:', err.message);
    return new Map();
  }
}

/**
 * Everything the account holds: { holdings, truncated }. `load` reads
 * { rows, links } (queries.js loadHoldingRows in production, a double in the
 * tests), at most HOLDINGS_MAX + 1 rows. `loadUsage` (optional) reads whether
 * each permission is used; a row it has an answer for carries it as `usage`.
 */
export async function accountHoldings(principalId, load, loadUsage) {
  const [{ rows, links = [] }, usage] = await Promise.all([load(principalId), usageOf(principalId, loadUsage)]);
  const roots = rows.filter(r => r.assignmentType === 'Direct' && !isOwnershipResourceType(r.type)).map(r => r.id);
  const paths = grantPaths(links, roots);
  const kept = rows.slice(0, HOLDINGS_MAX);
  const holdings = kept.map(r => {
    const row = holdingRow(r, paths.get(r.id));
    const verdict = usage.get(r.id);
    return verdict ? { ...row, usage: verdict } : row;
  });
  return { holdings, truncated: rows.length > kept.length };
}
