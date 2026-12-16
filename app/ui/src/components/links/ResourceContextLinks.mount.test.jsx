// @vitest-environment jsdom
// The "Explained by" tab of a resource: the contexts whose members hold it far
// more often than the rest of their tree, with the best of each tree marked.
import { describe, it, expect, vi } from 'vitest';
import ResourceContextLinks from './ResourceContextLinks';
import { renderWithProviders, screen, within, userEvent, makeAuthFetch } from '@ui/test-utils/renderWithProviders';

const URL = '/api/resources/res%2F1/context-links?limit=200';
const link = (over) => ({
  contextId: 'c-sup', displayName: 'Support', contextType: 'OrgUnit', targetType: 'Identity', tree: { id: 'root', displayName: 'Contoso' }, depth: 2,
  members: 142, others: 1333, holders: 142, otherHolders: 11, share: 1, otherShare: 0.008, lift: 121.2,
  strength: 0.959, level: 'strong', coverage: 0.928, bestInTree: true, ...over,
});
const ANSWER = {
  resource: { id: 'res/1', displayName: 'APP-Zendesk-Agent', resourceType: 'Group' }, holders: { persons: 153, accounts: 160 },
  total: 3, truncated: false, candidatesTruncated: false,
  links: [
    link(),
    link({ contextId: 'c-mgr', displayName: 'Support Manager', contextType: 'ManagerHierarchy', tree: { id: 'm', displayName: 'Reporting lines' }, strength: 0.831, coverage: 0.5 }),
    link({ contextId: 'c-tech', displayName: 'Technology', holders: 150, members: 693, share: 0.216, otherHolders: 3, others: 782, strength: 0.18, level: 'weak', coverage: 0.98, bestInTree: false }),
  ],
};

function mount(answer = ANSWER, onOpenDetail = vi.fn()) {
  const authFetch = makeAuthFetch((url) => (url === URL ? answer : undefined));
  renderWithProviders(<ResourceContextLinks resourceId="res/1" authFetch={authFetch} onOpenDetail={onOpenDetail} />);
  return { onOpenDetail, authFetch, user: userEvent.setup() };
}

describe('ResourceContextLinks', () => {
  it('lists the contexts with their tree, shares and coverage, and opens one', async () => {
    const { onOpenDetail, user } = mount();
    const table = await screen.findByRole('table', { name: 'Contexts linked to this resource' });
    expect(screen.getByText(/^Held by 153 persons and 160 accounts\. /)).toBeInTheDocument();
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('Support');
    expect(rows[1]).toHaveTextContent('Org Unit · in Contoso');
    expect(rows[1]).toHaveTextContent('Best in its tree');
    expect(rows[1]).toHaveTextContent('142 of 142 (100%)');
    expect(rows[1]).toHaveTextContent('11 of 1333 (1%)');
    expect(rows[1]).toHaveTextContent('93%');
    expect(rows[1]).toHaveTextContent('0.96');
    expect(rows[2]).toHaveTextContent('Manager Hierarchy · in Reporting lines');
    expect(rows[2]).toHaveTextContent('50%');
    await user.click(within(rows[2]).getByRole('button', { name: 'Support Manager' }));
    expect(onOpenDetail).toHaveBeenCalledWith('context', 'c-mgr', 'Support Manager');
  });

  it('marks only the best context of a tree, and uses the totals of each row', async () => {
    const { user } = mount();
    await user.click(await screen.findByRole('button', { name: 'Show 1 weak link' }));
    const row = within(screen.getByRole('table')).getAllByRole('row')[3];
    expect(row).toHaveTextContent('Technology');
    expect(row).not.toHaveTextContent('Best in its tree');
    expect(row).toHaveTextContent('150 of 693 (22%)');
    expect(row).toHaveTextContent('3 of 782 (1%)');
    expect(row).toHaveTextContent('98%');
  });

  it('says so when nobody holds the resource', async () => {
    mount({ ...ANSWER, holders: { persons: 0, accounts: 0 }, links: [], total: 0 });
    expect(await screen.findByText(/^Nobody holds this resource\. /)).toBeInTheDocument();
    expect(screen.getByText('No context holds enough of its holders to compare.')).toBeInTheDocument();
  });
});
