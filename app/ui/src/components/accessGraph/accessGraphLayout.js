// Access graph — layout and path logic, pure (no React, no DOM).
//
// The API (GET /api/access-graph) returns nodes and edges where every edge
// points from what GETS something to what it gets. The layout puts the focus in
// the middle, everything that reaches it on the left (one column per step) and
// everything it reaches on the right, and orders each side as a tree so a
// group's members sit next to it.

export const NODE_W = 196;
export const NODE_H = 44;
const PITCH = 240;     // column to column
const ROW = 54;        // row to row
const PAD_X = 16;
const PAD_Y = 44;      // room for the side captions

// Successor / predecessor lists of the given edges.
export function indexEdges(edges) {
  const succ = new Map();
  const pred = new Map();
  for (const e of edges) {
    if (!succ.has(e.from)) succ.set(e.from, []);
    if (!pred.has(e.to)) pred.set(e.to, []);
    succ.get(e.from).push(e);
    pred.get(e.to).push(e);
  }
  return { succ, pred };
}

// Every node reachable from `start` (start itself left out). `map` is succ or
// pred; `end` names the edge field to step to ('to' along succ, 'from' along pred).
export function reach(start, map, end) {
  const seen = new Set();
  const queue = [start];
  while (queue.length) {
    const at = queue.shift();
    for (const e of map.get(at) || []) {
      const next = e[end];
      if (next !== start && !seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  return seen;
}

// Column of every node of one side: the longest number of steps to the focus,
// so a node sits left of (right of) everything it passes through. Cycles count once.
function columns(side, map, end, focus) {
  const col = new Map([[focus, 0]]);
  const visiting = new Set();
  const colOf = (key) => {
    if (col.has(key)) return col.get(key);
    if (visiting.has(key)) return 1;
    visiting.add(key);
    let best = 0;
    for (const e of map.get(key) || []) {
      const next = e[end];
      if (next === focus || side.has(next)) best = Math.max(best, colOf(next));
    }
    visiting.delete(key);
    col.set(key, best + 1);
    return best + 1;
  };
  for (const key of side) colOf(key);
  return col;
}

// Row of every node of one side: a tree under the focus (each node under the
// first neighbour one column closer), leaves numbered top to bottom, parents
// centred on their children.
function rows(side, col, map, end, focus, order) {
  const kids = new Map();
  for (const key of order) {
    if (!side.has(key)) continue;
    const parent = (map.get(key) || []).map(e => e[end])
      .find(n => (n === focus || side.has(n)) && col.get(n) === col.get(key) - 1) ?? focus;
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(key);
  }
  const row = new Map();
  let next = 0;
  const place = (key) => {
    const ch = kids.get(key) || [];
    if (!ch.length) { row.set(key, next++); return row.get(key); }
    const ys = ch.map(place);
    row.set(key, (ys[0] + ys[ys.length - 1]) / 2);
    return row.get(key);
  };
  place(focus);
  return { row, count: Math.max(next, 1) };
}

/**
 * Lay a graph out around its focus.
 * @param {{focus: string, nodes: object[], edges: object[]}} graph
 * @returns {{pos: Map, side: Map, edges: object[], lane: Map, width: number, height: number, upCols: number, downCols: number}}
 */
export function layoutGraph(graph) {
  const { focus, nodes } = graph;
  const { succ, pred } = indexEdges(graph.edges);
  const up = reach(focus, pred, 'from');
  const down = reach(focus, succ, 'to');
  for (const k of up) down.delete(k);       // a cycle: keep it on the left
  const order = nodes.map(n => n.key);
  const upCol = columns(up, succ, 'to', focus);
  const downCol = columns(down, pred, 'from', focus);
  const U = rows(up, upCol, succ, 'to', focus, order);
  const D = rows(down, downCol, pred, 'from', focus, order);

  const upCols = Math.max(0, ...[...up].map(k => upCol.get(k)));
  const downCols = Math.max(0, ...[...down].map(k => downCol.get(k)));
  const centre = Math.max(U.row.get(focus), D.row.get(focus));
  const pos = new Map();
  const side = new Map([[focus, 'focus']]);
  const put = (key, c, r) => pos.set(key, { x: PAD_X + (c + upCols) * PITCH, y: Math.round(PAD_Y + r * ROW) });
  put(focus, 0, centre);
  for (const k of up) { put(k, -upCol.get(k), U.row.get(k) + centre - U.row.get(focus)); side.set(k, 'up'); }
  for (const k of down) { put(k, downCol.get(k), D.row.get(k) + centre - D.row.get(focus)); side.set(k, 'down'); }

  // An edge is drawn when both ends sit on one side (or one is the focus).
  const sameSide = (e) => {
    const a = side.get(e.from);
    const b = side.get(e.to);
    return a && b && (a === b || a === 'focus' || b === 'focus');
  };
  const rowsUsed = Math.max(U.count + centre - U.row.get(focus), D.count + centre - D.row.get(focus));
  const edges = graph.edges.filter(sameSide);
  return {
    pos, side, edges,
    lane: edgeLanes(edges),
    upCols, downCols,
    width: PAD_X * 2 + (upCols + downCols) * PITCH + NODE_W,
    height: PAD_Y + rowsUsed * ROW + 16,
    downCaptionX: PAD_X + (upCols + 1) * PITCH,
  };
}

// Two lines between one pair (an owner who is also a member) are drawn side by
// side: each edge's lane is its offset from the middle, 0 for a single line.
export function edgeLanes(edges) {
  const pairs = new Map();
  for (const e of edges) {
    const k = `${e.from}>${e.to}`;
    if (!pairs.has(k)) pairs.set(k, []);
    pairs.get(k).push(e);
  }
  const lane = new Map();
  for (const list of pairs.values()) list.forEach((e, i) => lane.set(e, i - (list.length - 1) / 2));
  return lane;
}

export const LANE_GAP = 8;

// The curve of one edge, out of the right edge of `from` into the left edge of
// `to`, ending in a small arrowhead; `lane` shifts it off a parallel line.
export function edgePath(a, b, lane = 0) {
  const x1 = a.x + NODE_W;
  const y1 = a.y + NODE_H / 2 + lane * LANE_GAP;
  const x2 = b.x - 3;
  const y2 = b.y + NODE_H / 2 + lane * LANE_GAP;
  const dx = (x2 - x1) / 2;
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2} M ${x2 - 6} ${y2 - 4} L ${x2} ${y2} L ${x2 - 6} ${y2 + 4}`;
}

// The nodes and edges between `key` and the focus — what lights up on hover.
export function pathBetween(layout, key) {
  const { succ, pred } = indexEdges(layout.edges);
  const s = layout.side.get(key);
  if (!s || s === 'focus') return null;
  const raw = s === 'up' ? reach(key, succ, 'to') : reach(key, pred, 'from');
  const nodes = new Set([key]);
  for (const k of raw) if (layout.side.get(k) === s || layout.side.get(k) === 'focus') nodes.add(k);
  return { nodes, has: (e) => nodes.has(e.from) && nodes.has(e.to) };
}

// Up to `max` routes between `key` and the focus, each a list of edges in the
// order they are walked (from the holder towards what is held).
export function findPaths(layout, focus, key, max = 4) {
  const { succ } = indexEdges(layout.edges);
  const s = layout.side.get(key);
  if (!s || s === 'focus') return [];
  const [from, to] = s === 'up' ? [key, focus] : [focus, key];
  const found = [];
  const walk = (at, trail, seen) => {
    if (found.length >= max || trail.length > 8) return;
    if (at === to) { found.push(trail); return; }
    for (const e of succ.get(at) || []) {
      if (!seen.has(e.to)) walk(e.to, [...trail, e], new Set([...seen, e.to]));
    }
  };
  walk(from, [], new Set([from]));
  return found.sort((a, b) => a.length - b.length);
}

// Open a cluster: its sample becomes real nodes on the cluster's relation,
// and the cluster keeps the rest ("108 more").
export function openClusters(graph, open) {
  if (!open?.size) return graph;
  const have = new Set(graph.nodes.map(n => n.key));
  const nodes = [];
  let edges = [...graph.edges];
  for (const n of graph.nodes) {
    if (n.kind !== 'cluster' || !open.has(n.key)) { nodes.push(n); continue; }
    edges = openCluster(n, have, nodes, edges);
  }
  return { ...graph, nodes, edges };
}

// One opened cluster: push its sample (and what is left of it) onto `nodes`,
// and return `edges` with the sample's edges added — or, when nothing is left,
// with the cluster's own edges taken away.
function openCluster(n, have, nodes, edges) {
  for (const s of n.sample.filter(x => !have.has(x.key))) {
    nodes.push({ key: s.key, kind: n.memberKind, id: s.id, label: s.label, type: s.type });
    edges.push(n.side === 'up' ? { from: s.key, to: n.anchor, rel: n.rel } : { from: n.anchor, to: s.key, rel: n.rel });
  }
  const left = n.count - n.sample.length;
  if (left > 0) {
    nodes.push({ ...n, count: left, opened: true });
    return edges;
  }
  return edges.filter(e => e.from !== n.key && e.to !== n.key);
}

// Leave out the edges of hidden relations, and the nodes only they reached.
export function hideRelations(graph, hidden) {
  if (!hidden?.size) return graph;
  const edges = graph.edges.filter(e => !hidden.has(e.rel));
  const { succ, pred } = indexEdges(edges);
  const keep = new Set([graph.focus, ...reach(graph.focus, pred, 'from'), ...reach(graph.focus, succ, 'to')]);
  return { ...graph, nodes: graph.nodes.filter(n => keep.has(n.key)), edges: edges.filter(e => keep.has(e.from) && keep.has(e.to)) };
}
