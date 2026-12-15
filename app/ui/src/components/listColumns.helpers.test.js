import { describe, it, expect } from 'vitest';
import {
  buildColumnCatalog, defaultColumnKeys, visibleColumns, extraColumnKeys, toggleColumnKey, pickerView, filterFieldsFromColumns,
} from './listColumns.helpers';

const TABLE = [
  { key: 'displayName', label: 'Name' },
  { key: 'upn', label: 'UPN', filterKey: 'email' },
  { key: 'department', label: 'Department' },
];
const FIELDS = [
  { key: 'displayName', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'department', label: 'Department' },
  { key: 'city', label: 'City' },
  { key: '__userTag', label: 'User Tag' },
  { key: 'rel.owners', label: 'Owners' },
];

describe('buildColumnCatalog', () => {
  it('offers the page columns (not the name column), then each filter field the table does not show', () => {
    const cat = buildColumnCatalog(TABLE, FIELDS, '__userTag');
    expect(cat.map(c => c.key)).toEqual(['upn', 'department', 'city', 'rel.owners']);
    expect(cat.map(c => c.builtIn)).toEqual([true, true, false, false]);
    expect(cat.find(c => c.key === 'city').label).toBe('City');
  });

  it('works before the filter fields have loaded', () => {
    expect(buildColumnCatalog(TABLE, undefined, '__userTag').map(c => c.key)).toEqual(['upn', 'department']);
  });
});

describe('chosen columns', () => {
  const cat = buildColumnCatalog(TABLE, FIELDS, '__userTag');

  it('defaults to the page columns after the name column', () => {
    expect(defaultColumnKeys(TABLE)).toEqual(['upn', 'department']);
  });

  it('renders in catalog order whatever order they were picked in, and drops unknown keys', () => {
    expect(visibleColumns(cat, ['city', 'gone', 'upn']).map(c => c.key)).toEqual(['upn', 'city']);
  });

  it('asks the API only for keys the page does not render itself', () => {
    expect(extraColumnKeys(['upn', 'city', 'rel.owners'], TABLE)).toEqual(['city', 'rel.owners']);
  });

  it('toggles a key on and off', () => {
    expect(toggleColumnKey(['upn'], 'city')).toEqual(['upn', 'city']);
    expect(toggleColumnKey(['upn', 'city'], 'upn')).toEqual(['city']);
  });
});

describe('linked fields — a relation to an account becomes a group', () => {
  const LINKED = [
    { key: 'city', label: 'City' },
    { key: 'rel.owners', label: 'Owners', fields: [
      { key: 'rel.owners.department', label: 'Department' },
      { key: 'rel.owners.email', label: 'Email' },
    ] },
    { key: 'rel.manager', label: 'Manager', fields: [{ key: 'rel.manager.department', label: 'Department' }] },
  ];
  const cat = buildColumnCatalog(TABLE, LINKED, '__userTag');

  it('offers the count and each linked field, labelled with the relation', () => {
    expect(cat.filter(c => c.groupKey === 'rel.owners')).toEqual([
      { group: 'Owners', groupKey: 'rel.owners', builtIn: false, key: 'rel.owners', label: 'Owners (count)', itemLabel: 'Count' },
      { group: 'Owners', groupKey: 'rel.owners', builtIn: false, key: 'rel.owners.department', label: 'Owners › Department', itemLabel: 'Department' },
      { group: 'Owners', groupKey: 'rel.owners', builtIn: false, key: 'rel.owners.email', label: 'Owners › Email', itemLabel: 'Email' },
    ]);
  });

  it('drops only the count of a group the table already counts, keeping its linked fields', () => {
    // The Identities page's Accounts column IS the count of rel.accounts.
    const table = [{ key: 'displayName', label: 'Name' }, { key: 'accountCount', label: 'Accounts', filterKey: 'rel.accounts' }];
    const fields = [
      { key: 'rel.accounts', label: 'Accounts', fields: [{ key: 'rel.accounts.displayName', label: 'Name' }] },
      { key: 'accountCount', label: 'Accounts' },
    ];
    expect(buildColumnCatalog(table, fields, '__identityTag').map(c => c.key))
      .toEqual(['accountCount', 'rel.accounts.displayName']);
  });

  it('lists ungrouped columns first, then one row per group with how many of it are shown', () => {
    const view = pickerView(cat, ['rel.owners.email', 'rel.owners', 'city'], null, '');
    expect(view.rows.map(r => r.key)).toEqual(['upn', 'department', 'city']);
    expect(view.groups).toEqual([
      { key: 'rel.owners', label: 'Owners', chosen: 2 },
      { key: 'rel.manager', label: 'Manager', chosen: 0 },
    ]);
  });

  it('an opened group lists its own fields by their short label', () => {
    expect(pickerView(cat, [], 'rel.manager', '').rows).toEqual([
      { key: 'rel.manager', label: 'Count', builtIn: false },
      { key: 'rel.manager.department', label: 'Department', builtIn: false },
    ]);
  });

  it('a find text searches every column flat, inside groups too, whatever group is open', () => {
    const view = pickerView(cat, [], 'rel.manager', ' DEPARTMENT ');
    expect(view.rows.map(r => r.label)).toEqual(['Department', 'Owners › Department', 'Manager › Department']);
    expect(view.groups).toEqual([]);
  });
});

describe('linked fields one step further — a sub-group inside the relation', () => {
  const FIELDS = [
    { key: 'city', label: 'City' },
    { key: 'rel.applications', label: 'Applications', fields: [
      { key: 'rel.applications.displayName', label: 'Name' },
      { key: 'rel.applications.accountable.displayName', label: 'Name', via: 'Accountable', viaKey: 'accountable' },
      { key: 'rel.applications.accountable.email', label: 'Email', via: 'Accountable', viaKey: 'accountable' },
      { key: 'rel.applications.responsible.displayName', label: 'Name', via: 'Responsible', viaKey: 'responsible' },
    ] },
    { key: 'rel.owners', label: 'Owners', fields: [{ key: 'rel.owners.email', label: 'Email' }] },
  ];
  const cat = buildColumnCatalog(TABLE, FIELDS, '__userTag');

  it('labels a hop field with the relation and the hop, inside a sub-group of the relation', () => {
    expect(cat.find(c => c.key === 'rel.applications.accountable.email')).toEqual({
      group: 'Applications › Accountable', groupKey: 'rel.applications.accountable', builtIn: false,
      parentGroup: 'Applications', parentGroupKey: 'rel.applications', subGroup: 'Accountable',
      key: 'rel.applications.accountable.email', label: 'Applications › Accountable › Email', itemLabel: 'Email',
    });
    expect(cat.find(c => c.key === 'rel.applications.displayName').parentGroupKey).toBeUndefined();
  });

  it('shows the relation once at the top, counting the shown columns of its sub-groups too', () => {
    const view = pickerView(cat, ['rel.applications.accountable.email', 'rel.applications.responsible.displayName', 'rel.owners.email'], null, '');
    expect(view.groups).toEqual([
      { key: 'rel.applications', label: 'Applications', chosen: 2 },
      { key: 'rel.owners', label: 'Owners', chosen: 1 },
    ]);
    expect(view.trail).toEqual([]);
  });

  it('an opened relation lists its own fields, then its sub-groups to open', () => {
    const view = pickerView(cat, ['rel.applications.accountable.email'], 'rel.applications', '');
    expect(view.rows.map(r => [r.key, r.label])).toEqual([
      ['rel.applications', 'Count'], ['rel.applications.displayName', 'Name'],
    ]);
    expect(view.groups).toEqual([
      { key: 'rel.applications.accountable', label: 'Accountable', chosen: 1 },
      { key: 'rel.applications.responsible', label: 'Responsible', chosen: 0 },
    ]);
    expect(view.trail).toEqual([{ key: 'rel.applications', label: 'Applications' }]);
  });

  it('an opened sub-group lists its fields and the way back up', () => {
    const view = pickerView(cat, [], 'rel.applications.accountable', '');
    expect(view.rows.map(r => r.label)).toEqual(['Name', 'Email']);
    expect(view.groups).toEqual([]);
    expect(view.trail).toEqual([
      { key: 'rel.applications', label: 'Applications' },
      { key: 'rel.applications.accountable', label: 'Accountable' },
    ]);
  });

  it('a relation that only has sub-groups still opens, and an unknown group has no trail', () => {
    const only = buildColumnCatalog([TABLE[0]], [{ key: 'rel.x', label: 'X', fields: [
      { key: 'rel.x.h.f', label: 'F', via: 'H', viaKey: 'h' },
    ] }], '__t').filter(c => c.key !== 'rel.x');
    expect(pickerView(only, [], null, '').groups).toEqual([{ key: 'rel.x', label: 'X', chosen: 0 }]);
    expect(pickerView(only, [], 'rel.x', '').trail).toEqual([{ key: 'rel.x', label: 'X' }]);
    expect(pickerView(only, [], 'rel.nope', '').trail).toEqual([]);
  });

  it('a find text reaches the hop fields by their full label', () => {
    const view = pickerView(cat, [], null, 'accountable › email');
    expect(view.rows.map(r => r.key)).toEqual(['rel.applications.accountable.email']);
  });
});

describe('filterFieldsFromColumns — a columns endpoint turned into labelled fields', () => {
  const many = Array.from({ length: 501 }, (_, i) => String(i));

  it('labels each field the way the list pages always did', () => {
    const out = filterFieldsFromColumns([
      { column: 'rel.catalogs', label: 'Role portfolios', values: ['has'], fields: [{ key: 'rel.catalogs.displayName', label: 'Name' }] },
      { column: 'rel.members', label: 'Members', values: ['has'] },
      { column: '__system', values: ['EntraID'] },
      { column: 'ext.costCenter', values: ['CC-1'] },
      { column: 'externalId', values: ['x'] },
    ], { __system: 'System' });
    expect(out).toEqual([
      { key: 'rel.catalogs', label: 'Role portfolios', fields: [{ key: 'rel.catalogs.displayName', label: 'Name' }] },
      { key: 'rel.members', label: 'Members' },
      { key: '__system', label: 'System' },
      { key: 'ext.costCenter', label: 'Cost Center (ext)' },
      { key: 'externalId', label: 'External Id' },
    ]);
  });

  it('leaves out a column with no values or with more than 500', () => {
    const out = filterFieldsFromColumns([
      { column: 'empty', values: [] },
      { column: 'none' },
      { column: 'wide', values: many },
      { column: 'edge', values: many.slice(0, 500) },
    ]);
    expect(out.map(f => f.key)).toEqual(['edge']);
  });

  it('takes a missing list or label map', () => {
    expect(filterFieldsFromColumns(null)).toEqual([]);
    expect(filterFieldsFromColumns([{ column: 'city', values: ['Utrecht'] }])).toEqual([{ key: 'city', label: 'City' }]);
  });
});
