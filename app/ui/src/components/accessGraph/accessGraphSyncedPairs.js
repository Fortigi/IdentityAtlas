// Access graph — a synced pair (an AD account and its Entra ID copy) is one
// account kept in two directories, so it is laid out as one: both halves in
// the same column, the source on top and the copy under it, joined by a short
// line from source to copy. Pure (no React, no DOM).
//
// The API's synced edge starts at the half the walk reached first (`from`, the
// near half) and names the source half in `source`. For placing, the far half
// is folded into the near one, which takes PAIR_SPAN rows; afterwards both
// halves get their own spot in that slot.

export const PAIR_GAP_ROWS = 1.5; // the copy sits this many rows under the source
export const PAIR_SPAN = PAIR_GAP_ROWS + 1;

// The pairs drawn in this graph, each half in at most one pair.
export function syncedPairs(graph) {
  const have = new Set(graph.nodes.map(n => n.key));
  const taken = new Set();
  const pairs = [];
  for (const e of graph.edges) {
    if (e.rel !== 'synced' || !e.source || !have.has(e.from) || !have.has(e.to)) continue;
    if (taken.has(e.from) || taken.has(e.to)) continue;
    taken.add(e.from);
    taken.add(e.to);
    pairs.push({ near: e.from, far: e.to, source: e.source, copy: e.source === e.from ? e.to : e.from, edge: e });
  }
  return pairs;
}

// The graph with each pair's far half folded into its near half: the far
// half's lines start (or end) at the near one, and the line between them goes.
export function foldPairs(graph, pairs) {
  if (!pairs.length) return graph;
  const alias = new Map(pairs.map(p => [p.far, p.near]));
  const pairEdges = new Set(pairs.map(p => p.edge));
  const at = (k) => alias.get(k) ?? k;
  const edges = graph.edges.filter(e => !pairEdges.has(e))
    .map(e => (alias.has(e.from) || alias.has(e.to) ? { ...e, from: at(e.from), to: at(e.to) } : e))
    .filter(e => e.from !== e.to);
  return { ...graph, nodes: graph.nodes.filter(n => !alias.has(n.key)), edges };
}

// Put both halves in the slot the near half was given (`pos` holds its top):
// the source there, the copy `gapPx` under it, on the near half's side, or on
// the "what it gives" side when the near half is the focus itself (a pair is
// only walked on that side).
export function unfoldPairs(pairs, pos, side, gapPx) {
  for (const p of pairs) {
    const top = pos.get(p.near);
    if (!top) continue;
    pos.set(p.source, top);
    pos.set(p.copy, { x: top.x, y: top.y + gapPx });
    const nearSide = side.get(p.near);
    side.set(p.far, nearSide === 'focus' ? 'down' : nearSide);
  }
}

// The order siblings are stacked in, so a pair's lines do not cross: what the
// source holds above what the copy holds (the source card is the top one), and
// what both hold in between. Without this the order would follow the walk, and
// centring on the copy would put its own lines first, under the source card.
// Only the relative order of a pair's neighbours changes; everything else
// keeps the order it came in.
export function orderForPairs(order, pairs, edges) {
  if (!pairs.length) return order;
  const half = new Map();
  for (const p of pairs) {
    half.set(p.source, 0);
    half.set(p.copy, 2);
  }
  const rank = new Map();
  const mark = (h, other) => {
    if (!half.has(h) || half.has(other)) return;
    const r = half.get(h);
    rank.set(other, rank.has(other) && rank.get(other) !== r ? 1 : r);
  };
  for (const e of edges) {
    mark(e.from, e.to);
    mark(e.to, e.from);
  }
  return order.map((k, i) => [k, rank.get(k) ?? 0, i])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2])
    .map(([k]) => k);
}

// Which half each node is: 'source' or 'copy'.
export function syncRoles(pairs) {
  const role = new Map();
  for (const p of pairs) {
    role.set(p.source, 'source');
    role.set(p.copy, 'copy');
  }
  return role;
}
