// The dashboard's overview drawn as an access graph (behind the accessGraph
// flag): one card per kind of object, with its count, linked the way the access
// graph links real objects: who has accounts, what accounts get, the systems
// accounts and resources live in, and the contexts nearly everything belongs to.
//
// Kinds and relations are the access graph's own (accessGraphPresentation.js),
// so the cards and lines look exactly like the ones on a detail page. The
// arrangement is the dashboard's own (dashboardLayout): a compact grid that
// fills a tile, rather than the detail page's one long row.

import { formatCompactNumber } from '@ui/utils/formatters';
import { NODE_W, NODE_H, edgeLanes } from './accessGraphLayout';

export const DASHBOARD_FOCUS = 'dash:principals';

// key: the dashboard-stats field; page: where a click goes (the same pages the
// stat cards open); col / row: its cell in the grid.
//
//                Identities
//   Principals ──────────────── Contexts ⟲
//                Business Roles
//   Systems      Resources
//
// Principals, Contexts, Business Roles and Resources are all linked to one
// another, and Identities to the first two; with Business Roles inside that
// square and Identities above it, no line runs through a card.
const NODES = [
  { key: 'dash:identities', kind: 'identity', label: 'Identities', stat: 'identities', page: 'identities', col: 1, row: 0 },
  { key: DASHBOARD_FOCUS, kind: 'principal', type: 'User', label: 'Principals', stat: 'principals', page: 'principals', col: 0, row: 1 },
  { key: 'dash:contexts', kind: 'context', label: 'Contexts', stat: 'contexts', page: 'contexts', col: 2, row: 1 },
  { key: 'dash:roles', kind: 'resource', type: 'BusinessRole', label: 'Business Roles', stat: 'businessRoles', page: 'access-packages', col: 1, row: 2 },
  { key: 'dash:resources', kind: 'resource', type: 'Resource', label: 'Resources', stat: 'resources', page: 'resources', col: 1, row: 3 },
  { key: 'dash:systems', kind: 'system', label: 'Systems', stat: 'systems', page: 'systems', col: 0, row: 3 },
];

// Every edge points from what gets something to what it gets, as in the API.
// `down`: drawn from the bottom of one card into the top of the one below.
const EDGES = [
  { from: 'dash:identities', to: DASHBOARD_FOCUS, rel: 'account' },
  { from: DASHBOARD_FOCUS, to: 'dash:roles', rel: 'governed' },
  { from: DASHBOARD_FOCUS, to: 'dash:resources', rel: 'direct' },
  { from: 'dash:roles', to: 'dash:resources', rel: 'contains', down: true },
  // Persons, accounts, business roles and resources are all members of
  // contexts, and a context sits in another (a loop on the card).
  { from: 'dash:identities', to: 'dash:contexts', rel: 'inContext' },
  { from: DASHBOARD_FOCUS, to: 'dash:contexts', rel: 'inContext' },
  { from: 'dash:roles', to: 'dash:contexts', rel: 'inContext' },
  { from: 'dash:resources', to: 'dash:contexts', rel: 'inContext' },
  { from: 'dash:contexts', to: 'dash:contexts', rel: 'inContext' },
  // Accounts and resources live in a system, as the access graph draws a
  // system with its Systems toggle on.
  { from: DASHBOARD_FOCUS, to: 'dash:systems', rel: 'inSystem', down: true },
  { from: 'dash:resources', to: 'dash:systems', rel: 'inSystem' },
];

/** The graph for the dashboard-stats response (null while it loads). */
export function dashboardGraph(stats) {
  return {
    focus: DASHBOARD_FOCUS,
    nodes: NODES.map(({ stat, col, row, ...n }) => ({ ...n, count: stats?.[stat] ?? 0, sub: countText(stats?.[stat]) })),
    edges: EDGES.map(({ down, ...e }) => ({ ...e })),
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

// Wider gaps than a detail page: six cards, not hundreds, and room for each
// line's label between them. The bottom leaves room for the loop under a card.
export const DASHBOARD_GRID = { col: 300, row: 100, padX: 24, padTop: 24, padBottom: 24 };

function sideOf(key, focus) {
  if (key === focus) return 'focus';
  return key === 'dash:identities' ? 'up' : 'down';
}

/**
 * Where each card of `graph` goes: the layout shape AccessGraphCanvas and
 * pathBetween read (pos, side, edges, lane, vertical, width, height), with no
 * side captions — the grid has no left and right to caption.
 */
export function dashboardLayout(graph) {
  const { col, row, padX, padTop, padBottom } = DASHBOARD_GRID;
  const cell = new Map(NODES.map(n => [n.key, n]));
  const pos = new Map();
  const side = new Map();
  for (const n of graph.nodes) {
    const c = cell.get(n.key);
    if (!c) continue;
    pos.set(n.key, { x: padX + c.col * col, y: padTop + c.row * row });
    // Hover lights the route to the centre: who has accounts on one side, what they get on the other.
    side.set(n.key, sideOf(n.key, graph.focus));
  }
  const edges = graph.edges.filter(e => pos.has(e.from) && pos.has(e.to));
  const down = new Set(EDGES.filter(e => e.down).map(e => `${e.from}>${e.to}`));
  const cols = Math.max(...NODES.map(n => n.col));
  const rows = Math.max(...NODES.map(n => n.row));
  return {
    pos, side, edges,
    lane: edgeLanes(edges),
    vertical: new Set(edges.filter(e => down.has(`${e.from}>${e.to}`))),
    captions: [],
    width: padX * 2 + cols * col + NODE_W,
    height: padTop + rows * row + NODE_H + padBottom,
  };
}
