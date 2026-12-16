import { describe, it, expect } from 'vitest';
import {
  contextsSortValue, rowSortValue, sortResourceRows, toggleRowSort, rowSortDir,
  buildResourceAttributeMap, attributesFor, attributeCellText,
  rowSortOptions, rowKeyLabel, isBuiltInRowKey, extraColumnDefs, needsColumnCatalog, toggleResourceColumn,
  MAX_RESOURCE_COLUMNS, MAX_RESOURCE_SORT,
} from './resourceRowSort';

const tag = (displayName) => ({ displayName, contextType: 'Tag' });
const ctx = (displayName) => ({ displayName, contextType: 'Department' });

const row = (over) => ({
  id: over.displayName, displayName: '', groupType: '', description: '', systemName: '',
  contexts: [], memberCount: 1, attributes: null, ...over,
});

describe('contextsSortValue', () => {
  it('puts the tags first, then the other contexts, each alphabetical', () => {
    expect(contextsSortValue([ctx('Finance'), tag('Zeta'), ctx('Audit'), tag('Alpha')]))
      .toBe('Alpha, Zeta, Audit, Finance');
  });
  it('is empty without contexts and skips nameless ones', () => {
    expect(contextsSortValue(undefined)).toBe('');
    expect(contextsSortValue([{ contextType: 'Tag' }])).toBe('');
  });
});

describe('rowSortValue', () => {
  const g = row({
    displayName: 'Mail', groupType: 'Group', description: 'All mail', systemName: 'Entra',
    contexts: [tag('Hot')], memberCount: 12, attributes: { 'ext.owner': 'alice', enabled: false },
  });
  it('reads each built-in key off the row the grid builds', () => {
    expect(rowSortValue(g, 'displayName')).toBe('Mail');
    expect(rowSortValue(g, 'resourceType')).toBe('Group');
    expect(rowSortValue(g, 'description')).toBe('All mail');
    expect(rowSortValue(g, 'systemName')).toBe('Entra');
    expect(rowSortValue(g, 'contexts')).toBe('Hot');
    expect(rowSortValue(g, 'memberCount')).toBe('12');
  });
  it('reads any other key from the attributes sidecar, as a string', () => {
    expect(rowSortValue(g, 'ext.owner')).toBe('alice');
    expect(rowSortValue(g, 'enabled')).toBe('false');
  });
  it('is empty for a missing attribute, a row without attributes, or no row', () => {
    expect(rowSortValue(g, 'missing')).toBe('');
    expect(rowSortValue(g, 'toString')).toBe('');
    expect(rowSortValue(row({ displayName: 'x' }), 'ext.owner')).toBe('');
    expect(rowSortValue(null, 'displayName')).toBe('');
  });
});

describe('sortResourceRows', () => {
  const a = row({ displayName: 'A', contexts: [tag('Beta')], memberCount: 3 });
  const b = row({ displayName: 'B', contexts: [], memberCount: 12 });
  const c = row({ displayName: 'C', contexts: [tag('Alpha')], memberCount: 3 });
  const rows = [a, b, c];

  it('keeps the input order without a sort', () => {
    expect(sortResourceRows(rows, [])).toBe(rows);
    expect(sortResourceRows(rows, undefined)).toBe(rows);
    expect(sortResourceRows(null, [{ attribute: 'displayName' }])).toEqual([]);
  });
  it('sorts on tags, rows without any last in either direction', () => {
    expect(sortResourceRows(rows, [{ attribute: 'contexts', dir: 'asc' }]).map(r => r.displayName)).toEqual(['C', 'A', 'B']);
    expect(sortResourceRows(rows, [{ attribute: 'contexts', dir: 'desc' }]).map(r => r.displayName)).toEqual(['A', 'C', 'B']);
  });
  it('compares counts as numbers and breaks ties on the name', () => {
    expect(sortResourceRows([c, b, a], [{ attribute: 'memberCount', dir: 'desc' }]).map(r => r.displayName)).toEqual(['B', 'A', 'C']);
  });
  it('uses the next level when the first ties', () => {
    const sorted = sortResourceRows(rows, [{ attribute: 'memberCount', dir: 'asc' }, { attribute: 'contexts', dir: 'asc' }]);
    expect(sorted.map(r => r.displayName)).toEqual(['C', 'A', 'B']);
  });
  it('never reorders the array it was given', () => {
    sortResourceRows(rows, [{ attribute: 'displayName', dir: 'desc' }]);
    expect(rows).toEqual([a, b, c]);
  });
});

describe('toggleRowSort / rowSortDir', () => {
  it('starts a new key ascending, the member count descending', () => {
    expect(toggleRowSort([], 'contexts')).toEqual([{ attribute: 'contexts', dir: 'asc' }]);
    expect(toggleRowSort(undefined, 'memberCount')).toEqual([{ attribute: 'memberCount', dir: 'desc' }]);
  });
  it('flips the direction of the key already sorted on', () => {
    expect(toggleRowSort([{ attribute: 'contexts', dir: 'asc' }], 'contexts')).toEqual([{ attribute: 'contexts', dir: 'desc' }]);
    expect(toggleRowSort([{ attribute: 'contexts', dir: 'desc' }], 'contexts')).toEqual([{ attribute: 'contexts', dir: 'asc' }]);
  });
  it('replaces a multi-level saved sort with a one-level sort on the clicked key', () => {
    const saved = [{ attribute: 'contexts', dir: 'asc' }, { attribute: 'displayName', dir: 'asc' }];
    expect(toggleRowSort(saved, 'contexts')).toEqual([{ attribute: 'contexts', dir: 'asc' }]);
  });
  it('reports a direction only for the first sort level', () => {
    const sort = [{ attribute: 'contexts', dir: 'desc' }, { attribute: 'displayName', dir: 'asc' }];
    expect(rowSortDir(sort, 'contexts')).toBe('desc');
    expect(rowSortDir(sort, 'displayName')).toBeNull();
    expect(rowSortDir(undefined, 'contexts')).toBeNull();
  });
});

describe('the attributes sidecar', () => {
  it('maps resource ids case-insensitively and skips malformed entries', () => {
    const map = buildResourceAttributeMap([
      { resourceId: 'abc-1', values: { owner: 'x' } },
      { resourceId: 'abc-2' },
      { values: { owner: 'y' } },
      null,
    ]);
    expect(map.size).toBe(1);
    expect(attributesFor(map, 'ABC-1')).toEqual({ owner: 'x' });
    expect(attributesFor(map, 'abc-2')).toBeNull();
    expect(attributesFor(undefined, 'abc-1')).toBeNull();
    expect(buildResourceAttributeMap(undefined).size).toBe(0);
  });
  it('shows booleans as Yes/No and missing values as empty', () => {
    const g = { attributes: { on: true, off: false, n: 0, s: 'x' } };
    expect([attributeCellText(g, 'on'), attributeCellText(g, 'off'), attributeCellText(g, 'n'), attributeCellText(g, 's')])
      .toEqual(['Yes', 'No', '0', 'x']);
    expect(attributeCellText(g, 'missing')).toBe('');
    expect(attributeCellText({}, 'on')).toBe('');
  });
});

describe('wizard options and labels', () => {
  it('offers the built-in keys first, then the chosen columns, for the row sort', () => {
    const opts = rowSortOptions(['rel.owners.department', 'contexts']);
    expect(opts).toEqual(['displayName', 'contexts', 'systemName', 'memberCount', 'resourceType', 'description', 'rel.owners.department']);
    expect(rowSortOptions(undefined)).toHaveLength(6);
    expect(isBuiltInRowKey('contexts')).toBe(true);
    expect(isBuiltInRowKey('enabled')).toBe(false);
  });
  it('labels a built-in key by name, then from the catalog, then the attribute without ext.', () => {
    const labels = new Map([['rel.owners.department', 'Owners › Department'], ['contexts', 'not used']]);
    expect(rowKeyLabel('contexts', labels)).toBe('Tags & contexts');
    expect(rowKeyLabel('rel.owners.department', labels)).toBe('Owners › Department');
    expect(rowKeyLabel('ext.costCenter')).not.toMatch(/^ext\./);
    expect(rowKeyLabel('ext.costCenter', new Map())).not.toMatch(/^ext\./);
  });
  it('turns the chosen keys into { key, label } columns', () => {
    expect(extraColumnDefs(['rel.owners.department'], new Map([['rel.owners.department', 'Owners › Department']])))
      .toEqual([{ key: 'rel.owners.department', label: 'Owners › Department' }]);
    expect(extraColumnDefs(undefined)).toEqual([]);
  });
  it('needs the catalog only for extra columns or a sort on a non-built-in key', () => {
    expect(needsColumnCatalog({})).toBe(false);
    expect(needsColumnCatalog(null)).toBe(false);
    expect(needsColumnCatalog({ resourceSort: [{ attribute: 'contexts' }] })).toBe(false);
    expect(needsColumnCatalog({ resourceSort: [{ attribute: 'ext.owner' }] })).toBe(true);
    expect(needsColumnCatalog({ resourceColumns: ['enabled'] })).toBe(true);
  });
  it('adds a checked column at the end, removes an unchecked one, and stops at the cap', () => {
    expect(toggleResourceColumn(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleResourceColumn(['a', 'b'], 'a')).toEqual(['b']);
    const full = Array.from({ length: MAX_RESOURCE_COLUMNS }, (_, i) => `c${i}`);
    expect(toggleResourceColumn(full, 'one-more')).toBe(full);
  });
  it('caps match the API', () => {
    expect([MAX_RESOURCE_COLUMNS, MAX_RESOURCE_SORT]).toEqual([30, 3]);
  });
});
