import { describe, it, expect } from 'vitest';
import { syncedPairs, foldPairs, unfoldPairs, syncRoles, orderForPairs } from './accessGraphSyncedPairs';
import { layoutGraph, NODE_W, NODE_H } from './accessGraphLayout';

const n = (key, extra = {}) => ({ key, kind: key.split(':')[0], id: key.split(':')[1], label: key, ...extra });
const ENTRA = 'principal:entra';
const AD = 'principal:ad';
const synced = (from, to, source = AD) => ({ from, to, rel: 'synced', source });

describe('syncedPairs', () => {
  it('reads each pair from its line: the near half, the far half, which is the source', () => {
    const g = { focus: ENTRA, nodes: [n(ENTRA), n(AD)], edges: [synced(ENTRA, AD)] };
    expect(syncedPairs(g)).toEqual([{ near: ENTRA, far: AD, source: AD, copy: ENTRA, edge: g.edges[0] }]);
  });

  it('knows the copy when the walk crossed from the source', () => {
    const g = { focus: AD, nodes: [n(ENTRA), n(AD)], edges: [synced(AD, ENTRA)] };
    expect(syncedPairs(g)[0]).toMatchObject({ near: AD, far: ENTRA, source: AD, copy: ENTRA });
  });

  it('skips a line without a source, one to a node not drawn, other relations, and a half already paired', () => {
    const g = {
      focus: ENTRA,
      nodes: [n(ENTRA), n(AD), n('principal:x')],
      edges: [
        { from: ENTRA, to: AD, rel: 'synced' },
        synced(ENTRA, 'principal:gone'),
        { from: ENTRA, to: AD, rel: 'manager', source: AD },
        synced('principal:x', AD),
        synced(ENTRA, 'principal:x', 'principal:x'),
      ],
    };
    // Only the last two qualify, and they share no half... but x is in both: the first wins.
    expect(syncedPairs(g).map(p => [p.near, p.far])).toEqual([['principal:x', AD]]);
  });
});

describe('foldPairs', () => {
  it('moves the far half\'s lines onto the near half and drops the pair line and the far node', () => {
    const g = {
      focus: ENTRA,
      nodes: [n(ENTRA), n(AD), n('resource:ad-group')],
      edges: [synced(ENTRA, AD), { from: AD, to: 'resource:ad-group', rel: 'direct' }],
    };
    const folded = foldPairs(g, syncedPairs(g));
    expect(folded.nodes.map(x => x.key)).toEqual([ENTRA, 'resource:ad-group']);
    expect(folded.edges).toEqual([{ from: ENTRA, to: 'resource:ad-group', rel: 'direct' }]);
    // The graph it was given is left as it was.
    expect(g.edges[1].from).toBe(AD);
  });

  it('drops a line that folds onto itself, and returns the same graph when there are no pairs', () => {
    const g = { focus: ENTRA, nodes: [n(ENTRA), n(AD)], edges: [synced(ENTRA, AD), { from: AD, to: ENTRA, rel: 'manager' }] };
    expect(foldPairs(g, syncedPairs(g)).edges).toEqual([]);
    const plain = { focus: ENTRA, nodes: [n(ENTRA)], edges: [] };
    expect(foldPairs(plain, [])).toBe(plain);
  });
});

describe('unfoldPairs and syncRoles', () => {
  it('puts the source in the slot and the copy under it, on the near half\'s side', () => {
    const pairs = [{ near: ENTRA, far: AD, source: AD, copy: ENTRA }];
    const pos = new Map([[ENTRA, { x: 10, y: 100 }]]);
    const side = new Map([[ENTRA, 'down']]);
    unfoldPairs(pairs, pos, side, 81);
    expect(pos.get(AD)).toEqual({ x: 10, y: 100 });
    expect(pos.get(ENTRA)).toEqual({ x: 10, y: 181 });
    expect(side.get(AD)).toBe('down');
    expect(syncRoles(pairs)).toEqual(new Map([[AD, 'source'], [ENTRA, 'copy']]));
  });

  it('the other half of a focus sits on the "what it gives" side, not at the centre', () => {
    const side = new Map([[ENTRA, 'focus']]);
    unfoldPairs([{ near: ENTRA, far: AD, source: AD, copy: ENTRA }], new Map([[ENTRA, { x: 0, y: 0 }]]), side, 81);
    expect(side.get(AD)).toBe('down');
  });

  it('leaves a pair whose near half was not placed', () => {
    const pos = new Map();
    unfoldPairs([{ near: ENTRA, far: AD, source: AD, copy: ENTRA }], pos, new Map(), 81);
    expect(pos.size).toBe(0);
  });
});

const noOverlap = (L) => {
  const boxes = [...L.pos.entries()];
  for (const [ka, a] of boxes) {
    for (const [kb, b] of boxes) {
      if (ka < kb && Math.abs(a.x - b.x) < NODE_W && Math.abs(a.y - b.y) < NODE_H) throw new Error(`${ka} overlaps ${kb}`);
    }
  }
  for (const p of L.pos.values()) {
    expect(p.y + NODE_H).toBeLessThanOrEqual(L.height);
    expect(p.y).toBeGreaterThanOrEqual(0);
  }
};

describe('layoutGraph — a synced pair is one account', () => {
  // Centred on the Entra copy: it holds an Entra group, its AD source holds an
  // AD group; a second Entra group sits under the first.
  const G = {
    focus: ENTRA,
    nodes: [n(ENTRA), n(AD), n('resource:eg1'), n('resource:eg2'), n('resource:adg')],
    edges: [
      { from: ENTRA, to: 'resource:eg1', rel: 'direct' },
      { from: ENTRA, to: 'resource:eg2', rel: 'direct' },
      synced(ENTRA, AD),
      { from: AD, to: 'resource:adg', rel: 'direct' },
    ],
  };
  const L = layoutGraph(G);
  const p = (k) => L.pos.get(k);

  it('puts both halves in one column, the source on top and the copy under it', () => {
    expect(p(AD).x).toBe(p(ENTRA).x);
    expect(p(ENTRA).y - p(AD).y).toBe(81);
  });

  it('what the AD half holds sits one column out, with what the Entra half holds', () => {
    expect(p('resource:adg').x).toBe(p('resource:eg1').x);
    expect(p('resource:adg').x).toBeGreaterThan(p(ENTRA).x);
    expect(L.downCols).toBe(1);
  });

  it('draws the pair line top to bottom, from the source to the copy, and names each half', () => {
    const line = G.edges[2];
    expect(L.edges).toContain(line);
    expect(L.vertical.has(line)).toBe(true);
    // The walk crossed from the copy, so the line is drawn the other way round.
    expect(L.flipped.has(line)).toBe(true);
    expect(L.syncRole.get(AD)).toBe('source');
    expect(L.syncRole.get(ENTRA)).toBe('copy');
    expect(L.side.get(AD)).toBe('down');
  });

  it('no two cards overlap, and the stage holds them', () => noOverlap(L));

  it('crossed from the source, the line is drawn as it runs', () => {
    const fromAd = layoutGraph({ focus: AD, nodes: [n(ENTRA), n(AD)], edges: [synced(AD, ENTRA)] });
    expect(fromAd.flipped.size).toBe(0);
    expect(fromAd.pos.get(ENTRA).y - fromAd.pos.get(AD).y).toBe(81);
  });

  it('a person with the pair and another account: the pair shares one column without running into the other', () => {
    const I = 'identity:carla';
    const L2 = layoutGraph({
      focus: I,
      nodes: [n(I), n(ENTRA), n(AD), n('principal:admin'), n('resource:g')],
      edges: [
        { from: I, to: ENTRA, rel: 'account' },
        { from: I, to: AD, rel: 'account' },
        { from: I, to: 'principal:admin', rel: 'account' },
        synced(ENTRA, AD),
        { from: AD, to: 'resource:g', rel: 'direct' },
      ],
    });
    expect(L2.pos.get(AD).x).toBe(L2.pos.get(ENTRA).x);
    expect(L2.pos.get('principal:admin').x).toBe(L2.pos.get(ENTRA).x);
    expect(L2.pos.get(AD).y).toBeLessThan(L2.pos.get(ENTRA).y);
    noOverlap(L2);
  });

  it('a graph without pairs has no vertical lines and no roles', () => {
    const plain = layoutGraph({ focus: ENTRA, nodes: [n(ENTRA), n('resource:eg1')], edges: [{ from: ENTRA, to: 'resource:eg1', rel: 'direct' }] });
    expect(plain.vertical.size).toBe(0);
    expect(plain.syncRole.size).toBe(0);
  });
});

describe('orderForPairs', () => {
  const pairs = [{ near: ENTRA, far: AD, source: AD, copy: ENTRA }];
  it('stacks what the source holds above what the copy holds, and what both hold in between', () => {
    const edges = [
      { from: ENTRA, to: 'resource:e1', rel: 'direct' }, { from: ENTRA, to: 'resource:both', rel: 'direct' },
      { from: AD, to: 'resource:a1', rel: 'direct' }, { from: AD, to: 'resource:both', rel: 'direct' },
      { from: 'identity:carla', to: AD, rel: 'account' }, synced(ENTRA, AD),
    ];
    const order = ['identity:carla', ENTRA, 'resource:e1', 'resource:both', 'resource:a1', 'resource:x'];
    // The person holds the source, so it ranks with the source's neighbours — it is
    // on the other side of the pair, where only its own siblings' order counts.
    expect(orderForPairs(order, pairs, edges)).toEqual(['identity:carla', ENTRA, 'resource:a1', 'resource:x', 'resource:both', 'resource:e1']);
  });

  it('leaves the order alone without pairs', () => {
    const order = ['a', 'b'];
    expect(orderForPairs(order, [], [])).toBe(order);
  });
});

describe('layoutGraph — the same picture whichever half is the centre', () => {
  // As the API sends it centred on the copy: the Entra groups come first.
  const edgesFrom = (near) => [
    { from: ENTRA, to: 'resource:eg1', rel: 'direct' },
    { from: ENTRA, to: 'resource:eg2', rel: 'direct' },
    { from: ENTRA, to: 'context:mgmt', rel: 'inContext' },
    near === ENTRA ? synced(ENTRA, AD) : synced(AD, ENTRA),
    { from: AD, to: 'resource:adg1', rel: 'direct' },
    { from: AD, to: 'resource:adg2', rel: 'direct' },
  ];
  const nodes = [n(ENTRA), n('resource:eg1'), n('resource:eg2'), n('context:mgmt'), n(AD), n('resource:adg1'), n('resource:adg2')];
  const ys = (L, keys) => keys.map(k => L.pos.get(k).y);
  const AD_KIDS = ['resource:adg1', 'resource:adg2'];
  const ENTRA_KIDS = ['resource:eg1', 'resource:eg2', 'context:mgmt'];

  it.each([['the copy', ENTRA], ['the source', AD]])('centred on %s, the lines of the source card run above those of the copy card, so none cross', (_, focus) => {
    const L = layoutGraph({ focus, nodes, edges: edgesFrom(focus) });
    expect(Math.max(...ys(L, AD_KIDS))).toBeLessThan(Math.min(...ys(L, ENTRA_KIDS)));
    expect(L.pos.get(AD).y).toBeLessThan(L.pos.get(ENTRA).y);
    noOverlap(L);
  });

  it('stacks the cards in the same order either way', () => {
    const order = (L) => [...L.pos.entries()].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x).map(([k]) => k);
    expect(order(layoutGraph({ focus: ENTRA, nodes, edges: edgesFrom(ENTRA) })))
      .toEqual(order(layoutGraph({ focus: AD, nodes, edges: edgesFrom(AD) })));
  });
});
