import { describe, it, expect } from 'vitest';
import { dashboardGraph, dashboardLayout, dashboardPageFor, DASHBOARD_FOCUS, DASHBOARD_GRID } from './dashboardGraph';
import { NODE_W, NODE_H, pathBetween } from './accessGraphLayout';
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

  it('links them with the access graph\'s own relations', () => {
    const { edges } = dashboardGraph(stats);
    for (const e of edges) expect(REL_STYLES[e.rel]).toBeDefined();
    expect(edges.map(e => `${e.from}>${e.to}:${e.rel}`)).toEqual([
      'dash:identities>dash:principals:account',
      'dash:principals>dash:roles:governed',
      'dash:principals>dash:resources:direct',
      'dash:roles>dash:resources:contains',
      'dash:principals>dash:contexts:inContext',
      'dash:principals>dash:systems:inSystem',
      'dash:resources>dash:systems:inSystem',
    ]);
  });

  it('lays the cards out in a 3 × 3 grid: people, accounts, what they get; contexts and systems below', () => {
    const graph = dashboardGraph(stats);
    const layout = dashboardLayout(graph);
    const { col, row, padX, padTop } = DASHBOARD_GRID;
    const at = (k) => layout.pos.get(k);
    expect(at('dash:identities')).toEqual({ x: padX, y: padTop + row });
    expect(at(DASHBOARD_FOCUS)).toEqual({ x: padX + col, y: padTop + row });
    expect(at('dash:roles')).toEqual({ x: padX + 2 * col, y: padTop });
    expect(at('dash:resources')).toEqual({ x: padX + 2 * col, y: padTop + row });
    expect(at('dash:contexts')).toEqual({ x: padX + col, y: padTop + 2 * row });
    expect(at('dash:systems')).toEqual({ x: padX + 2 * col, y: padTop + 2 * row });
    expect(layout.width).toBe(2 * padX + 2 * col + NODE_W);
    expect(layout.height).toBe(padTop + 2 * row + NODE_H + DASHBOARD_GRID.padBottom);
    // No card overlaps another, and the gaps leave room for a line and its label.
    const boxes = [...layout.pos.values()];
    for (const a of boxes) for (const b of boxes) {
      if (a === b) continue;
      expect(Math.abs(a.x - b.x) >= NODE_W + 80 || Math.abs(a.y - b.y) >= NODE_H + 40).toBe(true);
    }
    // The zoom controls (top right, 8 px in, 32 px tall) stay clear of the top row.
    expect(Math.min(...boxes.map(p => p.y))).toBeGreaterThanOrEqual(8 + 32 + 8);
    expect(layout.captions).toEqual([]);
  });

  it('draws the lines between cards in one column from bottom to top, the rest sideways', () => {
    const layout = dashboardLayout(dashboardGraph(stats));
    expect(layout.edges).toHaveLength(7);
    const vertical = layout.edges.filter(e => layout.vertical.has(e)).map(e => `${e.from}>${e.to}`).sort();
    expect(vertical).toEqual(['dash:principals>dash:contexts', 'dash:resources>dash:systems', 'dash:roles>dash:resources']);
    for (const e of layout.edges) expect(layout.lane.get(e)).toBe(0);
  });

  it('hover lights the route to the centre: people on one side, the rest on the other', () => {
    const graph = dashboardGraph(stats);
    const layout = dashboardLayout(graph);
    expect(layout.side.get(DASHBOARD_FOCUS)).toBe('focus');
    expect(layout.side.get('dash:identities')).toBe('up');
    expect(layout.side.get('dash:systems')).toBe('down');
    const lit = pathBetween(layout, 'dash:resources');
    expect([...lit.nodes].sort()).toEqual(['dash:principals', 'dash:resources', 'dash:roles']);
    expect(pathBetween(layout, 'dash:identities').nodes.has('dash:roles')).toBe(false);
  });

  it('leaves out a card the grid has no cell for', () => {
    const graph = dashboardGraph(stats);
    const extra = { ...graph, nodes: [...graph.nodes, { key: 'dash:other', kind: 'resource' }], edges: [...graph.edges, { from: 'dash:other', to: DASHBOARD_FOCUS, rel: 'direct' }] };
    const layout = dashboardLayout(extra);
    expect(layout.pos.has('dash:other')).toBe(false);
    expect(layout.edges).toHaveLength(7);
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
