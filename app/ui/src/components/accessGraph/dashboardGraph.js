// The dashboard's overview drawn as an access graph (behind the accessGraph
// flag): one card per kind of object, with its count, linked the way the access
// graph links real objects. Accounts sit at the centre: the people who have
// them on the left, what they get, where they belong and the systems they live
// in on the right.
//
// Kinds and relations are the access graph's own (accessGraphPresentation.js),
// so the cards and lines look exactly like the ones on a detail page.

import { formatCompactNumber } from '@ui/utils/formatters';

export const DASHBOARD_FOCUS = 'dash:principals';

// key: the dashboard-stats field; page: where a click goes (the same pages the
// stat cards open).
const NODES = [
  { key: 'dash:identities', kind: 'identity', label: 'Identities', stat: 'identities', page: 'identities' },
  { key: DASHBOARD_FOCUS, kind: 'principal', type: 'User', label: 'Principals', stat: 'principals', page: 'principals' },
  { key: 'dash:roles', kind: 'resource', type: 'BusinessRole', label: 'Business Roles', stat: 'businessRoles', page: 'access-packages' },
  { key: 'dash:resources', kind: 'resource', type: 'Resource', label: 'Resources', stat: 'resources', page: 'resources' },
  { key: 'dash:contexts', kind: 'context', label: 'Contexts', stat: 'contexts', page: 'contexts' },
  { key: 'dash:systems', kind: 'system', label: 'Systems', stat: 'systems', page: 'systems' },
];

// Every edge points from what gets something to what it gets, as in the API.
const EDGES = [
  { from: 'dash:identities', to: DASHBOARD_FOCUS, rel: 'account' },
  { from: DASHBOARD_FOCUS, to: 'dash:roles', rel: 'governed' },
  { from: DASHBOARD_FOCUS, to: 'dash:resources', rel: 'direct' },
  { from: 'dash:roles', to: 'dash:resources', rel: 'contains' },
  { from: DASHBOARD_FOCUS, to: 'dash:contexts', rel: 'inContext' },
  // Accounts and resources live in a system: drawn right of them, as the
  // access graph draws a system with its Systems toggle on.
  { from: DASHBOARD_FOCUS, to: 'dash:systems', rel: 'inSystem' },
  { from: 'dash:resources', to: 'dash:systems', rel: 'inSystem' },
];

/** The graph for the dashboard-stats response (null while it loads). */
export function dashboardGraph(stats) {
  return {
    focus: DASHBOARD_FOCUS,
    nodes: NODES.map(({ stat, ...n }) => ({ ...n, count: stats?.[stat] ?? 0, sub: countText(stats?.[stat]) })),
    edges: EDGES.map(e => ({ ...e })),
  };
}

function countText(n) {
  if (n == null) return '…';
  return n > 0 ? formatCompactNumber(n) : 'None yet';
}

/** The page a card opens, or null for a key that is not one of the cards. */
export function dashboardPageFor(key) {
  return NODES.find(n => n.key === key)?.page ?? null;
}
