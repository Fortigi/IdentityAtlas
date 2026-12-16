// Access graph — the list of everything one account holds, pure.
//
// The API (GET /api/access-graph/principal/:id/holdings) returns one row per
// holding: { id, label, type, system, how, through }, `how` one of direct, role
// (via a business role), nested (through group nesting: a group she is in is a member of it), eligible, owner. These
// helpers turn that into the side panel's summary, the list's filters and
// counts, the rows a filter keeps, and the CSV export.

import { friendlyLabel } from '@ui/utils/formatters';
import { safeCell } from '@ui/utils/excelHelpers';
import { USAGE_LABELS, USAGE_ORDER, usageKey, usageText } from './holdingUsage';

export const holdingsUrl = (principalId) => `/api/access-graph/principal/${encodeURIComponent(principalId)}/holdings`;

export const HOW_LABELS = {
  direct: 'Direct',
  role: 'Via a business role',
  nested: 'Through group nesting',
  eligible: 'Eligible',
  owner: 'Owner',
};
const HOW_ORDER = ['direct', 'role', 'nested', 'eligible'];
const WHAT_LABELS = { Group: 'Groups', AppRole: 'App roles', BusinessRole: 'Business roles', owner: 'Owner of' };
const WHAT_FIRST = ['Group', 'AppRole', 'BusinessRole'];

export const ALL_HOLDINGS = { what: 'all', how: 'any' };

// What a holding is, for the What filter: its resource type, or 'owner'.
export const whatOf = (h) => (h.how === 'owner' ? 'owner' : h.type || 'Other');
export const whatLabel = (key) => WHAT_LABELS[key] || friendlyLabel(key);

// Groups first, then app roles and business roles, then any other type by name, ownerships last.
function whatRank(key) {
  if (key === 'owner') return [2, key];
  const i = WHAT_FIRST.indexOf(key);
  return i >= 0 ? [0, String(i)] : [1, whatLabel(key)];
}
const byWhat = (a, b) => {
  const [ra, na] = whatRank(a);
  const [rb, nb] = whatRank(b);
  return ra - rb || na.localeCompare(nb);
};

function countBy(list, keyOf) {
  const out = new Map();
  for (const h of list) out.set(keyOf(h), (out.get(keyOf(h)) || 0) + 1);
  return out;
}

const keepWhat = (what) => (h) => what === 'all' || whatOf(h) === what;
const keepHow = (how) => (h) => how === 'any' || h.how === how;
// A filter without a Use choice (every filter made before usage existed) keeps all.
const keepUse = (use = 'any') => (h) => use === 'any' || usageKey(h) === use;

/** Whether any holding says if it is used: the Use column and filter are shown only then. */
export const hasUsage = (holdings) => holdings.some(h => h.usage);

/**
 * The filter pills with their counts: What over every holding, How within the
 * chosen What (ownerships have no How of their own).
 */
export function holdingFacets(holdings, filter) {
  const whatCounts = countBy(holdings, whatOf);
  const what = [{ key: 'all', label: 'All', count: holdings.length },
    ...[...whatCounts.keys()].sort(byWhat).map(key => ({ key, label: whatLabel(key), count: whatCounts.get(key) }))];
  const inWhat = holdings.filter(keepWhat(filter.what));
  const howCounts = countBy(inWhat, h => h.how);
  const how = [{ key: 'any', label: 'Any', count: inWhat.length },
    ...HOW_ORDER.filter(k => howCounts.has(k)).map(key => ({ key, label: HOW_LABELS[key], count: howCounts.get(key) }))];
  const inHow = inWhat.filter(keepHow(filter.how));
  const useCounts = countBy(inHow.filter(h => h.usage), usageKey);
  const use = [{ key: 'any', label: 'Any', count: inHow.length },
    ...USAGE_ORDER.filter(k => useCounts.has(k)).map(key => ({ key, label: USAGE_LABELS[key], count: useCounts.get(key) }))];
  return { what, how, use };
}

/** The holdings a filter keeps, by name; `search` matches the name or what it comes through. */
export function filterHoldings(holdings, { what, how, use, search = '' }) {
  const q = search.trim().toLowerCase();
  const hit = (h) => !q || h.label.toLowerCase().includes(q) || h.through.some(t => t.toLowerCase().includes(q));
  return holdings.filter(h => keepWhat(what)(h) && keepHow(how)(h) && keepUse(use)(h) && hit(h))
    .sort((a, b) => a.label.localeCompare(b.label));
}

// "53 direct · 8 via a business role · 2 through group nesting", leaving out what is not there.
function howParts(list) {
  const counts = countBy(list, h => h.how);
  return HOW_ORDER.filter(k => counts.has(k)).map(k => `${counts.get(k)} ${HOW_LABELS[k].toLowerCase()}`).join(' · ');
}

/** The side panel's lines: one per kind of thing held, with how it is held when that varies. */
export function holdingsSummary(holdings) {
  const groups = new Map();
  for (const h of holdings) {
    const k = whatOf(h);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(h);
  }
  return [...groups.keys()].sort(byWhat).map(key => {
    const list = groups.get(key);
    const mixed = new Set(list.map(h => h.how)).size > 1;
    return { key, label: whatLabel(key), count: list.length, parts: key !== 'owner' && mixed ? howParts(list) : '' };
  });
}

/** The list a stacked card on the account itself stands for, or null for any other card. */
export function cardFilter(cluster, focus) {
  if (!cluster || cluster.anchor !== focus || cluster.side !== 'down') return null;
  if (cluster.rel === 'direct' || cluster.rel === 'eligible') return { what: 'all', how: cluster.rel };
  if (cluster.rel === 'governed') return { what: 'BusinessRole', how: 'any' };
  if (cluster.rel === 'owner') return { what: 'owner', how: 'any' };
  return null;
}

/**
 * Where a provisioned copy comes from: "Copy of APP-X in Entra ID" for a group
 * another system's provisioning made (syncedFrom), else ''. Its members are
 * managed there, not here.
 */
export function syncedNote(h) {
  const src = h.syncedFrom;
  if (!src) return '';
  return src.system ? `Copy of ${src.label} in ${src.system}` : `Copy of ${src.label}`;
}

// The Use answer as one cell: "Last seen 14 Dec 2026; read · 3 times; Nothing seen of delete, measured since …".
function usageCell(h) {
  const text = usageText(h.usage);
  return text ? [text.main, text.detail, text.also].filter(Boolean).join('; ') : '';
}

/** The rows as CSV: every cell through the spreadsheet-formula guard. */
export function holdingsCsv(rows) {
  const esc = (v) => `"${safeCell(String(v ?? '')).replace(/"/g, '""')}"`;
  const lines = ['Name,Type,System,How,Through,Synced from,Use'];
  for (const h of rows) {
    lines.push([h.label, friendlyLabel(h.type || ''), h.system || '', HOW_LABELS[h.how] || h.how, h.through.join('; '), syncedNote(h), usageCell(h)].map(esc).join(','));
  }
  return lines.join('\r\n');
}
