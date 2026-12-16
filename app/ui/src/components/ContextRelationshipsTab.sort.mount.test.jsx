// @vitest-environment jsdom
//
// Sorting a context's members table: a column the members API sorts on (a
// stored field, the name, an added field or linked item) has a sort button in
// its header; a column worked out per member (owner, user count) has none.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { visibleMemberColumns } from './ContextRelationshipsTab.helpers';
import { screen, userEvent, within } from '@ui/test-utils/renderWithProviders';
import { renderMembersPanel } from '@ui/test-utils/membersPanelFixture';

const group = (id, displayName, extra = {}) => ({
  id, displayName, resourceType: 'Group', description: `${displayName} text`, enabled: true,
  holderCount: 4, businessRoles: [], ownerDisplayName: 'Olga', ...extra,
});
const person = { id: 'p1', displayName: 'Ada', email: 'ada@x.test', jobTitle: 'Analyst', principalType: 'User', accountEnabled: true };
const header = (name) => screen.getByRole('columnheader', { name: new RegExp(`^${name}`) });

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('member column sort keys', () => {
  it('a stored field sorts on its column, a worked-out one not at all', () => {
    const cols = visibleMemberColumns('Resource', [group('g1', 'Eng')]);
    expect(Object.fromEntries(cols.map(c => [c.label, c.sortKey]))).toEqual({
      Type: 'resourceType', Description: 'description', Owner: undefined, Users: undefined, Status: 'enabled',
    });
    const people = visibleMemberColumns('Principal', [person]);
    expect(people.map(c => c.sortKey)).toEqual(['email', 'jobTitle', 'principalType', 'accountEnabled']);
  });

  it('an added field or linked item sorts on its own key', () => {
    const catalog = [{ key: 'rel.owners.department', label: 'Owners › Department', extra: true }];
    const cols = visibleMemberColumns('Resource', [group('g1', 'Eng')], ['type', 'rel.owners.department'], catalog);
    expect(cols.map(c => [c.label, c.sortKey])).toEqual([['Type', 'resourceType'], ['Owners › Department', 'rel.owners.department']]);
  });
});

describe('the members table headers', () => {
  it('sort the list on a sortable column and show which way it runs', async () => {
    const onMemberSortChange = vi.fn();
    renderMembersPanel([group('g1', 'Eng')], { memberSort: { key: 'resourceType', dir: 'desc' }, onMemberSortChange });
    expect(header('Type')).toHaveAttribute('aria-sort', 'descending');
    expect(header('Name')).toHaveAttribute('aria-sort', 'none');

    await userEvent.setup().click(within(header('Name')).getByRole('button', { name: 'Name' }));
    expect(onMemberSortChange).toHaveBeenCalledWith('displayName');
    await userEvent.setup().click(within(header('Description')).getByRole('button'));
    expect(onMemberSortChange).toHaveBeenLastCalledWith('description');
  });

  it('leave a worked-out column without a sort button', () => {
    renderMembersPanel([group('g1', 'Eng')], { onMemberSortChange: vi.fn() });
    expect(within(header('Owner')).queryByRole('button')).toBeNull();
    expect(header('Owner')).not.toHaveAttribute('aria-sort');
    expect(within(header('Users')).queryByRole('button')).toBeNull();
  });

  it('are plain labels when the page cannot sort', () => {
    renderMembersPanel([group('g1', 'Eng')]);
    expect(within(header('Name')).queryByRole('button')).toBeNull();
    expect(header('Type')).not.toHaveAttribute('aria-sort');
  });
});

describe('the members table Tags column', () => {
  const tagged = [
    { ...person, tags: [{ id: 't1', name: 'VIP', color: '#ef4444' }] },
    { ...person, id: 'p2', displayName: 'Bo', tags: [] },
  ];

  it('shows the members\' tags as pills, last, and sorts on them', async () => {
    const onMemberSortChange = vi.fn();
    renderMembersPanel(tagged, { targetType: 'Principal', memberSort: { key: 'tags', dir: 'asc' }, onMemberSortChange });
    const headers = screen.getAllByRole('columnheader');
    expect(headers.at(-1)).toHaveTextContent(/^Tags/);
    expect(header('Tags')).toHaveAttribute('aria-sort', 'ascending');
    const row = screen.getByText('Ada').closest('tr');
    expect(within(row).getByText('VIP')).toHaveAttribute('style', expect.stringContaining('background-color'));
    await userEvent.setup().click(within(header('Tags')).getByRole('button', { name: 'Tags' }));
    expect(onMemberSortChange).toHaveBeenCalledWith('tags');
  });

  it('is not there when the members carry no tags (a context owner, a system)', () => {
    renderMembersPanel([person], { targetType: 'Principal', onMemberSortChange: vi.fn() });
    expect(screen.queryByRole('columnheader', { name: /^Tags/ })).toBeNull();
  });

  it('comes before the role matrix of resource members', () => {
    const cols = visibleMemberColumns('Resource', [group('g1', 'Eng', { tags: [], businessRoles: [{ id: 'br1', displayName: 'Role A' }] })]);
    const keys = cols.map(c => c.key);
    expect(keys.indexOf('tags')).toBeGreaterThan(-1);
    expect(cols.slice(keys.indexOf('tags') + 1).every(c => c.matrix)).toBe(true);
  });
});

describe('the members Columns dialog and tags', () => {
  it('does not offer the list\'s tag field as an added column', async () => {
    const { memberColumnCatalog } = await import('./ContextRelationshipsTab.helpers');
    const fields = [{ key: '__userTag', label: 'User Tag' }, { key: 'companyName', label: 'Company Name' }];
    expect(memberColumnCatalog('Principal', fields).filter(c => c.extra).map(c => c.key)).toEqual(['companyName']);
    expect(memberColumnCatalog('Resource', [{ key: '__resourceTag', label: 'Tag' }]).filter(c => c.extra)).toEqual([]);
    expect(memberColumnCatalog('Identity', [{ key: '__identityTag', label: 'Tag' }]).filter(c => c.extra)).toEqual([]);
  });
});
