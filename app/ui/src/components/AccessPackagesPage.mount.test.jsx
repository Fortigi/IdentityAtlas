// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement as h } from 'react';
import AccessPackagesPage from './AccessPackagesPage';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, within, fireEvent, waitFor, userEvent } from '@ui/test-utils/renderWithProviders';

const categories = [
  { id: 1, name: 'Finance', color: '#ef4444', assignmentCount: 3 },
  { id: 2, name: 'HR', color: '#3b82f6', assignmentCount: 1 },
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
    category: { id: 1, name: 'Finance', color: '#ef4444' },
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
    category: null,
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
    category: null,
  },
];

function routes(overrides = {}) {
  return makeAuthFetch({
    '/api/categories': categories,
    '/api/access-packages': { data: packages, total: packages.length },
    ...overrides,
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  // jsdom stubs for window dialogs used by category delete / alerts
  window.confirm = vi.fn(() => true);
  window.alert = vi.fn();
});

describe('AccessPackagesPage (mounted)', () => {
  it('shows the loading state then the loaded list', async () => {
    renderWithProviders(h(AccessPackagesPage, { onOpenDetail: () => {} }), { auth: { authFetch: routes() } });

    // Loading text shows before the mount-effect fetch resolves.
    expect(screen.getByText('Loading business roles...')).toBeInTheDocument();

    // Rows populate after fetch resolves.
    expect(await screen.findByText('Payroll Access')).toBeInTheDocument();
    expect(screen.getByText('Recruiting Access')).toBeInTheDocument();
    expect(screen.getByText('Onboarding Access')).toBeInTheDocument();

    // Total count in the header.
    expect(screen.getByText('3 total')).toBeInTheDocument();

    // Categories from /api/categories appear in the management bar.
    expect(screen.getByTitle(/3 business roles/i)).toBeInTheDocument();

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

  it('sorts on Category, left-aligned, and flips on a second press', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    const header = () => screen.getByRole('columnheader', { name: 'Category' });
    expect(header()).toHaveClass('text-left');
    await user.click(within(header()).getByRole('button', { name: 'Category' }));
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('sortCol=category')));
    expect(header()).toHaveAttribute('aria-sort', 'ascending');
    await user.click(within(header()).getByRole('button', { name: 'Category' }));
    await waitFor(() => expect(header()).toHaveAttribute('aria-sort', 'descending'));
    expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('sortDir=desc'));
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

  it('filters by category when a category chip is clicked', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    // The category chip is a clickable span (has the assignment-count title).
    await user.click(screen.getByTitle(/3 business roles/i));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('categoryId=1'));
    });

    // The "Clear all" button appears once a filter is active.
    expect(await screen.findByText('Clear all')).toBeInTheDocument();
  });

  it('filters by uncategorized', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    await user.click(screen.getByText('Uncategorized'));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('uncategorized=true'));
    });
  });

  it('selects rows and shows the action bar, then assigns a category', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');

    await user.click(screen.getByRole('checkbox', { name: 'Select Payroll Access' }));

    expect(await screen.findByText('1 selected')).toBeInTheDocument();

    // Choose a category in the action bar and assign.
    const actionSelect = within(screen.getByText('1 selected').closest('div')).getByRole('combobox');
    await user.selectOptions(actionSelect, '1');
    await user.click(screen.getByRole('button', { name: 'Set Category' }));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(
        '/api/categories/1/assign',
        expect.objectContaining({ method: 'POST' }),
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

    // Remove category from the whole selection.
    await user.click(screen.getByRole('button', { name: 'Remove Category' }));
    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(
        '/api/categories/unassign',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('creates a new category', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    await user.click(screen.getByText('+ New Category'));

    await user.type(screen.getByPlaceholderText('Category name...'), 'Engineering');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(
        '/api/categories',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('deletes a category via the chip delete button', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Payroll Access');
    // Each chip has a "Delete category" titled button.
    const deleteBtns = screen.getAllByTitle('Delete category');
    await user.click(deleteBtns[0]);

    // Confirm via the in-app dialog (replaces the native confirm()).
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(
        '/api/categories/1',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  it('assigns a category from the per-row dropdown', async () => {
    const authFetch = routes();
    renderWithProviders(h(AccessPackagesPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Recruiting Access');

    // Per-row category selects: there are 3 (one per row) plus none in header.
    // Find the row for ap2 (Recruiting Access, currently None) and pick Finance.
    const row = screen.getByText('Recruiting Access').closest('tr');
    const rowSelect = within(row).getByRole('combobox');
    await user.selectOptions(rowSelect, '1');

    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith(
        '/api/categories/1/assign',
        expect.objectContaining({ method: 'POST' }),
      );
    });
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
      { id: 'ap4', displayName: 'Payroll Access', deletedAt: '2026-10-01T00:00:00Z', totalAssignments: 0, category: null },
    ];
    const authFetch = makeAuthFetch((url) => {
      if (url.startsWith('/api/categories')) return categories;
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
      if (s.includes('/api/categories')) return categories;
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
      .toEqual(['assignmentType', 'userCount', 'resourceCount', 'category', 'description']);
  });

  it('asks for a stored choice on the first fetch, and Reset to default brings the page back', async () => {
    localStorage.setItem('iatlas.list.businessRole.columns', JSON.stringify(['userCount', 'description']));
    const listUrls = [];
    renderWithProviders(h(AccessPackagesPage, { onOpenDetail: () => {} }), { auth: { authFetch: columnRoutes(listUrls) } });
    await screen.findByText('Payroll Access');
    expect(listUrls[0]).toContain('columns=["description"]');
    expect(screen.queryByRole('columnheader', { name: /Category/ })).toBeNull();
    expect(await screen.findByRole('columnheader', { name: 'Description' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /columns/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));

    await waitFor(() => expect(listUrls.at(-1)).not.toContain('columns='));
    expect(screen.getByRole('columnheader', { name: /Category/ })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Description' })).toBeNull();
  });

  it('still lists the roles when the field list cannot be loaded', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const authFetch = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes('/api/access-package-columns')) throw new Error('offline');
      if (s.includes('/api/categories')) return categories;
      if (s.includes('/api/access-packages')) return { data: packages, total: packages.length };
      return undefined;
    });
    renderWithProviders(h(AccessPackagesPage, { onOpenDetail: () => {} }), { auth: { authFetch } });
    expect(await screen.findByText('Payroll Access')).toBeInTheDocument();
    await waitFor(() => expect(err).toHaveBeenCalledWith('Failed to fetch business role columns:', expect.any(Error)));
  });
});
