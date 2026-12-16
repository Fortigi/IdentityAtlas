import { describe, it, expect } from 'vitest';
import { dashboardGraph, dashboardLayout, dashboardPageFor, DASHBOARD_FOCUS, DASHBOARD_GRID } from './dashboardGraph';
import { NODE_W, NODE_H, pathBetween, edgeGeometry } from './accessGraphLayout';
import { REL_STYLES, nodeLook } from './accessGraphPresentation';

const stats = { identities: 1475, principals: 12345, businessRoles: 0, resources: 2_500_000, contexts: 7, systems: 3 };
const byKey = (g) => Object.fromEntries(g.nodes.map(n => [n.key, n]));

describe('dashboardGraph', () => {
  it('puts the accounts at the centre, with one card per kind and its count', () => {
    const g = byKey(dashboardGraph(stats));
    expect(dashboardGraph(stats).focus).toBe(DASHBOARD_FOCUS);
    expect(g[DASHBOARD_FOCUS]).toMatchObject({ label: 'Principals', kind: 'principal', count: 12345, sub: '12k' });
    expect(g['dash:identities']).toMatchObject({ label: 'Identities', kind: 'identity', count: 1475, sub: '1.5k' });
    expect(g['dash:resources']).toMatchObject({ label: 'Resources', count: 2_500_000, sub: '2.5M' });
    expect(g['dash:contexts']).toMatchObject({ label: 'Contexts', kind: 'context', sub: '7' });
    expect(g['dash:systems']).toMatchObject({ label: 'Systems', kind: 'system', count: 3, sub: '3' });
  });

  it('says "None yet" for an empty kind and "…" while the counts load', () => {
    expect(byKey(dashboardGraph(stats))['dash:roles']).toMatchObject({ count: 0, sub: 'None yet' });
    const loading = dashboardGraph(null);
    expect(loading.nodes.every(n => n.sub === '…' && n.count === 0)).toBe(true);
  });

  it('draws each card in the access graph\'s look for its kind', () => {
    const g = byKey(dashboardGraph(stats));
    expect(nodeLook(g['dash:identities']).type).toBe('Person');
    expect(nodeLook(g[DASHBOARD_FOCUS]).type).toBe('Account');
    expect(nodeLook(g['dash:roles']).type).toBe('Business Role');
    expect(nodeLook(g['dash:resources']).type).toBe('Resource');
    expect(nodeLook(g['dash:systems']).type).toBe('System');
  });

  it('links them with the access graph\'s own relations: contexts to nearly everything, and to themselves', () => {
    const { edges } = dashboardGraph(stats);
    for (const e of edges) expect(REL_STYLES[e.rel]).toBeDefined();
    expect(edges.map(e => `${e.from}>${e.to}:${e.rel}`)).toEqual([
      'dash:identities>dash:principals:account',
      'dash:principals>dash:roles:governed',
      'dash:principals>dash:resources:direct',
      'dash:roles>dash:resources:contains',
      'dash:identities>dash:contexts:inContext',
      'dash:principals>dash:contexts:inContext',
      'dash:roles>dash:contexts:inContext',
      'dash:resources>dash:contexts:inContext',
      'dash:contexts>dash:contexts:inContext',
      'dash:principals>dash:systems:inSystem',
      'dash:resources>dash:systems:inSystem',
    ]);
  });

  it('lays the cards out so that no line runs through a card', () => {
    const layout = dashboardLayout(dashboardGraph(stats));
    const { col, row, padX, padTop } = DASHBOARD_GRID;
    const cellOf = (k) => { const p = layout.pos.get(k); return [(p.x - padX) / col, (p.y - padTop) / row]; };
    expect(cellOf('dash:identities')).toEqual([1, 0]);
    expect(cellOf(DASHBOARD_FOCUS)).toEqual([0, 1]);
    expect(cellOf('dash:contexts')).toEqual([2, 1]);
    expect(cellOf('dash:roles')).toEqual([1, 2]);
    expect(cellOf('dash:resources')).toEqual([1, 3]);
    expect(cellOf('dash:systems')).toEqual([0, 3]);
    expect(layout.width).toBe(2 * padX + 2 * col + NODE_W);
    expect(layout.height).toBe(padTop + 3 * row + NODE_H + DASHBOARD_GRID.padBottom);
    // A straight line between the centres of two cards misses every other card
    // (the drawn curves stay within a card's width of that line).
    const centre = (k) => { const p = layout.pos.get(k); return { x: p.x + NODE_W / 2, y: p.y + NODE_H / 2 }; };
    const hits = (a, b, k) => {
      const p = layout.pos.get(k);
      for (let t = 0.05; t < 1; t += 0.05) {
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        if (x > p.x && x < p.x + NODE_W && y > p.y && y < p.y + NODE_H) return true;
      }
      return false;
    };
    for (const e of layout.edges) {
      if (e.from === e.to) continue;
      for (const k of layout.pos.keys()) {
        if (k === e.from || k === e.to) continue;
        expect(hits(centre(e.from), centre(e.to), k), `${e.from}>${e.to} through ${k}`).toBe(false);
      }
    }
    expect(layout.captions).toEqual([]);
  });

  it('draws the lines between stacked cards top to bottom, the contexts loop under its card', () => {
    const layout = dashboardLayout(dashboardGraph(stats));
    expect(layout.edges).toHaveLength(11);
    const vertical = layout.edges.filter(e => layout.vertical.has(e)).map(e => `${e.from}>${e.to}`).sort();
    expect(vertical).toEqual(['dash:principals>dash:systems', 'dash:roles>dash:resources']);
    for (const e of layout.edges) expect(layout.lane.get(e)).toBe(0);
    const ctx = layout.pos.get('dash:contexts');
    const loop = edgeGeometry(ctx, ctx);
    expect(loop.mid.y).toBeGreaterThan(ctx.y + NODE_H);
    // The cell under Contexts is free for the loop.
    expect([...layout.pos.values()].some(p => p.x === ctx.x && p.y > ctx.y)).toBe(false);
  });

  it('hover lights the route to the centre: people on one side, the rest on the other', () => {
    const graph = dashboardGraph(stats);
    const layout = dashboardLayout(graph);
    expect(layout.side.get(DASHBOARD_FOCUS)).toBe('focus');
    expect(layout.side.get('dash:identities')).toBe('up');
    expect(layout.side.get('dash:systems')).toBe('down');
    expect([...pathBetween(layout, 'dash:resources').nodes].sort()).toEqual(['dash:principals', 'dash:resources', 'dash:roles']);
    expect([...pathBetween(layout, 'dash:contexts').nodes].sort()).toEqual(['dash:contexts', 'dash:principals', 'dash:resources', 'dash:roles']);
    expect(pathBetween(layout, 'dash:identities').nodes.has('dash:roles')).toBe(false);
  });

  it('leaves out a card the grid has no cell for', () => {
    const graph = dashboardGraph(stats);
    const extra = { ...graph, nodes: [...graph.nodes, { key: 'dash:other', kind: 'resource' }], edges: [...graph.edges, { from: 'dash:other', to: DASHBOARD_FOCUS, rel: 'direct' }] };
    const layout = dashboardLayout(extra);
    expect(layout.pos.has('dash:other')).toBe(false);
    expect(layout.edges).toHaveLength(11);
  });
  it('opens the same list page as the matching stat card', () => {
    expect(dashboardPageFor('dash:identities')).toBe('identities');
    expect(dashboardPageFor(DASHBOARD_FOCUS)).toBe('principals');
    expect(dashboardPageFor('dash:roles')).toBe('access-packages');
    expect(dashboardPageFor('dash:resources')).toBe('resources');
    expect(dashboardPageFor('dash:contexts')).toBe('contexts');
    expect(dashboardPageFor('dash:systems')).toBe('systems');
    expect(dashboardPageFor('principal:123')).toBeNull();
  });

  it('hands out fresh edges, so a caller cannot change the shared list', () => {
    dashboardGraph(stats).edges[0].rel = 'owner';
    expect(dashboardGraph(stats).edges[0].rel).toBe('account');
  });
});
