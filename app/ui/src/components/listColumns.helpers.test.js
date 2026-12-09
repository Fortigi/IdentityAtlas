import { describe, it, expect } from 'vitest';
import {
  buildColumnCatalog, defaultColumnKeys, visibleColumns, extraColumnKeys, toggleColumnKey,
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
