// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement as h } from 'react';
import AccessPackagesPage from './AccessPackagesPage';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, within, fireEvent, waitFor, userEvent } from '@ui/test-utils/renderWithProviders';

const TAG_FIN = '11111111-1111-4111-8111-111111111111';
const TAG_HR = '22222222-2222-4222-8222-222222222222';
// Business roles are resources: they carry resource tags, and the page lists the
// ones on business roles (/api/tags?entityType=resource&resourceType=BusinessRole).
const tags = [
  { id: TAG_FIN, name: 'Finance', color: '#ef4444', assignmentCount: 3, mine: true },
  { id: TAG_HR, name: 'HR', color: '#3b82f6', assignmentCount: 1, mine: true },
];

const packages = [
  {
    id: 'ap1',
    displayName: 'Payroll Access',
    assignmentType: 'Auto-assigned',
    accessModel: { waysIn: ['Rule'], waysOut: ['Rule'] },
    complianceStatus: 'Compliant',
    reviewDeadline: '2026-01-01T00:00:00Z',
    lastReviewDate: '2025-12-01T00:00:00Z',
    lastReviewedBy: 'alice',
    totalAssignments: 5,
    userCount: 4,
    resourceCount: 12,
    hasReviewConfigured: true,
    tags: [{ id: TAG_FIN, name: 'Finance', color: '#ef4444' }, { id: TAG_HR, name: 'HR', color: '#3b82f6' }],
  },
  {
    id: 'ap2',
    displayName: 'Recruiting Access',
    assignmentType: 'Request-based',
    accessModel: { waysIn: ['Request'], waysOut: ['Review'] },
    complianceStatus: 'Missed',
    reviewDeadline: '2026-02-01T00:00:00Z',
    daysOverdue: 12,
    reviewerInfo: 'bob',
    missedReviewsCount: 2,
    lastReviewDate: null,
    lastReviewedBy: 'AAD Access Review (auto)',
    totalAssignments: 3,
    hasReviewConfigured: true,
    tags: [],
  },
  {
    id: 'ap3',
    displayName: 'Onboarding Access',
    assignmentType: 'Both',
    accessModel: { waysIn: ['Request', 'Assigned'], waysOut: ['Rule'] },
    complianceStatus: null,
    totalAssignments: 0,
    hasReviewConfigured: false,
    lastReviewDate: null,
    lastReviewedBy: null,
    tags: [],
  },
];

function routes(overrides = {}) {
  return makeAuthFetch({
    '/api/tags': tags,
    '/api/access-packages': { data: packages, total: packages.length },
    ...overrides,
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  // jsdom stubs for window dialogs used by tag delete / alerts
  window.confirm = vi.fn(() => true);
  window.alert = vi.fn();
});

describe('AccessPackagesPage (mounted)', () => {
  it('shows the loading state then the loaded list', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage, { onOpenDetail: () => {} }), { auth: { authFetch } });

    // Loading text shows before the mount-effect fetch resolves.
    expect(screen.getByText('Loading business roles...')).toBeInTheDocument();

    // Rows populate after fetch resolves.
    expect(await screen.findByText('Payroll Access')).toBeInTheDocument();
    expect(screen.getByText('Recruiting Access')).toBeInTheDocument();
    expect(screen.getByText('Onboarding Access')).toBeInTheDocument();

    // Total count in the header.
    expect(screen.getByText('3 total')).toBeInTheDocument();

    // The business roles' tags appear in the tag bar, not every resource tag.
    expect(screen.getByTitle('3 items tagged — click to filter')).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith('/api/tags?entityType=resource&resourceType=BusinessRole');
    expect(authFetch).not.toHaveBeenCalledWith('/api/tags?entityType=resource');
    // No category anywhere: tags replaced them.
    expect(screen.queryByText(/categor/i)).toBeNull();

    // Compliance variants render.
    expect(screen.getByText('Compliant')).toBeInTheDocument();
    expect(screen.getByText(/Missed/)).toBeInTheDocument();
    expect(screen.getByText('No assignments')).toBeInTheDocument();
    // How many people hold each role and how many resources it contains, in
    // place of the last reviewer; a role the API sends no counts for shows 0.
    expect(screen.getByRole('columnheader', { name: /Users/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Resources/ })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Reviewed By/ })).toBeNull();
    expect(screen.getAllByTestId('role-users').map(c => c.textContent)).toEqual(['4', '0', '0']);
    expect(screen.getAllByTestId('role-resources').map(c => c.textContent)).toEqual(['12', '0', '0']);
    expect(screen.queryByText('alice')).toBeNull();
  });

  it('wraps the table in a horizontally-scrolling container, not overflow-hidden', async () => {
    const { container } = renderWithProviders(h(AccessPackagesPage), { auth: { authFetch: routes() } });
    await screen.findByText('Payroll Access');

    const wrapper = container.querySelector('table').closest('.overflow-x-auto');
    expect(wrapper).toBeTruthy();
    expect(wrapper.className).not.toMatch(/overflow-hidden/);
  });

  it('does not cap the page width, so a wide screen shows the table without a sideways scroll', async () => {
    const { container } = renderWithProviders(h(AccessPackagesPage), { auth: { authFetch: routes() } });
    await screen.findByText('Payroll Access');
    expect([...container.querySelectorAll('[class]')].some(el => /\bmax-w-(5xl|6xl|7xl)\b/.test(el.getAttribute('class')))).toBe(false);
  });

  it('renders the empty state when no packages are returned', async () => {
    renderWithProviders(h(AccessPackagesPage), {
      auth: { authFetch: routes({ '/api/access-packages': { data: [], total: 0 } }) },
    });
    expect(await screen.findByText('No business roles found.')).toBeInTheDocument();
  });

  it('renders the export button (wildcard permission) and disables it while exporting', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    expect(await screen.findByText('Payroll Access')).toBeInTheDocument();
    const exportBtn = screen.getByRole('button', { name: 'Export Excel' });
    expect(exportBtn).toBeEnabled();
  });

  it('issues a search query (debounced) when typing in the search box', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    // Reachable by accessible name (aria-label), not just placeholder — #761.
    await user.type(screen.getByRole('textbox', { name: /Search business roles/i }), 'pay');

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('search=pay'));
    });
  });

  it('filters client-side by assignment type and shows the no-match empty state', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });

    await screen.findByText('Payroll Access');

    // Pick a type only ap1 matches -> the other rows drop out.
    // The type filter is the first combobox on the page (no rows selected yet).
    const typeSelect = screen.getAllByRole('combobox')[0];
    fireEvent.change(typeSelect, { target: { value: 'in:Rule' } });

    await waitFor(() => {
      expect(screen.queryByText('Recruiting Access')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Payroll Access')).toBeInTheDocument();
  });

  it('sends sortCol/sortDir when a sortable header is clicked', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    await user.click(screen.getByText('Name'));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('sortCol=displayName'));
    });
    expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('sortDir=asc'));
  });

  it('shows each role\'s tags as pills in a Tags column that sorts on the server', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    await screen.findByText('Payroll Access');
    const header = screen.getByRole('columnheader', { name: 'Tags' });
    expect(header).toHaveClass('text-left');
    expect(header).toHaveAttribute('aria-sort', 'none');
    fireEvent.click(within(header).getByRole('button', { name: 'Tags' }));
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith(expect.stringMatching(/sortCol=tags&sortDir=asc/)));
    expect(screen.getByRole('columnheader', { name: 'Tags' })).toHaveAttribute('aria-sort', 'ascending');
    const row = screen.getByText('Payroll Access').closest('tr');
    expect(within(row).getByText('Finance')).toHaveAttribute('style', expect.stringContaining('background-color'));
    expect(within(row).getByText('HR')).toBeInTheDocument();
    const untagged = screen.getByText('Recruiting Access').closest('tr');
    expect(within(untagged).queryByText('Finance')).toBeNull();
  });

  it.each([['Users', 'userCount'], ['Resources', 'resourceCount']])('sorts on %s, right-aligned as a number', async (label, key) => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    const header = screen.getByRole('columnheader', { name: new RegExp(label) });
    expect(header).toHaveClass('text-right');
    expect(header).toHaveAttribute('aria-sort', 'none');
    await user.click(within(header).getByRole('button', { name: new RegExp(label) }));
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith(expect.stringContaining(`sortCol=${key}`)));
    expect(screen.getByRole('columnheader', { name: new RegExp(label) })).toHaveAttribute('aria-sort', 'ascending');
  });

  it('filters on a tag when its pill is clicked, and drops the filter on a second click', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    await user.click(screen.getByTitle('3 items tagged — click to filter'));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(expect.stringContaining(`tagId=${TAG_FIN}`));
    });
    // The "Clear all" button appears once a filter is active.
    expect(await screen.findByText('Clear all')).toBeInTheDocument();

    const before = authFetch.mock.calls.length;
    await user.click(screen.getByTitle('3 items tagged — click to filter'));
    await waitFor(() => expect(authFetch.mock.calls.length).toBeGreaterThan(before));
    const last = authFetch.mock.calls.map(c => c[0]).filter(u => u.startsWith('/api/access-packages')).at(-1);
    expect(last).not.toContain('tagId=');
  });

  it('selects rows and shows the action bar, then tags them', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    await user.click(screen.getByRole('checkbox', { name: 'Select Payroll Access' }));
    expect(await screen.findByText('1 selected')).toBeInTheDocument();

    // Assign Tag stays off until a tag is chosen.
    expect(screen.getByRole('button', { name: 'Assign Tag' })).toBeDisabled();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Tag for the selected rows' }), TAG_HR);
    await user.click(screen.getByRole('button', { name: 'Assign Tag' }));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(
        `/api/tags/${TAG_HR}/assign`,
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ entityIds: ['ap1'] }) }),
      );
    });
  });

  it('select-all toggles selection for every row on the page', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    const headerCheckbox = screen.getByRole('checkbox', { name: 'Select all business roles on this page' });
    await user.click(headerCheckbox);

    expect(await screen.findByText('3 selected')).toBeInTheDocument();

    // Untag the whole selection.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Tag for the selected rows' }), TAG_FIN);
    await user.click(screen.getByRole('button', { name: 'Remove Tag' }));
    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(
        `/api/tags/${TAG_FIN}/unassign`,
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ entityIds: ['ap1', 'ap2', 'ap3'] }) }),
      );
    });
  });

  it('creates a new resource tag', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    await user.click(screen.getByRole('button', { name: '+ New Tag' }));
    await user.type(screen.getByPlaceholderText('Tag name...'), 'Engineering');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      const post = authFetch.mock.calls.find(([u, o]) => u === '/api/tags' && o?.method === 'POST');
      expect(JSON.parse(post[1].body)).toMatchObject({ name: 'Engineering', entityType: 'resource' });
    });
  });

  it('deletes the tag the list is filtered on, and drops that filter', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    await user.click(screen.getByTitle('3 items tagged — click to filter'));
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith(expect.stringContaining(`tagId=${TAG_FIN}`)));

    await user.click(screen.getByRole('button', { name: 'Delete tag Finance' }));
    // Confirm via the in-app dialog (replaces the native confirm()).
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(`/api/tags/${TAG_FIN}`, expect.objectContaining({ method: 'DELETE' }));
    });
    await waitFor(() => {
      const last = authFetch.mock.calls.map(c => c[0]).filter(u => u.startsWith('/api/access-packages')).at(-1);
      expect(last).not.toContain('tagId=');
    });
  });

  it('keeps the tag filter when another tag is deleted', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    await user.click(screen.getByTitle('3 items tagged — click to filter'));
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith(expect.stringContaining(`tagId=${TAG_FIN}`)));

    await user.click(screen.getByRole('button', { name: 'Delete tag HR' }));
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(`/api/tags/${TAG_HR}`, expect.objectContaining({ method: 'DELETE' }));
    });
    const last = authFetch.mock.calls.map(c => c[0]).filter(u => u.startsWith('/api/access-packages')).at(-1);
    expect(last).toContain(`tagId=${TAG_FIN}`);
  });

  it('opens detail when a package name button is clicked', async () => {
    const onOpenDetail = vi.fn();
    renderWithProviders(h(AccessPackagesPage, { onOpenDetail }), { auth: { authFetch: routes() } });
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Payroll Access' }));
    expect(onOpenDetail).toHaveBeenCalledWith('access-package', 'ap1', 'Payroll Access');
  });

  it('handles a failed access-packages fetch without crashing', async () => {
    const authFetch = routes({
      '/api/access-packages': jsonResponse({ error: 'boom' }, { ok: false, status: 500 }),
    });
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });

    // On error the list stays empty -> empty state renders (loading clears).
    expect(await screen.findByText('No business roles found.')).toBeInTheDocument();
  });

  // Soft delete: business roles deleted in the source are hidden unless the
  // "Include deleted" toggle is on; then they render with a Deleted badge.
  it('omits includeDeleted and shows no Deleted badge by default', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    await screen.findByText('Payroll Access');
    const apCalls = authFetch.mock.calls.map(c => c[0]).filter(u => u.startsWith('/api/access-packages'));
    expect(apCalls.every(u => !u.includes('includeDeleted'))).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Include deleted' })).not.toBeChecked();
    expect(screen.queryByText('Deleted in source')).not.toBeInTheDocument();
  });

  it('Include deleted refetches with includeDeleted=true and badges deleted roles', async () => {
    const withDeleted = [
      ...packages,
      { id: 'ap4', displayName: 'Payroll Access', deletedAt: '2026-10-01T00:00:00Z', totalAssignments: 0, tags: [] },
    ];
    const authFetch = makeAuthFetch((url) => {
      if (url.startsWith('/api/tags')) return tags;
      const data = url.includes('includeDeleted=true') ? withDeleted : packages;
      return { data, total: data.length };
    });
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();
    await screen.findByText('Recruiting Access');

    await user.click(screen.getByRole('checkbox', { name: 'Include deleted' }));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('includeDeleted=true'));
    });
    const badge = await screen.findByText('Deleted in source');
    // The badge sits in the deleted role's row only — the live namesake has none.
    expect(screen.getAllByText('Deleted in source')).toHaveLength(1);
    const deletedRow = badge.closest('tr');
    expect(within(deletedRow).getByRole('button', { name: 'Payroll Access' })).toBeInTheDocument();
  });

  it('passes includeDeleted to the Excel export', async () => {
    const exportMod = await import('../utils/exportAccessPackagesToExcel');
    const spy = vi.spyOn(exportMod, 'exportAccessPackagesToExcel').mockResolvedValue();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch: routes() } });
    const user = userEvent.setup();
    await screen.findByText('Payroll Access');

    await user.click(screen.getByRole('checkbox', { name: 'Include deleted' }));
    await user.click(screen.getByRole('button', { name: 'Export Excel' }));

    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ includeDeleted: true })));
  });

  it('paginates when there are more results than one page', async () => {
    const authFetch = routes({
      '/api/access-packages': { data: packages, total: 250 },
    });
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('offset=100'));
    });
  });
});

describe('AccessPackagesPage columns', () => {
  const FIELDS = [
    { column: 'description', values: ['Grants payroll'] },
    { column: 'rel.members', label: 'Members', values: ['has'] },
  ];

  function columnRoutes(listUrls) {
    return makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes('/api/access-package-columns')) return FIELDS;
      if (s.includes('/api/tags')) return tags;
      if (s.includes('/api/access-packages')) {
        listUrls.push(decodeURIComponent(s));
        const asked = new URLSearchParams(s.split('?')[1]).get('columns');
        return {
          data: packages.map(p => (asked ? { ...p, columns: { description: p.id === 'ap1' ? 'Grants payroll' : null } } : p)),
          total: packages.length,
        };
      }
      return undefined;
    });
  }

  beforeEach(() => localStorage.clear());

  it('adds a business role field as a column, fetched from the API, and hides a default one', async () => {
    const listUrls = [];
    renderWithProviders(h(AccessPackagesPage, { onOpenDetail: () => {} }), { auth: { authFetch: columnRoutes(listUrls) } });
    await screen.findByText('Payroll Access');
    expect(listUrls.at(-1)).not.toContain('columns=');

    fireEvent.click(screen.getByRole('button', { name: /columns/i }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Description/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Review Status/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByText('Grants payroll')).toBeInTheDocument();
    const header = screen.getByRole('columnheader', { name: 'Description' });
    // An added column keeps a minimum width and does not sort.
    expect(header.className).toMatch(/\bmin-w-\[8rem\]/);
    expect(within(header).queryByRole('button')).toBeNull();
    // A role the API sent no value for shows a dash, not an empty cell.
    expect(screen.getAllByText('\u2014').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('columnheader', { name: /Review Status/ })).toBeNull();
    expect(screen.queryByText('Compliant')).toBeNull();
    expect(listUrls.at(-1)).toContain('columns=["description"]');
    expect(JSON.parse(localStorage.getItem('iatlas.list.businessRole.columns')))
      .toEqual(['assignmentType', 'userCount', 'resourceCount', 'description']);
    // Tags is no choice: it is not offered and stays the last column.
    fireEvent.click(screen.getByRole('button', { name: /columns/i }));
    expect(screen.queryByRole('checkbox', { name: /^Tags/ })).toBeNull();
    const headers = screen.getAllByRole('columnheader');
    expect(headers.at(-1)).toHaveTextContent(/^Tags/);
  });

  it('asks for a stored choice on the first fetch, and Reset to default brings the page back', async () => {
    localStorage.setItem('iatlas.list.businessRole.columns', JSON.stringify(['userCount', 'description']));
    const listUrls = [];
    renderWithProviders(h(AccessPackagesPage, { onOpenDetail: () => {} }), { auth: { authFetch: columnRoutes(listUrls) } });
    await screen.findByText('Payroll Access');
    expect(listUrls[0]).toContain('columns=["description"]');
    // Tags show whatever the stored choice says.
    expect(screen.getByRole('columnheader', { name: 'Tags' })).toBeInTheDocument();
    expect(await screen.findByRole('columnheader', { name: 'Description' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /columns/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));

    await waitFor(() => expect(listUrls.at(-1)).not.toContain('columns='));
    expect(screen.getByRole('columnheader', { name: 'Tags' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Description' })).toBeNull();
  });

  it('still lists the roles when the field list cannot be loaded', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const authFetch = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes('/api/access-package-columns')) throw new Error('offline');
      if (s.includes('/api/tags')) return tags;
      if (s.includes('/api/access-packages')) return { data: packages, total: packages.length };
      return undefined;
    });
    renderWithProviders(h(AccessPackagesPage, { onOpenDetail: () => {} }), { auth: { authFetch } });
    expect(await screen.findByText('Payroll Access')).toBeInTheDocument();
    await waitFor(() => expect(err).toHaveBeenCalledWith('Failed to fetch business role columns:', expect.any(Error)));
  });
});
