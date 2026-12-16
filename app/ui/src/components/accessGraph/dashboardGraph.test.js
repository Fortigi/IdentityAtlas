import { describe, it, expect } from 'vitest';
import { dashboardGraph, dashboardPageFor, DASHBOARD_FOCUS } from './dashboardGraph';
import { layoutGraph } from './accessGraphLayout';
import { REL_STYLES, nodeLook, sideCaptions } from './accessGraphPresentation';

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

  it('lays out people on the left and what accounts get on the right, resources behind business roles', () => {
    const layout = layoutGraph(dashboardGraph(stats));
    expect(layout.side.get('dash:identities')).toBe('up');
    expect(layout.side.get('dash:roles')).toBe('down');
    expect(layout.side.get('dash:contexts')).toBe('down');
    const x = (k) => layout.pos.get(k).x;
    expect(x('dash:identities')).toBeLessThan(x(DASHBOARD_FOCUS));
    expect(x('dash:roles')).toBeGreaterThan(x(DASHBOARD_FOCUS));
    expect(x('dash:resources')).toBeGreaterThan(x('dash:roles'));
    // Systems sit right of the resources they hold.
    expect(x('dash:systems')).toBeGreaterThan(x('dash:resources'));
    expect(layout.side.get('dash:systems')).toBe('down');
    expect(layout.edges).toHaveLength(7);
    expect(sideCaptions(DASHBOARD_FOCUS, layout.edges)).toEqual({ up: 'WHO ENDS UP WITH IT', down: 'WHAT IT GIVES · WHERE IT BELONGS' });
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
