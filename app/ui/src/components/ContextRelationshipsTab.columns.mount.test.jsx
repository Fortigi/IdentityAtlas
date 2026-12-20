// @vitest-environment jsdom
//
// The Columns choice on a context's members table: the reader shows and hides
// the table's columns, the choice is kept (in the browser) per kind of member
// list, and Reset brings back the defaults.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  visibleMemberColumns, memberColumnCatalog, defaultMemberColumnKeys, chosenMemberColumnKeys,
} from './ContextRelationshipsTab.helpers';
import { MEMBER_COLUMNS_STORAGE_KEY } from '@ui/hooks/useMemberColumns';
import { screen, userEvent, within } from '@ui/test-utils/renderWithProviders';
import { renderMembersPanel } from '@ui/test-utils/membersPanelFixture';

const MANUAL = { waysIn: ['Request'], waysOut: ['Review'], control: 'Manual', reviewRequired: true, reviewGap: false };
const NO_REVIEW = { complianceStatus: null, reviewDeadline: null, daysOverdue: 0, hasReviewConfigured: false };
const role = (id, displayName, extra = {}) => ({
  id, displayName, resourceType: 'BusinessRole', description: `${displayName} text`, enabled: false,
  holderCount: 1, businessRoles: [], ownerDisplayName: null,
  businessRole: { accessModel: MANUAL, review: NO_REVIEW, userCount: 3, resourceCount: 2 }, ...extra,
});
const group = (id, displayName, businessRoles = []) => ({
  id, displayName, resourceType: 'Group', description: `${displayName} text`, enabled: true,
  holderCount: 4, businessRoles, ownerDisplayName: 'Olivia Owner',
});
const finance = { id: 'r-f', displayName: 'Finance' };

const headings = () => screen.getAllByRole('columnheader').map(h => h.textContent);
const stored = () => JSON.parse(localStorage.getItem(MEMBER_COLUMNS_STORAGE_KEY));
const user = () => userEvent.setup();

async function openColumns(u) {
  await u.click(screen.getByRole('button', { name: 'Columns' }));
  return screen.getByRole('dialog');
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('member column choice helpers', () => {
  it('offers every column of a set, with opt-in ones not marked as default', () => {
    expect(memberColumnCatalog('BusinessRole')).toEqual([
      { key: 'type', label: 'Type', builtIn: true },
      { key: 'description', label: 'Description', builtIn: true },
      { key: 'reviewStatus', label: 'Review Status', builtIn: true },
      { key: 'owner', label: 'Owner', builtIn: true },
      { key: 'users', label: 'Users', builtIn: true },
      { key: 'resources', label: 'Resources', builtIn: true },
      { key: 'status', label: 'Status', builtIn: false },
    ]);
    expect(defaultMemberColumnKeys('BusinessRole')).not.toContain('status');
    expect(memberColumnCatalog('Nothing')).toEqual([]);
  });

  it('reads the stored choice for its own set only, and falls back to the defaults', () => {
    const choice = { Resource: ['type'], BusinessRole: ['users'] };
    expect(chosenMemberColumnKeys(choice, 'BusinessRole')).toEqual(['users']);
    expect(chosenMemberColumnKeys(choice, 'Principal')).toEqual(defaultMemberColumnKeys('Principal'));
    expect(chosenMemberColumnKeys(null, 'Identity')).toEqual(['email', 'jobTitle', 'department']);
    // Something unreadable in storage is no choice, not a crash.
    expect(chosenMemberColumnKeys({ Identity: 'email' }, 'Identity')).toEqual(['email', 'jobTitle', 'department']);
    expect(chosenMemberColumnKeys('garbage', 'Identity')).toEqual(['email', 'jobTitle', 'department']);
  });

  it('shows only the chosen columns, in table order whatever order they were picked in', () => {
    const labels = visibleMemberColumns('Resource', [role('a', 'A')], ['status', 'users', 'type']).map(c => c.label);
    expect(labels).toEqual(['Type', 'Users', 'Status']);
  });

  it('drops the role matrix with the Business roles column', () => {
    const members = [group('g', 'G', [finance])];
    expect(visibleMemberColumns('Resource', members).some(c => c.matrix)).toBe(true);
    const without = visibleMemberColumns('Resource', members, ['type', 'users']);
    expect(without.map(c => c.label)).toEqual(['Type', 'Users']);
  });
});

describe('Columns on a members table', () => {
  it('hides a column the reader unticks, and remembers it for that kind of list', async () => {
    const u = user();
    renderMembersPanel([role('a', 'Architect'), role('b', 'Builder')]);
    expect(headings()).toEqual(['Name', 'Type', 'Description', 'Review Status', 'Users', 'Resources']);

    const dialog = await openColumns(u);
    await u.click(within(dialog).getByRole('checkbox', { name: /Description/ }));
    expect(headings()).toEqual(['Name', 'Type', 'Review Status', 'Users', 'Resources']);
    expect(screen.queryByText('Architect text')).toBeNull();
    expect(stored()).toEqual({ BusinessRole: ['type', 'reviewStatus', 'owner', 'users', 'resources'] });
  });

  it('shows an opt-in column once picked', async () => {
    const u = user();
    renderMembersPanel([role('a', 'Architect')]);
    expect(headings()).not.toContain('Status');
    await u.click(within(await openColumns(u)).getByRole('checkbox', { name: /^Status/ }));
    expect(headings()).toContain('Status');
    expect(screen.getByText('Disabled')).toBeInTheDocument();
  });

  it('opens with the stored choice and leaves other kinds of lists alone', async () => {
    localStorage.setItem(MEMBER_COLUMNS_STORAGE_KEY, JSON.stringify({ BusinessRole: ['users'] }));
    const first = renderMembersPanel([role('a', 'Architect')]);
    expect(headings()).toEqual(['Name', 'Users']);
    first.unmount();

    // A list of groups keeps its own defaults.
    renderMembersPanel([group('g', 'Readers')]);
    expect(headings()).toEqual(['Name', 'Type', 'Description', 'Status', 'Owner', 'Business roles', 'Users']);
  });

  it('changes only its own set when the reader toggles or resets', async () => {
    const u = user();
    localStorage.setItem(MEMBER_COLUMNS_STORAGE_KEY, JSON.stringify({ Resource: ['type'], BusinessRole: ['users'] }));
    renderMembersPanel([role('a', 'Architect')]);
    const dialog = await openColumns(u);
    await u.click(within(dialog).getByRole('checkbox', { name: /Resources/ }));
    expect(stored()).toEqual({ Resource: ['type'], BusinessRole: ['users', 'resources'] });

    await u.click(within(dialog).getByRole('button', { name: 'Reset to default' }));
    expect(stored()).toEqual({ Resource: ['type'] });
    expect(headings()).toEqual(['Name', 'Type', 'Description', 'Review Status', 'Users', 'Resources']);
  });

  it('starts from the defaults when the stored value is not a choice per list', async () => {
    const u = user();
    localStorage.setItem(MEMBER_COLUMNS_STORAGE_KEY, JSON.stringify(['users']));
    renderMembersPanel([role('a', 'Architect')]);
    expect(headings()).toEqual(['Name', 'Type', 'Description', 'Review Status', 'Users', 'Resources']);
    await u.click(within(await openColumns(u)).getByRole('checkbox', { name: /Owner/ }));
    expect(stored()).toEqual({ BusinessRole: ['type', 'description', 'reviewStatus', 'users', 'resources'] });
  });

  it('offers no Columns button while there are no members', () => {
    renderMembersPanel([]);
    expect(screen.queryByRole('button', { name: 'Columns' })).toBeNull();
  });
});
