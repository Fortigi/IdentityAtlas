// /identity-columns: what the Identities list offers to filter on and to show
// as a column — the person columns, the persons' own attributes (ext.<key>),
// the identity tag and the reference fields (Accounts, Manager, Direct reports).

import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('./shared.js', () => ({ db: { query: (...a) => query(...a) } }));
vi.mock('../../db/columnCache.js', () => ({ discoverExtendedAttrValues: vi.fn() }));
vi.mock('../../lib/referenceFilters.js', async (orig) => ({ ...(await orig()), discoverReferenceFields: vi.fn() }));
// Labelling is attributeLabels' own (tested there): here it names the one key.
vi.mock('../../lib/attributeLabels.js', () => ({
  withAttributeLabels: vi.fn(async (cols) => cols.map(c => (c.column === 'ext.extensionAttribute4' ? { ...c, label: 'HR flag' } : c))),
}));

const { discoverExtendedAttrValues } = await import('../../db/columnCache.js');
const { discoverReferenceFields } = await import('../../lib/referenceFilters.js');
const { withAttributeLabels } = await import('../../lib/attributeLabels.js');
const { fetchIdentityColumns } = await import('./listQuery.js');

const MANAGER = { column: 'rel.manager', label: 'Manager', values: ['None (0)', 'Any (1 or more)'], fields: [{ key: 'rel.manager.email', label: 'Email' }] };

beforeEach(() => {
  query.mockReset();
  // Distinct values of a column, then the tag names.
  query.mockImplementation(async (sql) => (sql.includes('"GraphTags"')
    ? { rows: [{ name: 'VIP' }] }
    : { rows: [{ v: 'IT' }] }));
  vi.mocked(discoverExtendedAttrValues).mockReset().mockResolvedValue({ values: { 'ext.extensionAttribute4': ['ManagedByHR'] }, truncated: {} });
  vi.mocked(discoverReferenceFields).mockReset().mockResolvedValue([MANAGER]);
});

describe('fetchIdentityColumns', () => {
  it('offers the columns, the persons\' attributes with their labels, the tag, then the reference fields', async () => {
    const cols = await fetchIdentityColumns(null, false, ['department']);
    expect(cols).toEqual([
      { column: 'department', values: ['IT'] },
      { column: 'ext.extensionAttribute4', values: ['ManagedByHR'], label: 'HR flag' },
      { column: '__identityTag', values: ['VIP'] },
      MANAGER,
    ]);
    expect(discoverExtendedAttrValues).toHaveBeenCalledWith('Identities');
    expect(discoverReferenceFields).toHaveBeenCalledWith('identities');
    expect(withAttributeLabels).toHaveBeenLastCalledWith(expect.any(Array), 'identity');
  });

  it('schema-only lists the columns without reading any values or relations', async () => {
    const cols = await fetchIdentityColumns(null, true, ['department', 'email']);
    expect(cols).toEqual([
      { column: 'department', values: [] },
      { column: 'email', values: [] },
      { column: '__identityTag', values: [] },
    ]);
    expect(discoverExtendedAttrValues).not.toHaveBeenCalled();
    expect(discoverReferenceFields).not.toHaveBeenCalled();
  });

  it('still lists the columns when attribute or relation discovery fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(discoverExtendedAttrValues).mockRejectedValue(new Error('down'));
    vi.mocked(discoverReferenceFields).mockRejectedValue(new Error('down'));
    const cols = await fetchIdentityColumns(null, false, ['department']);
    expect(cols.map(c => c.column)).toEqual(['department', '__identityTag']);
  });
});
