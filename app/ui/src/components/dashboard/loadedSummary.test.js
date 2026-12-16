import { describe, it, expect } from 'vitest';
import { weekChange, governedText, tileModels, kindBars, systemRows, TILES } from './loadedSummary';

describe('weekChange', () => {
  it('reads up, down and no change', () => {
    expect(weekChange(1475, 1466)).toEqual({ text: '+9 this week', tone: 'up' });
    expect(weekChange(41800, 42012)).toEqual({ text: '−212 this week', tone: 'down' });
    expect(weekChange(6, 6)).toEqual({ text: 'no change this week', tone: 'flat' });
  });

  it('shortens big differences', () => {
    expect(weekChange(52000, 1000).text).toBe('+51k this week');
  });

  it('is null without a snapshot from a week ago', () => {
    expect(weekChange(5, undefined)).toBeNull();
    expect(weekChange(5, null)).toBeNull();
    expect(weekChange(null, 5)).toBeNull();
  });
});

describe('governedText', () => {
  it('gives the governed share of all assignments, never above 100%', () => {
    expect(governedText({ assignments: 1000, governedAssignments: 310 })).toBe('31% of access is governed');
    // assignments is an estimate, governed an exact count: they can cross.
    expect(governedText({ assignments: 100, governedAssignments: 120 })).toBe('100% of access is governed');
  });

  it('is null with nothing governed or nothing assigned', () => {
    expect(governedText({ assignments: 1000, governedAssignments: 0 })).toBeNull();
    expect(governedText({ assignments: 0, governedAssignments: 5 })).toBeNull();
    expect(governedText(null)).toBeNull();
  });
});

describe('tileModels', () => {
  it('builds every tile with its value, weekly change and target page', () => {
    const tiles = tileModels({ systems: 6, identities: 1475, principals: 3912, resources: 2640, assignments: 41800, businessRoles: 36, contexts: 120 },
      { systems: 6, identities: 1466 });
    expect(tiles.map(t => t.label)).toEqual(TILES.map(t => t.label));
    const people = tiles.find(t => t.key === 'identities');
    expect(people).toMatchObject({ value: 1475, display: '1.5k', sub: '+9 this week', tone: 'up', page: 'identities' });
    expect(tiles.find(t => t.key === 'systems').sub).toBe('no change this week');
    expect(tiles.find(t => t.key === 'principals').sub).toBeNull();
    expect(tiles.find(t => t.key === 'assignments').page).toBeNull();
  });

  it('shows the governed share under business roles, falling back to the weekly change', () => {
    const withGoverned = tileModels({ businessRoles: 36, assignments: 1000, governedAssignments: 500 }, { businessRoles: 30 });
    expect(withGoverned.find(t => t.key === 'businessRoles').sub).toBe('50% of access is governed');
    const without = tileModels({ businessRoles: 36 }, { businessRoles: 30 });
    expect(without.find(t => t.key === 'businessRoles').sub).toBe('+6 this week');
  });

  it('shows zeros before the stats arrive', () => {
    expect(tileModels(null, null).every(t => t.value === 0 && t.sub === null)).toBe(true);
  });
});

describe('kindBars', () => {
  it('keeps the biggest kinds, folds the rest into Other, and scales the bars to the biggest', () => {
    const kinds = [
      { kind: 'Group', count: 1000 }, { kind: 'AppRole', count: 500 }, { kind: 'SharePointSite', count: 10 },
      { kind: 'X', count: 5 }, { kind: 'Empty', count: 0 },
    ];
    expect(kindBars(kinds, 2)).toEqual([
      { label: 'Group', count: 1000, pct: 100 },
      { label: 'App Role', count: 500, pct: 50 },
      { label: 'Other', count: 15, pct: 2 },
    ]);
  });

  it('draws even a tiny kind as a visible sliver', () => {
    expect(kindBars([{ kind: 'A', count: 10000 }, { kind: 'B', count: 1 }])[1].pct).toBe(2);
  });

  it('adds no Other row when everything fits, and nothing for no data', () => {
    expect(kindBars([{ kind: 'User', count: 3 }]).map(b => b.label)).toEqual(['User']);
    expect(kindBars([])).toEqual([]);
    expect(kindBars(undefined)).toEqual([]);
  });
});

describe('systemRows', () => {
  it('reads the /api/systems counts, biggest first, with totals', () => {
    const { rows, total } = systemRows([
      { id: 1, displayName: 'Odoo', systemType: 'Odoo', principalCount: '0', resourceCount: 0, assignmentCount: 0, lastSyncDateTime: null },
      { id: 2, displayName: 'Entra ID', systemType: 'EntraID', principalCount: '1902', resourceCount: '1184', assignmentCount: '21400', lastSyncDateTime: 'x' },
      { id: 3, displayName: 'AD', systemType: 'AD', principalCount: 1311, resourceCount: 448, assignmentCount: 9870 },
    ]);
    expect(rows.map(r => r.name)).toEqual(['Entra ID', 'AD', 'Odoo']);
    expect(rows[0]).toEqual({ id: 2, name: 'Entra ID', type: 'EntraID', accounts: 1902, resources: 1184, assignments: 21400, lastSyncAt: 'x' });
    expect(rows[1].lastSyncAt).toBeNull();
    expect(total).toEqual({ accounts: 3213, resources: 1632, assignments: 31270 });
  });

  it('orders equal systems by accounts, then by name', () => {
    const { rows } = systemRows([
      { id: 1, displayName: 'B', principalCount: 1 }, { id: 2, displayName: 'A', principalCount: 1 }, { id: 3, displayName: 'C', principalCount: 5 },
    ]);
    expect(rows.map(r => r.name)).toEqual(['C', 'A', 'B']);
  });

  it('is empty before the answer arrives', () => {
    expect(systemRows(undefined)).toEqual({ rows: [], total: { accounts: 0, resources: 0, assignments: 0 } });
  });
});
