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
