// @vitest-environment jsdom
//
// Fields and linked items on a context's members table: the Columns dialog
// offers what the entity list of that kind of member offers (its columns
// endpoint), not the table's own columns a second time; a picked one is asked
// of the page's members read and shown from row.columns.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  memberColumnCatalog, extraMemberColumnKeys, visibleMemberColumns, MEMBER_FIELD_SOURCES,
} from './ContextRelationshipsTab.helpers';
import { MEMBER_COLUMNS_STORAGE_KEY } from '@ui/hooks/useMemberColumns';
import { screen, userEvent, within, waitFor, makeAuthFetch, jsonResponse, renderWithProviders } from '@ui/test-utils/renderWithProviders';
import { renderMembersPanel } from '@ui/test-utils/membersPanelFixture';

// What /api/resource-columns answers: plain fields, an extended attribute, a
// relation with fields of its linked accounts, and fields the table shows already.
const RESOURCE_COLUMNS = [
  { column: 'riskLevel', values: ['High', 'Low'] },
  { column: 'description', values: ['text'] },
  { column: 'enabled', values: [true, false] },
  { column: 'resourceType', values: ['Group'] },
  { column: 'ext.costCenter', values: ['CC-1'] },
  { column: 'rel.owners', label: 'Owners', values: ['1'], fields: [{ key: 'rel.owners.department', label: 'Department' }] },
];
const FIELDS = [
  { key: 'riskLevel', label: 'Risk Level' },
  { key: 'description', label: 'Description' },
  { key: 'enabled', label: 'Enabled' },
  { key: 'resourceType', label: 'Resource Type' },
  { key: 'ext.costCenter', label: 'Cost Center (ext)' },
  { key: 'rel.owners', label: 'Owners', fields: [{ key: 'rel.owners.department', label: 'Department' }] },
];

const group = (id, displayName, columns) => ({
  id, displayName, resourceType: 'Group', description: `${displayName} text`, enabled: true,
  holderCount: 4, businessRoles: [], ownerDisplayName: null, ...(columns ? { columns } : {}),
});
const headings = () => screen.getAllByRole('columnheader').map(h => h.textContent);
const user = () => userEvent.setup();

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('member column catalog with fields', () => {
  it('adds the list\'s fields and linked items after the table\'s own columns, never twice', () => {
    const catalog = memberColumnCatalog('Resource', FIELDS);
    const extra = catalog.filter(c => c.extra);
    expect(extra.map(c => c.key)).toEqual(['riskLevel', 'ext.costCenter', 'rel.owners', 'rel.owners.department']);
    expect(extra.every(c => c.builtIn === false)).toBe(true);
    expect(catalog.filter(c => !c.extra).map(c => c.key)).toEqual(['type', 'description', 'status', 'owner', 'businessRoles', 'users']);
    expect(extra.find(c => c.key === 'rel.owners.department')).toMatchObject({ group: 'Owners', label: 'Owners › Department' });
  });

  it('offers no fields where the kind of member has no table', () => {
    expect(memberColumnCatalog('System', FIELDS).map(c => c.key)).toEqual(['description']);
    expect(memberColumnCatalog('Nothing', FIELDS)).toEqual([]);
  });

  it('names the columns endpoint of the matching entity list per kind of member', () => {
    expect(MEMBER_FIELD_SOURCES).toEqual({
      Resource: '/api/resource-columns', BusinessRole: '/api/resource-columns',
      Principal: '/api/user-columns-page', Identity: '/api/identity-columns',
    });
  });

  it('asks the API only for the picked keys that are not the table\'s own', () => {
    expect(extraMemberColumnKeys('Resource', ['type', 'riskLevel', 'users', 'rel.owners'])).toEqual(['riskLevel', 'rel.owners']);
    expect(extraMemberColumnKeys('Resource', null)).toEqual([]);
    expect(extraMemberColumnKeys('Nothing', ['x'])).toEqual(['x']);
  });

  it('shows a picked field from row.columns, after the own columns and before the role matrix, even when empty', () => {
    const catalog = memberColumnCatalog('Resource', FIELDS);
    const members = [group('a', 'A', { riskLevel: 'High' }), { ...group('b', 'B'), businessRoles: [{ id: 'r1', displayName: 'Finance' }] }];
    const columns = visibleMemberColumns('Resource', members, ['type', 'businessRoles', 'riskLevel', 'ext.costCenter'], catalog);
    expect(columns.map(c => c.key)).toEqual(['type', 'riskLevel', 'ext.costCenter', 'role:r1']);
    renderWithProviders(<div>{columns[1].render(members[0])}|{columns[1].render(members[1])}</div>);
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('leaves out a picked key the catalog does not (yet) know', () => {
    expect(visibleMemberColumns('Resource', [group('a', 'A')], ['type', 'riskLevel'], []).map(c => c.key)).toEqual(['type']);
  });
});

describe('Columns dialog with fields', () => {
  it('reads the fields of this kind of member and offers them; ticking one asks the members read for it', async () => {
    const u = user();
    const authFetch = makeAuthFetch({ '/api/resource-columns': RESOURCE_COLUMNS });
    const onExtraColumnsChange = vi.fn();
    renderMembersPanel([group('a', 'Readers')], { authFetch, extraColumns: [], onExtraColumnsChange });
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith('/api/resource-columns'));

    await u.click(screen.getByRole('button', { name: 'Columns' }));
    const dialog = screen.getByRole('dialog');
    await u.click(await within(dialog).findByRole('checkbox', { name: /Risk Level/ }));
    await waitFor(() => expect(onExtraColumnsChange).toHaveBeenLastCalledWith(['riskLevel']));
    expect(headings()).toContain('Risk Level');
    // The relation opens one level deeper, as on the lists.
    await u.click(within(dialog).getByRole('button', { name: /Owners/ }));
    expect(within(dialog).getByRole('checkbox', { name: /Department/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox', { name: /^Enabled/ })).toBeNull();
  });

  it('shows the values the members read brought back', async () => {
    localStorage.setItem(MEMBER_COLUMNS_STORAGE_KEY, JSON.stringify({ Resource: ['type', 'riskLevel'] }));
    const authFetch = makeAuthFetch({ '/api/resource-columns': RESOURCE_COLUMNS });
    const onExtraColumnsChange = vi.fn();
    renderMembersPanel([group('a', 'Readers', { riskLevel: 'High' })], { authFetch, extraColumns: ['riskLevel'], onExtraColumnsChange });
    expect(await screen.findByRole('columnheader', { name: 'Risk Level' })).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    // Already asked for: no new read.
    expect(onExtraColumnsChange).not.toHaveBeenCalled();
  });

  it('drops a field from the members read when the reader unticks it', async () => {
    const u = user();
    localStorage.setItem(MEMBER_COLUMNS_STORAGE_KEY, JSON.stringify({ Resource: ['riskLevel'] }));
    const authFetch = makeAuthFetch({ '/api/resource-columns': RESOURCE_COLUMNS });
    const onExtraColumnsChange = vi.fn();
    renderMembersPanel([group('a', 'Readers', { riskLevel: 'High' })], { authFetch, extraColumns: ['riskLevel'], onExtraColumnsChange });
    await u.click(screen.getByRole('button', { name: 'Columns' }));
    await u.click(await within(screen.getByRole('dialog')).findByRole('checkbox', { name: /Risk Level/ }));
    await waitFor(() => expect(onExtraColumnsChange).toHaveBeenLastCalledWith([]));
  });

  it('offers only the table\'s own columns when the fields cannot be read (a context owner)', async () => {
    const u = user();
    const authFetch = vi.fn(async () => jsonResponse({ error: 'forbidden' }, { ok: false, status: 403 }));
    renderMembersPanel([group('a', 'Readers')], { authFetch });
    await waitFor(() => expect(authFetch).toHaveBeenCalled());
    await u.click(screen.getByRole('button', { name: 'Columns' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(6);
    expect(within(dialog).queryByRole('button', { name: /Owners/ })).toBeNull();
  });

  it('survives a fields read that fails outright or answers no list', async () => {
    renderMembersPanel([group('a', 'Readers')], { authFetch: vi.fn(async () => { throw new Error('offline'); }) });
    expect(await screen.findByRole('button', { name: 'Columns' })).toBeInTheDocument();
    renderMembersPanel([group('b', 'Writers')], { authFetch: makeAuthFetch({ '/api/resource-columns': { not: 'a list' } }) });
    expect(screen.getAllByRole('button', { name: 'Columns' })).toHaveLength(2);
  });

  it('reads no fields while there are no members', () => {
    const authFetch = vi.fn();
    renderMembersPanel([], { authFetch });
    expect(authFetch).not.toHaveBeenCalled();
  });
});
