import { describe, it, expect, vi, beforeEach } from 'vitest';

const discoverScopedColumnValues = vi.fn();
const discoverReferenceFields = vi.fn();
const withAttributeLabels = vi.fn();
const RESOURCE_COLUMNS = [{ name: 'description', rawName: 'description', type: 'text' }];
vi.mock('../db/columnCache.js', () => ({
  getResourceColumns: async () => RESOURCE_COLUMNS,
  discoverScopedColumnValues: (...a) => discoverScopedColumnValues(...a),
}));
vi.mock('./referenceFilters.js', () => ({ discoverReferenceFields: (...a) => discoverReferenceFields(...a) }));
vi.mock('./systemFilter.js', () => ({
  addSystemColumn: async (grouped) => { grouped.__system = ['EntraID', 'Omada']; return grouped; },
}));
vi.mock('./attributeLabels.js', () => ({ withAttributeLabels: (...a) => withAttributeLabels(...a) }));

const { businessRoleColumns, BUSINESS_ROLE_ROWS } = await import('./businessRoleColumns.js');

const CATALOGS = { column: 'rel.catalogs', label: 'Role portfolios', values: ['has'], fields: [{ key: 'rel.catalogs.displayName', label: 'Name' }] };

beforeEach(() => {
  discoverScopedColumnValues.mockReset().mockResolvedValue({
    values: {
      description: ['Payroll'],
      'ext.costCenter': ['CC-1'],
      resourceType: ['BusinessRole'],
      governanceResource: ['true'],
    },
    truncated: {},
  });
  discoverReferenceFields.mockReset().mockResolvedValue([CATALOGS]);
  withAttributeLabels.mockReset().mockImplementation(async (cols) => cols);
});

describe('businessRoleColumns — what the Business roles page can add as a column', () => {
  it('reads values from live business roles only', async () => {
    await businessRoleColumns();
    expect(BUSINESS_ROLE_ROWS).toBe(`"resourceType" = 'BusinessRole' AND "deletedAt" IS NULL`);
    expect(discoverScopedColumnValues).toHaveBeenCalledWith('Resources', RESOURCE_COLUMNS, BUSINESS_ROLE_ROWS);
  });

  it('offers the fields business roles carry, the system and the relations, but not what is the same on every role', async () => {
    const out = await businessRoleColumns();
    expect(out).toEqual([
      { column: 'description', values: ['Payroll'] },
      { column: 'ext.costCenter', values: ['CC-1'] },
      { column: '__system', values: ['EntraID', 'Omada'] },
      CATALOGS,
    ]);
  });

  it('asks for the relations a business role has, not those of every resource', async () => {
    await businessRoleColumns();
    expect(discoverReferenceFields).toHaveBeenCalledWith('resources', { resourceType: 'BusinessRole' });
  });

  it('labels the fields as resource attributes', async () => {
    withAttributeLabels.mockImplementation(async (cols) => cols.map(c => ({ ...c, label: c.label || `L:${c.column}` })));
    const out = await businessRoleColumns();
    expect(withAttributeLabels).toHaveBeenCalledWith(expect.any(Array), 'resource');
    expect(out[0].label).toBe('L:description');
  });
});
