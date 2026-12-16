// "What is loaded" on the Home page: the totals with their change over the last
// week, and the bars of resources and accounts by kind. Pure helpers.

import { formatCompactNumber, friendlyLabel } from '@ui/utils/formatters';

// The tiles, in order. `snapshot` names the DashboardSnapshots column the
// week-ago value comes from (they share the dashboard-stats names).
export const TILES = [
  { key: 'systems',       label: 'Systems',        page: 'systems' },
  { key: 'identities',    label: 'People',         page: 'identities' },
  { key: 'principals',    label: 'Accounts',       page: 'principals' },
  { key: 'resources',     label: 'Resources',      page: 'resources' },
  { key: 'assignments',   label: 'Assignments',    page: null },
  { key: 'businessRoles', label: 'Business roles', page: 'access-packages' },
  { key: 'contexts',      label: 'Contexts',       page: 'contexts' },
];

// "+9 this week", "−212 this week", "no change this week", or null without a
// snapshot from a week ago (a new install, or the Trends history is younger).
export function weekChange(now, weekAgo) {
  if (weekAgo == null || now == null) return null;
  const d = Number(now) - Number(weekAgo);
  if (!d) return { text: 'no change this week', tone: 'flat' };
  const n = formatCompactNumber(Math.abs(d));
  return d > 0 ? { text: `+${n} this week`, tone: 'up' } : { text: `−${n} this week`, tone: 'down' };
}

// The share of assignments that are governed (held through a business role).
export function governedText(stats) {
  const all = Number(stats?.assignments) || 0;
  const governed = Number(stats?.governedAssignments) || 0;
  if (!all || !governed) return null;
  return `${Math.min(100, Math.round((governed / all) * 100))}% of access is governed`;
}

export function tileModels(stats, weekAgo) {
  return TILES.map(t => {
    const value = stats?.[t.key] ?? 0;
    const change = weekChange(value, weekAgo?.[t.key]);
    const sub = t.key === 'businessRoles' ? governedText(stats) || change?.text : change?.text;
    return { ...t, value, display: formatCompactNumber(value), sub: sub || null, tone: change?.tone || 'flat' };
  });
}

// The `max` biggest kinds, the rest folded into "Other"; each with its bar width
// as a share of the biggest.
export function kindBars(kinds, max = 6) {
  const rows = (kinds || []).filter(k => k.count > 0);
  if (!rows.length) return [];
  const top = rows.slice(0, max);
  const rest = rows.slice(max).reduce((n, k) => n + k.count, 0);
  const list = rest ? [...top.map(k => ({ label: friendlyLabel(k.kind), count: k.count })), { label: 'Other', count: rest }]
    : top.map(k => ({ label: friendlyLabel(k.kind), count: k.count }));
  const biggest = Math.max(...list.map(k => k.count));
  return list.map(k => ({ ...k, pct: Math.max(2, Math.round((k.count / biggest) * 100)) }));
}

// The per-system table: biggest first, with a totals row.
export function systemRows(systems) {
  const rows = (systems || []).map(s => ({
    id: s.id,
    name: s.displayName,
    type: s.systemType,
    accounts: Number(s.principalCount) || 0,
    resources: Number(s.resourceCount) || 0,
    assignments: Number(s.assignmentCount) || 0,
    lastSyncAt: s.lastSyncDateTime || null,
  }));
  rows.sort((a, b) => (b.assignments - a.assignments) || (b.accounts - a.accounts) || String(a.name).localeCompare(String(b.name)));
  const total = rows.reduce((t, r) => ({
    accounts: t.accounts + r.accounts, resources: t.resources + r.resources, assignments: t.assignments + r.assignments,
  }), { accounts: 0, resources: 0, assignments: 0 });
  return { rows, total };
}
