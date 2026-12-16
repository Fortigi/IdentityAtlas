// Extra columns on a context's member list: which table and column set each kind
// of member reads, and who gets none. The SQL per key is lib/listColumns.js's,
// tested there; here it matters that the member query's alias `m` is used and
// that a context owner's request asks nothing.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db/columnCache.js', () => ({
  getResourceColumns: vi.fn(async () => [{ name: 'displayName' }, { name: 'riskLevel' }]),
  getPrincipalColumns: vi.fn(async () => [{ name: 'displayName' }, { name: 'companyName' }]),
}));
const { getResourceColumns, getPrincipalColumns } = await import('../db/columnCache.js');
const { memberListColumns } = await import('./memberListColumns.js');

beforeEach(() => { vi.mocked(getResourceColumns).mockClear(); vi.mocked(getPrincipalColumns).mockClear(); });

describe('memberListColumns', () => {
  it('selects a resource member\'s real column, extended attribute, system and linked items over alias m', async () => {
    const out = await memberListColumns('Resource', ['riskLevel', 'ext.costCenter', '__system', 'rel.owners', 'notAColumn']);
    expect(out.keys).toEqual(['riskLevel', 'ext.costCenter', '__system', 'rel.owners']);
    expect(out.selectSql).toMatch(/^, m\."riskLevel" AS "_lc0", /);
    expect(out.selectSql).toContain(`m."extendedAttributes"`);
    expect(out.selectSql).toContain('_lcs.id = m."systemId"');
    expect(out.selectSql).toContain('AS "_lc3"');
    expect(getPrincipalColumns).not.toHaveBeenCalled();
  });

  it('reads a principal member against the Principals columns', async () => {
    const out = await memberListColumns('Principal', ['companyName', 'riskLevel']);
    expect(out.keys).toEqual(['companyName']);
    expect(out.selectSql).toBe(', m."companyName" AS "_lc0"');
    expect(getResourceColumns).not.toHaveBeenCalled();
  });

  it('reads a person against the Identities list columns, which have no source system', async () => {
    const out = await memberListColumns('Identity', ['companyName', 'riskLevel', '__system', 'employeeId']);
    expect(out.keys).toEqual(['companyName', 'employeeId']);
    expect(out.selectSql).toBe(', m."companyName" AS "_lc0", m."employeeId" AS "_lc1"');
  });

  it('asks nothing for a context owner, a system member or no request', async () => {
    const none = { selectSql: '', keys: [] };
    expect(await memberListColumns('Resource', ['riskLevel'], { contextOwner: true })).toEqual(none);
    expect(await memberListColumns('System', ['description'])).toEqual(none);
    expect(await memberListColumns('Resource', [])).toEqual(none);
    expect(await memberListColumns('Resource', undefined)).toEqual(none);
    expect(getResourceColumns).not.toHaveBeenCalled();
  });
});
