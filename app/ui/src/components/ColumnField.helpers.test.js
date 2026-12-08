import { describe, it, expect } from 'vitest';
import { chosenChips, catalogFromLookup, specColumnCatalog } from './ColumnField.helpers';

describe('chosenChips', () => {
  it('labels each chosen key from the catalog, then from known labels, else shows the key — in the order chosen', () => {
    const catalog = [{ key: 'a', label: 'Alpha' }, { key: 'b', label: 'Beta' }];
    expect(chosenChips(catalog, ['b', 'gone', 'a', 'named'], { named: 'Named' })).toEqual([
      { key: 'b', label: 'Beta' }, { key: 'gone', label: 'gone' }, { key: 'a', label: 'Alpha' }, { key: 'named', label: 'Named' },
    ]);
    expect(chosenChips(undefined, undefined)).toEqual([]);
  });
});

describe('catalogFromLookup', () => {
  it('keeps an option without a group at the top, and puts a grouped one under its group by its short label', () => {
    expect(catalogFromLookup([
      { value: 'entitlement.system', label: 'System', hint: 'Entitlement field' },
      { value: 'entitlement.owner.department', label: 'Entitlement owner › Department', group: 'Entitlement owner', itemLabel: 'Department' },
      { value: 'context.ext.x', label: 'Context · x', group: 'Context' },
    ])).toEqual([
      { key: 'entitlement.system', label: 'System', builtIn: false },
      { key: 'entitlement.owner.department', label: 'Entitlement owner › Department', builtIn: false, group: 'Entitlement owner', groupKey: 'Entitlement owner', itemLabel: 'Department' },
      { key: 'context.ext.x', label: 'Context · x', builtIn: false, group: 'Context', groupKey: 'Context', itemLabel: 'Context · x' },
    ]);
    expect(catalogFromLookup(null)).toEqual([]);
  });
});

describe('specColumnCatalog', () => {
  const entity = {
    columns: [
      { key: 'displayName', label: 'Name' },
      { key: 'manager.displayName', label: 'Manager name' },
      { key: 'ext.sfDept', label: 'sfDept', discovered: true },
      { key: 'compare.similarity', label: 'Similarity %' },
    ],
    linkedColumns: [
      { relation: 'manager', label: 'Manager', cardinality: 'one', columns: [{ key: 'manager.displayName', label: 'Name' }, { key: 'manager.department', label: 'Department' }] },
    ],
  };

  it('lists own fields, then attributes as a group, then each relation\'s fields — a related field only once', () => {
    expect(specColumnCatalog(entity, false)).toEqual([
      { key: 'displayName', label: 'Name', builtIn: false },
      { key: 'ext.sfDept', label: 'sfDept', builtIn: false, group: 'Attributes from your data', groupKey: 'discovered', itemLabel: 'sfDept' },
      { key: 'manager.displayName', label: 'Manager › Name', builtIn: false, group: 'Manager', groupKey: 'rel:manager', itemLabel: 'Name' },
      { key: 'manager.department', label: 'Manager › Department', builtIn: false, group: 'Manager', groupKey: 'rel:manager', itemLabel: 'Department' },
    ]);
  });

  it('offers comparison columns only when the report compares, and copes with a bare entity', () => {
    expect(specColumnCatalog(entity, true).map(c => c.key)).toContain('compare.similarity');
    expect(specColumnCatalog({}, false)).toEqual([]);
    expect(specColumnCatalog(undefined, false)).toEqual([]);
  });
});
