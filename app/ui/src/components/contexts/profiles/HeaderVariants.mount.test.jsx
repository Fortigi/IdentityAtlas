// @vitest-environment jsdom
// "This unit as" under a unit's title: the same unit held as people, accounts
// and resources, each with its count and its kind's icon; pressing another kind
// opens it, pressing this one opens nothing.
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import HeaderVariants from './HeaderVariants';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, within, waitFor, userEvent } from '@ui/test-utils/renderWithProviders';

const PEOPLE = { id: 'c-ppl', displayName: 'Contoso', contextCategory: 'OrganizationalUnit', targetType: 'Identity', directMemberCount: 4, totalMemberCount: 12 };
const LINKS = [
  { id: 'l1', relationshipType: 'SameUnitAs', relatedContextId: 'c-acc', relatedDisplayName: 'Contoso', relatedTargetType: 'Principal', direction: 'out' },
  { id: 'l2', relationshipType: 'SameUnitAs', relatedContextId: 'c-res', relatedDisplayName: 'Contoso', relatedTargetType: 'Resource', direction: 'in', relatedTotalMemberCount: 31 },
];

function mount({ attrs = PEOPLE, links = LINKS } = {}) {
  const onOpenDetail = vi.fn();
  const authFetch = makeAuthFetch((url) => {
    const u = String(url);
    if (u === `/api/contexts/${attrs.id}/relationships`) return links;
    if (u === '/api/contexts/c-acc') return { attributes: { id: 'c-acc', totalMemberCount: 15 } };
    return jsonResponse({}, { ok: false, status: 500 });
  });
  renderWithProviders(h(HeaderVariants, { attrs, onOpenDetail }), { auth: { authFetch } });
  return { authFetch, onOpenDetail, user: userEvent.setup() };
}

describe('HeaderVariants', () => {
  it('switches between the variants, each with its count and icon; pressing this one opens nothing', async () => {
    const { onOpenDetail, user, authFetch } = mount();
    const group = await screen.findByRole('group', { name: 'This unit as' });
    await within(group).findByRole('button', { name: 'Accounts 15' });
    expect(within(group).getAllByRole('button').map(b => b.textContent)).toEqual(['People 12', 'Accounts 15', 'Resources 31']);
    expect([...group.querySelectorAll('svg')].map(s => s.dataset.kind)).toEqual(['Identity', 'Principal', 'Resource']);
    expect(within(group).getByRole('button', { name: 'People 12' })).toHaveAttribute('aria-pressed', 'true');
    // Only the link without a count was read; the members were never merged.
    expect(authFetch).toHaveBeenCalledWith('/api/contexts/c-acc');
    expect(authFetch).not.toHaveBeenCalledWith('/api/contexts/c-res');
    await user.click(within(group).getByRole('button', { name: 'Accounts 15' }));
    expect(onOpenDetail).toHaveBeenCalledWith('context', 'c-acc', 'Contoso');
    onOpenDetail.mockClear();
    await user.click(within(group).getByRole('button', { name: 'People 12' }));
    expect(onOpenDetail).not.toHaveBeenCalled();
  });

  it('an application names them its way, under the title', async () => {
    const app = { id: 'c-app', displayName: 'SAP', contextCategory: 'LogicalApplication', targetType: 'Resource', totalMemberCount: 31 };
    const { authFetch } = mount({ attrs: app, links: [{ ...LINKS[0], relatedTotalMemberCount: 3 }] });
    expect(await screen.findByRole('group', { name: 'This application as' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resources 31' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('unit-variants')).toHaveClass('mt-2');
    expect(authFetch).not.toHaveBeenCalledWith('/api/contexts/c-acc');
  });

  it('leaves the switch out for a unit held as one kind only', async () => {
    const { authFetch } = mount({ links: [] });
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith('/api/contexts/c-ppl/relationships'));
    expect(screen.queryByTestId('unit-variants')).toBeNull();
  });
  it('a tag or segment page reads no links and shows nothing', () => {
    const { authFetch } = mount({ attrs: { ...PEOPLE, contextCategory: 'Tag' } });
    expect(authFetch).not.toHaveBeenCalled();
    expect(screen.queryByTestId('unit-variants')).toBeNull();
  });
});
