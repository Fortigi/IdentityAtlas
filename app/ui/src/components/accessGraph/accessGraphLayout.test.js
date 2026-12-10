import { layoutContextGraph, contextParts } from './accessGraphContextLayout';
import { edgeGeometry } from './accessGraphLayout';
import { describe, it, expect } from 'vitest';
import {
  layoutGraph, findPaths, pathBetween, openClusters, hideRelations, edgePath, edgeLanes, LANE_GAP, reach, indexEdges, NODE_W, NODE_H,
} from './accessGraphLayout';

// focus F. Who has it: u1 direct; nested group N direct; u1 also in N;
// u2 in N; business role BR contains F; u3 governed on BR.
// What it gives: F member of P; P member of Q.
const n = (key, extra = {}) => ({ key, kind: key.split(':')[0], id: key.split(':')[1], label: key, ...extra });
const GRAPH = {
  focus: 'resource:f',
  nodes: ['resource:f', 'principal:u1', 'resource:n', 'principal:u2', 'resource:br', 'principal:u3', 'resource:p', 'resource:q'].map(k => n(k)),
  edges: [
    { from: 'principal:u1', to: 'resource:f', rel: 'direct' },
    { from: 'resource:n', to: 'resource:f', rel: 'direct' },
    { from: 'principal:u1', to: 'resource:n', rel: 'direct' },
    { from: 'principal:u2', to: 'resource:n', rel: 'direct' },
    { from: 'resource:br', to: 'resource:f', rel: 'contains' },
    { from: 'principal:u3', to: 'resource:br', rel: 'governed' },
    { from: 'resource:f', to: 'resource:p', rel: 'direct' },
    { from: 'resource:p', to: 'resource:q', rel: 'direct' },
  ],
};

describe('layoutGraph', () => {
  const L = layoutGraph(GRAPH);
  const x = (k) => L.pos.get(k).x;

  it('puts who has it left of the focus and what it gives right of it', () => {
    expect(L.side.get('principal:u3')).toBe('up');
    expect(L.side.get('resource:q')).toBe('down');
    expect(x('resource:n')).toBeLessThan(x('resource:f'));
    expect(x('resource:p')).toBeGreaterThan(x('resource:f'));
  });

  it('one column per step: a nested group\'s member sits a column further out, Q beyond P', () => {
    expect(x('principal:u2')).toBeLessThan(x('resource:n'));
    expect(x('resource:q')).toBeGreaterThan(x('resource:p'));
    expect(L.upCols).toBe(2);
    expect(L.downCols).toBe(2);
  });

  it('a node reached by a short and a long route sits at the long one, so every arrow runs one way', () => {
    // u1 holds F directly AND through N: it goes left of N.
    expect(x('principal:u1')).toBeLessThan(x('resource:n'));
  });

  it('no two nodes share a spot, and the stage holds every node', () => {
    const spots = [...L.pos.values()].map(p => `${p.x},${p.y}`);
    expect(new Set(spots).size).toBe(spots.length);
    for (const p of L.pos.values()) {
      expect(p.x + NODE_W).toBeLessThanOrEqual(L.width);
      expect(p.y + NODE_H).toBeLessThanOrEqual(L.height);
    }
  });

  it('a cycle stays on the left and its back edge is not drawn across', () => {
    const g = { ...GRAPH, edges: [...GRAPH.edges, { from: 'resource:q', to: 'principal:u2', rel: 'direct' }] };
    const C = layoutGraph(g);
    expect(C.side.get('resource:q')).toBe('up');
    expect(C.edges.every(e => C.side.get(e.from) && C.side.get(e.to))).toBe(true);
  });

  it('a lone focus is one node in the middle', () => {
    const one = layoutGraph({ focus: 'resource:f', nodes: [n('resource:f')], edges: [] });
    expect(one.upCols).toBe(0);
    expect(one.pos.size).toBe(1);
  });
});

describe('paths', () => {
  const L = layoutGraph(GRAPH);

  it('lists every route from a holder to the focus, shortest first', () => {
    const paths = findPaths(L, GRAPH.focus, 'principal:u1');
    expect(paths.map(p => p.map(e => e.to))).toEqual([['resource:f'], ['resource:n', 'resource:f']]);
  });

  it('a route on the right runs from the focus out to the node', () => {
    expect(findPaths(L, GRAPH.focus, 'resource:q').map(p => p.map(e => e.rel))).toEqual([['direct', 'direct']]);
  });

  it('the focus and unknown nodes have no route', () => {
    expect(findPaths(L, GRAPH.focus, 'resource:f')).toEqual([]);
    expect(findPaths(L, GRAPH.focus, 'resource:zz')).toEqual([]);
  });

  it('stops at the asked-for number of routes', () => {
    expect(findPaths(L, GRAPH.focus, 'principal:u1', 1)).toHaveLength(1);
  });

  it('pathBetween lights the node, what lies between and the focus — not the side branches', () => {
    const lit = pathBetween(L, 'principal:u3');
    expect([...lit.nodes].sort()).toEqual(['principal:u3', 'resource:br', 'resource:f']);
    expect(lit.has({ from: 'resource:br', to: 'resource:f' })).toBe(true);
    expect(lit.has({ from: 'resource:n', to: 'resource:f' })).toBe(false);
    expect(pathBetween(L, 'resource:f')).toBeNull();
  });
});

describe('parallel lines', () => {
  const member = { from: 'principal:o', to: 'resource:g', rel: 'direct' };
  const owner = { from: 'principal:o', to: 'resource:g', rel: 'owner' };
  const other = { from: 'principal:x', to: 'resource:g', rel: 'direct' };

  it('two lines between one pair sit either side of the middle; a single line stays on it', () => {
    const lane = edgeLanes([member, other, owner]);
    expect([lane.get(member), lane.get(owner), lane.get(other)]).toEqual([-0.5, 0.5, 0]);
  });

  it('a lane shifts both ends of the curve', () => {
    const y = NODE_H / 2 + LANE_GAP;
    expect(edgePath({ x: 0, y: 0 }, { x: 300, y: 0 }, 1)).toMatch(new RegExp(`^M ${NODE_W} ${y} C .* 297 ${y} M`));
  });

  it('an owner who is also a member reaches the focus two ways', () => {
    const graph = { focus: 'resource:g', nodes: [{ key: 'resource:g' }, { key: 'principal:o' }], edges: [member, owner] };
    const layout = layoutGraph(graph);
    expect(layout.lane.get(layout.edges[1])).toBe(0.5);
    expect(findPaths(layout, 'resource:g', 'principal:o').map(p => p[0].rel)).toEqual(['direct', 'owner']);
  });
});

describe('openClusters', () => {
  const cluster = { key: 'cluster:up:resource:n:direct', kind: 'cluster', side: 'up', anchor: 'resource:n', rel: 'direct', memberKind: 'principal', count: 40, sample: [{ key: 'principal:s1', id: 's1', label: 'S1', type: 'User' }, { key: 'principal:u2', id: 'u2', label: 'U2' }] };
  const g = { ...GRAPH, nodes: [...GRAPH.nodes, cluster], edges: [...GRAPH.edges, { from: cluster.key, to: 'resource:n', rel: 'direct' }] };

  it('leaves the graph alone when nothing is open', () => {
    expect(openClusters(g, new Set())).toBe(g);
  });

  it('draws the sample on the cluster\'s relation and keeps the rest as "more"', () => {
    const o = openClusters(g, new Set([cluster.key]));
    expect(o.edges).toContainEqual({ from: 'principal:s1', to: 'resource:n', rel: 'direct' });
    expect(o.nodes.find(x => x.key === 'principal:s1')).toMatchObject({ kind: 'principal', label: 'S1', type: 'User' });
    expect(o.nodes.find(x => x.key === cluster.key)).toMatchObject({ count: 38, opened: true });
    // A sample member already drawn is not drawn twice.
    expect(o.nodes.filter(x => x.key === 'principal:u2')).toHaveLength(1);
  });

  it('a cluster whose whole sample is shown disappears with its edge', () => {
    const small = { ...cluster, count: 2 };
    const o = openClusters({ ...g, nodes: [...GRAPH.nodes, small] }, new Set([cluster.key]));
    expect(o.nodes.some(x => x.key === cluster.key)).toBe(false);
    expect(o.edges.some(e => e.from === cluster.key)).toBe(false);
  });
});

describe('hideRelations', () => {
  it('drops the hidden relations and whatever only they reached', () => {
    const h = hideRelations(GRAPH, new Set(['contains']));
    expect(h.nodes.map(x => x.key)).not.toContain('resource:br');
    expect(h.nodes.map(x => x.key)).not.toContain('principal:u3');
    expect(h.nodes.map(x => x.key)).toContain('resource:n');
  });
  it('keeps a node still reached another way', () => {
    const h = hideRelations(GRAPH, new Set(['direct']));
    expect(h.nodes.map(x => x.key).sort()).toEqual(['principal:u3', 'resource:br', 'resource:f']);
  });
  it('is the same graph when nothing is hidden', () => {
    expect(hideRelations(GRAPH, new Set())).toBe(GRAPH);
  });
});

describe('helpers', () => {
  it('reach follows the map both ways', () => {
    const { succ, pred } = indexEdges(GRAPH.edges);
    expect([...reach('resource:f', succ, 'to')].sort()).toEqual(['resource:p', 'resource:q']);
    expect(reach('resource:f', pred, 'from').has('principal:u3')).toBe(true);
  });
  it('an edge leaves the right edge of one node and ends at the left edge of the next', () => {
    expect(edgePath({ x: 0, y: 0 }, { x: 300, y: 100 })).toMatch(new RegExp(`^M ${NODE_W} ${NODE_H / 2} C .* 297 ${100 + NODE_H / 2} M`));
  });
});

describe('the manager of the centre', () => {
  const g = (extraUp = []) => ({
    focus: 'principal:c',
    nodes: [{ key: 'principal:c' }, { key: 'principal:boss' }, { key: 'resource:g' }, ...extraUp.map(k => ({ key: k }))],
    edges: [{ from: 'principal:c', to: 'resource:g', rel: 'direct' }, { from: 'principal:c', to: 'principal:boss', rel: 'manager' },
      ...extraUp.map(k => ({ from: k, to: 'principal:c', rel: 'owner' }))],
  });
  it('sits left of the centre, one row above it, not among what it gives', () => {
    const L = layoutGraph(g());
    const [c, boss, grp] = ['principal:c', 'principal:boss', 'resource:g'].map(k => L.pos.get(k));
    expect(boss.x).toBeLessThan(c.x);
    expect(c.y - boss.y).toBe(54);
    expect(grp.x).toBeGreaterThan(c.x);
    expect(L.side.get('principal:boss')).toBe('down');
    expect(L.captions.map(x => x.key)).toEqual(['down']);
  });
  it('with holders on the left, it sits just above them', () => {
    const L = layoutGraph(g(['principal:o1', 'principal:o2']));
    const tops = ['principal:o1', 'principal:o2'].map(k => L.pos.get(k).y);
    expect(L.pos.get('principal:boss').x).toBe(L.pos.get('principal:o1').x);
    expect(Math.min(...tops) - L.pos.get('principal:boss').y).toBe(54);
    expect(L.captions.map(x => x.key)).toEqual(['up', 'down']);
  });
  it('direct reports sit left of the centre, under its manager, each line pointing at the centre', () => {
    const graph = g();
    graph.nodes.push({ key: 'principal:r1' }, { key: 'principal:r2' });
    graph.edges.push({ from: 'principal:r1', to: 'principal:c', rel: 'manager' }, { from: 'principal:r2', to: 'principal:c', rel: 'manager' });
    const L = layoutGraph(graph);
    const [c, boss, r1, r2] = ['principal:c', 'principal:boss', 'principal:r1', 'principal:r2'].map(k => L.pos.get(k));
    expect(r1.x).toBe(boss.x);
    expect(r1.x).toBeLessThan(c.x);
    expect(Math.min(r1.y, r2.y) - boss.y).toBe(54);
    expect(L.side.get('principal:r1')).toBe('up');
    expect(L.edges.filter(e => e.rel === 'manager')).toHaveLength(3);
  });
  it('is drawn right to left, its arrow pointing at the manager', () => {
    const { d } = edgeGeometry({ x: 300, y: 0 }, { x: 0, y: 0 });
    expect(d).toMatch(new RegExp(`^M 300 ${NODE_H / 2} C .* ${NODE_W + 3} ${NODE_H / 2} M ${NODE_W + 9} `));
  });
});

describe('a context at the centre', () => {
  // ctx sits in top; o1 Accountable, i1 Responsible and member; u1, r1 members;
  // sub-units s1, s2, s3; s1 holds u5 (ring 2). u6 holds u1 (ring 2, right) and
  // is in s1 too, a line between two parts.
  const graph = {
    focus: 'context:ctx',
    nodes: ['context:ctx', 'context:top', 'principal:o1', 'identity:i1', 'principal:u1', 'resource:r1', 'context:s1', 'context:s2', 'context:s3', 'principal:u5', 'principal:u6'].map(key => ({ key })),
    edges: [
      { from: 'context:ctx', to: 'context:top', rel: 'inContext' },
      { from: 'principal:o1', to: 'context:ctx', rel: 'accountable' },
      { from: 'identity:i1', to: 'context:ctx', rel: 'inContext' },
      { from: 'identity:i1', to: 'context:ctx', rel: 'responsible' },
      { from: 'principal:u1', to: 'context:ctx', rel: 'inContext' },
      { from: 'resource:r1', to: 'context:ctx', rel: 'inContext' },
      { from: 'context:s1', to: 'context:ctx', rel: 'inContext' },
      { from: 'context:s2', to: 'context:ctx', rel: 'inContext' },
      { from: 'context:s3', to: 'context:ctx', rel: 'inContext' },
      { from: 'principal:u5', to: 'context:s1', rel: 'inContext' },
      { from: 'principal:u6', to: 'principal:u1', rel: 'direct' },
      { from: 'principal:u6', to: 'context:s1', rel: 'inContext' },
    ],
  };
  const L = layoutContextGraph(graph);
  const p = (k) => L.pos.get(k);
  const c = p('context:ctx');

  it('puts each node in its part, a role winning over membership', () => {
    const { part, ring } = contextParts(graph);
    expect(Object.fromEntries(part)).toEqual({
      'principal:o1': 'top', 'identity:i1': 'top', 'principal:u1': 'right', 'resource:r1': 'right',
      'context:s1': 'bottom', 'context:s2': 'bottom', 'context:s3': 'bottom', 'context:top': 'left', 'principal:u5': 'bottom', 'principal:u6': 'right',
    });
    expect(ring.get('principal:u5')).toBe(2);
  });
  it('the context it sits in left, who answers above, members right, sub-units below', () => {
    expect(p('context:top').x).toBeLessThan(c.x);
    expect(p('context:top').y).toBe(c.y);
    expect(p('principal:o1').y).toBeLessThan(c.y);
    expect(p('principal:o1').x).toBe(c.x);
    expect(p('identity:i1').x).toBeGreaterThan(c.x);
    expect(p('principal:u1').x).toBeGreaterThan(c.x);
    expect(p('resource:r1').y - p('principal:u1').y).toBe(54);
    for (const s of ['context:s1', 'context:s2', 'context:s3']) expect(p(s).y).toBeGreaterThan(c.y);
  });
  it('sub-units fill two columns under the parent and the centre; the next ring starts a new row', () => {
    expect(p('context:s1').x).toBe(p('context:top').x);
    expect(p('context:s2').x).toBe(c.x);
    expect(p('context:s3').y - p('context:s1').y).toBe(54);
    expect(p('principal:u5').y - p('context:s3').y).toBe(54);
  });
  it('draws lines inside a part and to the centre only, up and down ones vertically', () => {
    expect(L.edges.some(e => e.from === 'principal:u6' && e.to === 'context:s1')).toBe(false);
    expect(L.edges.some(e => e.from === 'principal:u6' && e.to === 'principal:u1')).toBe(true);
    expect(p('principal:u6').x).toBeGreaterThan(p('principal:u1').x);
    expect(L.edges.some(e => e.from === 'principal:u5' && e.to === 'context:s1')).toBe(true);
    const v = (from) => L.edges.filter(e => e.from === from).every(e => L.vertical.has(e));
    expect(v('context:s1') && v('principal:o1')).toBe(true);
    expect(L.edges.filter(e => e.from === 'principal:u1').some(e => L.vertical.has(e))).toBe(false);
    expect(L.side.get('context:top')).toBe('down');
    expect(L.side.get('principal:u1')).toBe('up');
  });
  it('a caption over each part', () => {
    expect(Object.fromEntries(L.captions.map(k => [k.key, k.x]))).toEqual({ top: c.x, left: p('context:top').x, right: p('principal:u1').x, bottom: p('context:s1').x });
    for (const k of L.captions) expect(k.y).toBeGreaterThanOrEqual(0);
    expect(L.height).toBe(p('principal:u5').y + NODE_H + 16);
  });
  it('without members, sub-units spread over four columns; without a parent nothing sits left', () => {
    const lone = layoutContextGraph({ focus: 'context:a', nodes: ['context:a', 'context:b1', 'context:b2', 'context:b3', 'context:b4'].map(key => ({ key })),
      edges: ['b1', 'b2', 'b3', 'b4'].map(b => ({ from: `context:${b}`, to: 'context:a', rel: 'inContext' })) });
    expect(new Set(['b1', 'b2', 'b3', 'b4'].map(b => lone.pos.get(`context:${b}`).y)).size).toBe(1);
    expect(lone.captions.map(k => k.key)).toEqual(['bottom']);
  });
  it('the same unit held as another kind of member sits under the centre; what it holds joins the members', () => {
    const g = {
      focus: 'context:ppl',
      nodes: ['context:ppl', 'context:res', 'identity:i1', 'identity:i2', 'resource:r1', 'resource:r2', 'context:sub'].map(key => ({ key })),
      edges: [
        { from: 'identity:i1', to: 'context:ppl', rel: 'inContext' },
        { from: 'identity:i2', to: 'context:ppl', rel: 'inContext' },
        { from: 'context:res', to: 'context:ppl', rel: 'same', source: 'context:ppl' },
        { from: 'resource:r1', to: 'context:res', rel: 'inContext' },
        { from: 'resource:r2', to: 'context:res', rel: 'inContext' },
        { from: 'context:sub', to: 'context:ppl', rel: 'inContext' },
      ],
    };
    const { part, ring } = contextParts(g);
    expect(part.get('context:res')).toBe('twin');
    expect(part.get('resource:r1')).toBe('twin');
    expect(ring.get('resource:r1')).toBe(2);
    const T = layoutContextGraph(g);
    const at = (k) => T.pos.get(k);
    const centre = at('context:ppl');
    expect(at('context:res')).toEqual({ x: centre.x, y: centre.y + 81 });
    expect(at('resource:r1').x).toBe(at('identity:i1').x);
    expect(at('resource:r1').y - at('identity:i2').y).toBe(54);
    expect(at('context:sub').y).toBeGreaterThan(at('context:res').y + NODE_H);
    const line = T.edges.find(e => e.rel === 'same');
    expect(T.vertical.has(line)).toBe(true);
    expect(T.edges.some(e => e.from === 'resource:r1' && e.to === 'context:res')).toBe(true);
    expect(T.side.get('context:res')).toBe('up');
  });
  it('two twins stack under the centre', () => {
    const g = {
      focus: 'context:res',
      nodes: ['context:res', 'context:ppl', 'context:acc'].map(key => ({ key })),
      edges: [
        { from: 'context:ppl', to: 'context:res', rel: 'same', source: 'context:ppl' },
        { from: 'context:acc', to: 'context:res', rel: 'same', source: 'context:acc' },
      ],
    };
    const T = layoutContextGraph(g);
    expect(T.pos.get('context:acc').y - T.pos.get('context:ppl').y).toBe(81);
  });
  it('a vertical line runs bottom to top of the nodes, its arrow pointing the way it goes', () => {
    const up = edgeGeometry({ x: 0, y: 200 }, { x: 0, y: 0 }, 0, true);
    expect(up.d).toMatch(new RegExp(`^M ${NODE_W / 2} 200 C .* ${NODE_W / 2} ${NODE_H + 3} M ${NODE_W / 2 - 4} ${NODE_H + 9} `));
    const down = edgeGeometry({ x: 0, y: 0 }, { x: 0, y: 200 }, 1, true);
    expect(down.d).toMatch(new RegExp(`^M ${NODE_W / 2 + 8} ${NODE_H} C .* 197 M `));
    expect(down.mid).toEqual({ x: NODE_W / 2 + 8 + 100, y: (NODE_H + 197) / 2 });
  });
});
