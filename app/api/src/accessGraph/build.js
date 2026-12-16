// Access graph — the walk out from one node, ring by ring.
//
// 'up' follows the edges against their direction (who ends up with the focus),
// 'down' along them (what the focus gives), each to `depth` rings. A ring with
// many accounts hanging off one node is folded into one cluster node ("111
// accounts"), and a ring with many resources off one node likewise, so a group
// of 5,000 members still draws as a handful of nodes. The walk stops adding
// nodes at LIMITS.maxNodes and says so (`truncated`).
//
// Pure apart from the loaders it is handed (./queries.js in production), so the
// whole walk is unit-tested against in-memory rows.

import {
  assignmentEdge, ownerEdge, relationshipEdge, accountEdge, contextEdge, managerEdge,
  contextMemberEdge, childContextEdge, contextRoleEdge, syncedEdges, syncedResourceEdges, sameUnitEdges, dedupeEdges, nodeKey, REL,
  systemEdge, systemKey,
} from './edges.js';

export const LIMITS = {
  maxDepth: 4,
  maxNodes: 300,
  clusterAccountsAt: 10, // more accounts than this on one node and one relation → a cluster
  clusterResourcesAt: 25,
  sample: 5,
  listMax: 20000,         // most members one cluster's list returns
};

export const DIRECTIONS = ['both', 'up', 'down'];
const kindOf = (key) => key.slice(0, key.indexOf(':'));
const idOf = (key) => key.slice(key.indexOf(':') + 1);

function idsByKind(keys) {
  const out = { resource: [], principal: [], identity: [], context: [] };
  for (const k of keys) out[kindOf(k)]?.push(idOf(k));
  return out;
}

// A row a business role delivers (viaRole) is drawn on the role's path: the
// role is in this ring (it Contains the resource) and its holders in the next.
// Only on the last ring, where that next ring is not read, is the row kept,
// as Governed. So one person never shows up twice for one grant.
const deliveredHere = (row, last) => row.viaRole && row.assignmentType !== 'Eligible' && !last;

const NO_CONTEXT_RING = { members: [], children: [], roles: [], same: [] };

// Every edge of one ring: those ending at the frontier ('up') or starting at it ('down').
async function readRing(frontier, side, persons, loaders, last) {
  const ids = idsByKind(frontier);
  const atFrontier = new Set(frontier);
  const near = (e) => (side === 'up' ? e.to : e.from);
  const holders = side === 'up' ? ids.resource : [...ids.resource, ...ids.principal];
  const [assignments, owners, relationships, accounts, ctx, synced] = await Promise.all([
    loaders.loadAssignments(holders, side),
    loaders.loadOwners(holders, side),
    loaders.loadRelationships(ids.resource),
    loadAccountRing(ids, side, persons, loaders),
    side === 'up' ? loaders.loadContextRing(ids.context) : NO_CONTEXT_RING,
    side === 'down' ? loaders.loadSynced(ids.principal) : [],
  ]);
  const edges = [
    ...assignments.filter(r => !deliveredHere(r, last)).map(assignmentEdge),
    ...owners.map(ownerEdge),
    ...relationships.map(relationshipEdge),
    ...accounts.map(accountEdge),
    ...ctx.members.map(contextMemberEdge),
    ...ctx.children.map(childContextEdge),
    ...ctx.roles.map(contextRoleEdge),
    ...synced.flatMap(r => syncedEdges(r, atFrontier)),
    ...(side === 'down' ? relationships.flatMap(r => syncedResourceEdges(r, atFrontier)) : []),
    ...(ctx.same ?? []).flatMap(r => sameUnitEdges(r, atFrontier)),
  ];
  return dedupeEdges(edges).filter(e => atFrontier.has(near(e)));
}

// Accounts → their person only when asked for; a person always opens to its accounts.
function loadAccountRing(ids, side, persons, loaders) {
  if (side === 'down') return loaders.loadAccounts(ids.identity, 'down');
  return persons ? loaders.loadAccounts(ids.principal, 'up') : [];
}

// How many far ends of one kind, on one anchor and relation, are drawn before
// they fold into a stacked card. Left: accounts and persons early, resources and
// contexts (a context's members) later. Right: resources.
function foldLimits(side) {
  if (side === 'down') return { resource: LIMITS.clusterResourcesAt };
  return { principal: LIMITS.clusterAccountsAt, identity: LIMITS.clusterAccountsAt, resource: LIMITS.clusterResourcesAt, context: LIMITS.clusterResourcesAt };
}

// Fold a crowd of same-kind far ends on one anchor into one cluster node.
function clusterRing(ring, side, seen) {
  const far = (e) => (side === 'up' ? e.from : e.to);
  const anchor = (e) => (side === 'up' ? e.to : e.from);
  const limits = foldLimits(side);
  const groups = new Map();
  for (const e of ring) {
    if (!(kindOf(far(e)) in limits) || seen.has(far(e))) continue;
    const g = `${anchor(e)}|${e.rel}|${kindOf(far(e))}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(e);
  }
  const folded = new Set();
  const clusters = [];
  for (const [g, list] of groups) {
    const [anchorKey, rel, kind] = g.split('|');
    if (list.length <= limits[kind]) continue;
    const members = list.map(far).sort();
    const key = `cluster:${side}:${anchorKey}:${rel}:${kind}`;
    clusters.push({ key, side, anchor: anchorKey, rel, memberKind: kind, count: members.length, sample: members.slice(0, LIMITS.sample) });
    for (const e of list) folded.add(e);
  }
  const kept = ring.filter(e => !folded.has(e));
  const clusterEdges = clusters.map(c => (side === 'up'
    ? { from: c.key, to: c.anchor, rel: c.rel }
    : { from: c.anchor, to: c.key, rel: c.rel }));
  return { kept, clusters, clusterEdges };
}

// One side of the walk. Mutates `state` (seen / edges / clusters / truncated).
async function walkSide(state, side, depth, persons, loaders) {
  let frontier = [state.focus];
  const far = (e) => (side === 'up' ? e.from : e.to);
  for (let d = 1; d <= depth && frontier.length; d++) {
    const ring = await readRing(frontier, side, persons, loaders, d === depth);
    const { kept, clusters, clusterEdges } = clusterRing(ring, side, state.seen);
    const next = [];
    for (const e of kept) {
      const k = far(e);
      if (!state.seen.has(k)) {
        if (state.seen.size >= LIMITS.maxNodes) { state.truncated = true; continue; }
        state.seen.add(k);
        state.sideOf.set(k, side);
        next.push(k);
      }
      state.edges.push(e);
    }
    state.clusters.push(...clusters);
    state.edges.push(...clusterEdges);
    frontier = next;
  }
}

// The centre's contexts, manager and direct reports: end points, never walked
// on. A node in very many contexts shows the first ones by name and says it was cut.
async function addBelongs(state, loaders) {
  const { contexts, manager, reports = [] } = await loaders.loadBelongs(kindOf(state.focus), idOf(state.focus));
  addReports(state, reports);
  const edges = contexts.slice(0, LIMITS.clusterResourcesAt).map(c => contextEdge(state.focus, c));
  if (contexts.length > LIMITS.clusterResourcesAt) state.truncated = true;
  if (manager) edges.push(managerEdge(state.focus, manager));
  for (const e of edges) {
    state.seen.add(e.to);
    state.edges.push(e);
  }
}

// Who reports to the centre: each with a Reports to line into it (so they sit
// left of it, under its manager); more than an account crowd folds into one
// stacked card, whose list (clusterMembers) names them all.
function reportsClusterKey(focus) {
  return `cluster:up:${focus}:${REL.manager}:${kindOf(focus)}`;
}
function addReports(state, reports) {
  const keys = reports.map(id => nodeKey(kindOf(state.focus), id)).filter(k => k !== state.focus);
  if (keys.length > LIMITS.clusterAccountsAt) {
    const key = reportsClusterKey(state.focus);
    const sample = [...keys].sort().slice(0, LIMITS.sample);
    state.clusters.push({ key, side: 'up', anchor: state.focus, rel: REL.manager, memberKind: kindOf(state.focus), count: keys.length, sample });
    state.edges.push({ from: key, to: state.focus, rel: REL.manager });
    return;
  }
  for (const k of keys) {
    state.seen.add(k);
    state.sideOf.set(k, 'up');
    state.edges.push(managerEdge(k, idOf(state.focus)));
  }
}

function nodeFromRow(kind, row) {
  const node = { key: `${kind}:${String(row.id).toLowerCase()}`, kind, id: row.id, label: row.label || row.id, type: row.type || null, system: row.system || null };
  if (row.systemId) node.systemId = String(row.systemId).toLowerCase();
  if (row.photo) node.photo = row.photo;
  // A context's template (Catalog, OrganizationalUnit, …): the app names some by it.
  if (row.category) node.category = row.category;
  // What a context's members are (its targetType): the graph badges it, so the
  // people and the resources of one unit read apart.
  if (row.holds) node.holds = row.holds;
  return node;
}

// Names for every node the walk reached, and for each cluster's sample.
async function resolveNodes(state, loaders) {
  const wanted = new Set(state.seen);
  for (const c of state.clusters) c.sample.forEach(k => wanted.add(k));
  const rows = await loaders.loadNodes(idsByKind([...wanted]));
  const byKey = new Map();
  for (const kind of ['resource', 'principal', 'identity', 'context']) {
    for (const row of rows[kind] || []) {
      const n = nodeFromRow(kind, row);
      byKey.set(n.key, n);
    }
  }
  const nodes = [...state.seen].filter(k => byKey.has(k)).map(k => byKey.get(k));
  for (const c of state.clusters) {
    nodes.push({
      key: c.key, kind: 'cluster', side: c.side, anchor: c.anchor, rel: c.rel, memberKind: c.memberKind, count: c.count,
      sample: c.sample.filter(k => byKey.has(k)).map(k => ({ key: k, kind: c.memberKind, id: idOf(k), label: byKey.get(k).label, type: byKey.get(k).type })),
    });
  }
  return { nodes, rows };
}

// An ownership record (GroupOwnership, …) is folded away everywhere: its holders
// are drawn as Owner lines into the resource it is about. Asked for the record
// itself, the graph is therefore centred on that resource, where its owners,
// its members and what it gives all show.
async function resolveFocus(asked, loaders) {
  if (kindOf(asked) !== 'resource') return asked;
  const owned = await loaders.loadOwnedResource(idOf(asked));
  return owned ? nodeKey('resource', owned) : asked;
}

// The system behind every account and resource drawn: one card per system on
// each side (see systemEdge), named from the node rows. A node not reached on
// the left (the centre, or anything right of it) links to the right-hand card.
export function addSystems(nodes, sideOf, rows) {
  const info = new Map();
  for (const kind of ['resource', 'principal']) {
    for (const r of rows[kind] || []) if (r.systemId) info.set(String(r.systemId).toLowerCase(), r);
  }
  const edges = [];
  const cards = new Map();
  for (const n of nodes) {
    if (!info.has(n.systemId)) continue;
    const side = sideOf.get(n.key) === 'up' ? 'up' : 'down';
    const key = systemKey(side, n.systemId);
    if (!cards.has(key)) {
      const r = info.get(n.systemId);
      cards.set(key, { key, kind: 'system', id: n.systemId, label: r.system || n.systemId, type: r.systemType || null, system: null });
    }
    edges.push(systemEdge(n.key, side, n.systemId));
  }
  return { nodes: [...cards.values()], edges };
}

/**
 * Walk out from `asked` (a node key) and return { focus, nodes, edges, truncated },
 * plus `ownershipRecord` (the key asked for) when that was an ownership record
 * and `focus` is the resource it is about. With `systems`, also the system
 * behind every account and resource drawn (addSystems).
 * @param {{focus: string, depth?: number, direction?: string, persons?: boolean, systems?: boolean}} opts
 * @param {object} loaders  the ./queries.js loaders (or test doubles)
 */
export async function buildAccessGraph({ focus: asked, depth = 2, direction = 'both', persons = false, systems = false }, loaders) {
  const focus = await resolveFocus(asked, loaders);
  const state = { focus, seen: new Set([focus]), sideOf: new Map(), edges: [], clusters: [], truncated: false };
  const d = Math.max(1, Math.min(LIMITS.maxDepth, depth));
  if (direction !== 'down') await walkSide(state, 'up', d, persons, loaders);
  if (direction !== 'up') await walkSide(state, 'down', d, persons, loaders);
  if (direction !== 'up') await addBelongs(state, loaders);
  const { nodes, rows } = await resolveNodes(state, loaders);
  if (systems) {
    const added = addSystems(nodes, state.sideOf, rows);
    nodes.push(...added.nodes);
    state.edges.push(...added.edges);
  }
  const present = new Set(nodes.map(n => n.key));
  if (!present.has(focus)) return null;
  const edges = dedupeEdges(state.edges).filter(e => present.has(e.from) && present.has(e.to));
  const graph = { focus, nodes, edges, truncated: state.truncated };
  return focus === asked ? graph : { ...graph, ownershipRecord: asked };
}

/**
 * Every member of one cluster, by name: the far ends of `anchor`'s ring on
 * `side` that hold (or are held) by `rel`. Read through the same ring as the
 * walk, so the list is exactly what the stacked card stands for.
 * @returns {{members: object[], truncated: boolean}}
 */
// The keys behind one stacked card: who reports to the anchor, or the far ends
// of one relation in the anchor's ring.
async function clusterKeys({ anchor, side, rel, memberKind }, loaders) {
  const far = (e) => (side === 'up' ? e.from : e.to);
  if (side === 'up' && rel === REL.manager) {
    const { reports = [] } = await loaders.loadBelongs(kindOf(anchor), idOf(anchor));
    return reports.map(id => nodeKey(kindOf(anchor), id)).filter(k => k !== anchor && kindOf(k) === memberKind);
  }
  const ring = await readRing([anchor], side, false, loaders, true);
  return [...new Set(ring.filter(e => e.rel === rel && kindOf(far(e)) === memberKind).map(far))];
}

export async function clusterMembers({ anchor, side, rel, kind }, loaders) {
  const memberKind = kind || (side === 'up' ? 'principal' : 'resource');
  const all = await clusterKeys({ anchor, side, rel, memberKind }, loaders);
  const keys = all.slice(0, LIMITS.listMax);
  const rows = await loaders.loadNodes(idsByKind(keys));
  const members = (rows[memberKind] || []).map(row => nodeFromRow(memberKind, row))
    .sort((a, b) => a.label.localeCompare(b.label));
  return { members, truncated: all.length > keys.length };
}
