// Access graph — the layout around a context at the centre, pure.
//
// A context reads like an org chart rather than a flow: the context it sits in
// on the left, who is Accountable or Responsible for it above, its sub-units
// below, its members (accounts, persons, resources) on the right. A node two or
// more steps out sits in the part of the node it is reached through, one step
// further out (a sub-unit's own members below the sub-unit).
//
// The same unit held as another kind of member (a project's people and its
// resources) is its twin: it sits straight under the centre, like the copy of
// a synced account under its source, and what the twin holds joins the
// members on the right, under the centre's own.

import { indexEdges, edgeLanes, NODE_W, NODE_H } from './accessGraphLayout';
import { PAIR_GAP_ROWS } from './accessGraphSyncedPairs';

const PITCH = 240;     // column to column
const ROW = 54;        // row to row
const CAP = 24;        // room for a part's caption over its first row
const PAD_X = 16;
const PAD_Y = 8;
const ROLE_RELS = new Set(['accountable', 'responsible']);
const TOP_COLS = [0, 1, -1, 2];  // who answers for it: over the centre first
const LABEL_LIFT = 18;           // a caption sits this far above its part's first row

// The part of a node one step from the centre, by how it is linked to it: an
// Accountable or Responsible line wins over being a member too.
function partOf(edges) {
  if (edges.some(e => e.rel === 'same')) return 'twin';
  if (edges.some(e => ROLE_RELS.has(e.rel))) return 'top';
  return edges[0].from.startsWith('context:') ? 'bottom' : 'right';
}

// The edges into the focus, grouped by the node they come from.
function edgesByNeighbour(edges) {
  const near = new Map();
  for (const e of edges) {
    if (!near.has(e.from)) near.set(e.from, []);
    near.get(e.from).push(e);
  }
  return near;
}

// The nodes one step further out from key: away from the centre on its own side.
function stepOut(key, side, succ, pred) {
  return side === 'left' ? (succ.get(key) || []).map(e => e.to) : (pred.get(key) || []).map(e => e.from);
}

// Every node's part and ring (steps from the centre), breadth first.
export function contextParts(graph) {
  const { focus } = graph;
  const { succ, pred } = indexEdges(graph.edges);
  const part = new Map();
  const ring = new Map();
  let frontier = [];
  const add = (key, p, r) => { part.set(key, p); ring.set(key, r); frontier.push(key); };
  for (const [key, edges] of edgesByNeighbour(pred.get(focus) || [])) add(key, partOf(edges), 1);
  for (const e of succ.get(focus) || []) if (!part.has(e.to)) add(e.to, 'left', 1);
  for (let r = 2; frontier.length; r++) {
    const at = frontier;
    frontier = [];
    for (const key of at) {
      for (const next of stepOut(key, part.get(key), succ, pred)) if (next !== focus && !part.has(next)) add(next, part.get(key), r);
    }
  }
  return { part, ring };
}

// Rows of at most cols.length nodes; each ring starts a row of its own.
function grid(keys, cols, ring) {
  const cells = [];
  let row = -1;
  let i = cols.length;
  let atRing = 0;
  for (const key of keys) {
    if (i >= cols.length || ring.get(key) !== atRing) { row++; i = 0; atRing = ring.get(key); }
    cells.push([key, cols[i++], row]);
  }
  return { cells, rows: row + 1 };
}

// One column per ring, outward in `dir`, top to bottom; `used` carries on
// under the rows a column already has.
function columns(keys, ring, dir, used = new Map(), shift = 0) {
  return keys.map(key => {
    const r = ring.get(key) - shift;
    const row = used.get(r) || 0;
    used.set(r, row + 1);
    return [key, dir * r, row];
  });
}

// The twins under the centre (column 0, rows in units of ROW), and what they
// hold one column nearer than its ring, under the members already there.
function twinCells(keys, ring, used) {
  const twins = keys.filter(k => ring.get(k) === 1);
  const under = twins.map((k, i) => [k, 0, (i + 1) * PAIR_GAP_ROWS]);
  return { under, held: columns(keys.filter(k => ring.get(k) > 1), ring, 1, used, 1) };
}

/**
 * Lay out a graph whose focus is a context.
 * @returns the same shape as layoutGraph, plus `vertical` (the edges drawn top to bottom)
 */
export function layoutContextGraph(graph) {
  const { focus } = graph;
  const { part, ring } = contextParts(graph);
  const keysOf = (p) => graph.nodes.map(n => n.key).filter(k => part.get(k) === p).sort((a, b) => ring.get(a) - ring.get(b));
  const right = keysOf('right');
  const top = grid(keysOf('top'), TOP_COLS, ring);
  const bottom = grid(keysOf('bottom'), right.length ? [-1, 0] : [-1, 0, 1, 2], ring);
  const left = columns(keysOf('left'), ring, -1);
  const usedRight = new Map();
  const rightCells = columns(right, ring, 1, usedRight);
  const twin = twinCells(keysOf('twin'), ring, usedRight);

  const yTop = PAD_Y + CAP;
  const yCentre = PAD_Y + (top.rows ? CAP + top.rows * ROW : 0) + CAP;
  const leftRows = Math.max(1, ...left.map(c => c[2] + 1), ...twin.under.map(c => c[2] + 1));
  const yBottom = yCentre + leftRows * ROW + CAP;
  const placed = [[focus, 0, yCentre]];
  for (const [k, c, r] of top.cells) placed.push([k, c, yTop + (top.rows - 1 - r) * ROW]);
  for (const [k, c, r] of left) placed.push([k, c, yCentre + r * ROW]);
  for (const [k, c, r] of [...rightCells, ...twin.under, ...twin.held]) placed.push([k, c, yCentre + Math.round(r * ROW)]);
  for (const [k, c, r] of bottom.cells) placed.push([k, c, yBottom + r * ROW]);

  const minCol = Math.min(...placed.map(p => p[1]));
  const maxCol = Math.max(...placed.map(p => p[1]));
  const x = (c) => PAD_X + (c - minCol) * PITCH;
  const pos = new Map(placed.map(([k, c, y]) => [k, { x: x(c), y }]));
  const side = new Map([[focus, 'focus']]);
  for (const [k, p] of part) side.set(k, p === 'left' ? 'down' : 'up');

  // An edge is drawn inside one part, or between a part and the centre.
  const edges = graph.edges.filter(e => pos.has(e.from) && pos.has(e.to)
    && (e.from === focus || e.to === focus || part.get(e.from) === part.get(e.to)));
  const upDown = (k) => ['top', 'bottom'].includes(part.get(k));
  const vertical = new Set(edges.filter(e => upDown(e.from) || upDown(e.to) || e.rel === 'same'));

  const captions = [];
  const caption = (key, cells, y) => { if (cells.length) captions.push({ key, x: x(Math.min(...cells.map(c => c[1]))), y: y - LABEL_LIFT }); };
  caption('top', top.cells, yTop);
  caption('left', left, yCentre);
  caption('right', right.map(k => [k, 1]), yCentre);
  caption('bottom', bottom.cells, yBottom);

  return {
    pos, side, edges, vertical, captions,
    lane: edgeLanes(edges),
    upCols: 0, downCols: 0,
    width: x(maxCol) + NODE_W + PAD_X,
    height: Math.max(...placed.map(p => p[2])) + NODE_H + 16,
  };
}
