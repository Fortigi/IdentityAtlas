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
const { memberListColumns, memberSorts, memberOrderBy, memberTags, MEMBER_DEFAULT_ORDER } = await import('./memberListColumns.js');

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

describe('member sorting', () => {
  it('a sort key that is no own column is selected as an added column', async () => {
    const out = await memberListColumns('Principal', ['companyName'], { sort: 'ext.costCenter' });
    expect(out.keys).toEqual(['companyName', 'ext.costCenter']);
    const own = await memberListColumns('Principal', [], { sort: 'jobTitle' });
    expect(own.keys).toEqual([]);
  });

  it('the own sort keys are the columns the members table shows per kind of member', () => {
    expect(Object.keys(memberSorts('Resource'))).toEqual(['displayName', 'resourceType', 'description', 'enabled']);
    expect(Object.keys(memberSorts('Principal'))).toEqual(['displayName', 'email', 'jobTitle', 'principalType', 'accountEnabled']);
    expect(Object.keys(memberSorts('Identity'))).toEqual(['displayName', 'email', 'jobTitle', 'department']);
    expect(Object.keys(memberSorts('System'))).toEqual(['displayName', 'description']);
    expect(Object.keys(memberSorts('Unknown'))).toEqual(['displayName']);
  });

  it('orders by an own column, an added column or the name', () => {
    expect(memberOrderBy('Resource', 'enabled', 'desc', [])).toBe('"enabled" DESC NULLS LAST, "id" ASC');
    expect(memberOrderBy('Resource', 'displayName', 'desc', [])).toBe('"displayName" DESC, "id" ASC');
    expect(memberOrderBy('Resource', 'ext.costCenter', 'asc', ['ext.costCenter'])).toBe('"_lc0" ASC NULLS LAST, "id" ASC');
    // email is no resource column: not selected, so the name order.
    expect(memberOrderBy('Resource', 'email', 'asc', [])).toBe(MEMBER_DEFAULT_ORDER);
    expect(MEMBER_DEFAULT_ORDER).toBe('"displayName" ASC, "id" ASC');
  });
});

describe('member tags', () => {
  it('accounts, resources and persons carry tags, systems none, a context owner sees none', () => {
    expect(['Principal', 'Resource', 'Identity', 'System'].map(t => memberTags(t))).toEqual([true, true, true, false]);
    expect(memberTags('Principal', { contextOwner: true })).toBe(false);
  });

  it('tags are an own sort key only where the page shows them', () => {
    expect(memberSorts('Principal', { tags: true }).tags).toBe('"_tagSort" {dir} NULLS LAST, "id" ASC');
    expect(memberSorts('Principal')).not.toHaveProperty('tags');
    expect(memberOrderBy('Principal', 'tags', 'asc', [], { tags: true })).toBe('"_tagSort" ASC NULLS LAST, "id" ASC');
    expect(memberOrderBy('Principal', 'tags', 'asc', [])).toBe(MEMBER_DEFAULT_ORDER);
  });

  it('a tag sort is never asked as an added column', async () => {
    const out = await memberListColumns('Principal', ['companyName'], { sort: 'tags' });
    expect(out.keys).toEqual(['companyName']);
  });
});
