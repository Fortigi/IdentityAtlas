// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement as h } from 'react';
import DashboardPage from './DashboardPage';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, userEvent, within, waitFor } from '@ui/test-utils/renderWithProviders';

const fullStats = {
  hasData: true,
  systems: 3,
  principals: 1200,
  resources: 450,
  businessRoles: 12,
  identities: 1100,
  contexts: 8,
  assignments: 5400,
  governedAssignments: 2700,
  lastSyncAt: '2026-06-01T10:00:00Z',
};

const version = { version: '5.3.20260419.1430' };

const systems = [
  { id: 1, displayName: 'Entra ID', systemType: 'EntraID', principalCount: '900', resourceCount: '400', assignmentCount: '5000', lastSyncDateTime: null },
  { id: 2, displayName: 'Odoo HR', systemType: 'Odoo', principalCount: '0', resourceCount: '0', assignmentCount: '0', lastSyncDateTime: null },
];

const breakdown = {
  resourceKinds: [{ kind: 'Group', count: 300 }, { kind: 'AppRole', count: 150 }],
  accountKinds: [{ kind: 'User', count: 1100 }],
  weekAgo: { identities: 1091, principals: 1200 },
};

const failed = {
  severity: 'error', kind: 'crawler-failed', title: 'Entra ID failed', at: '2026-06-01T02:14:00Z', since: null,
  detail: 'Graph answered 403', target: { page: 'admin?sub=crawlers', permission: 'admin.crawlers' },
};

const emptyGroup = { total: 0, items: [] };
const searchAnswer = {
  q: 'finance',
  people: { total: 1, items: [{ id: 'i1', displayName: 'Ann Finance', jobTitle: 'Controller', department: 'Finance', matchedOn: [] }] },
  accounts: { total: 12, items: [{ id: 'p1', displayName: 'fin-bot', principalType: 'ServicePrincipal', systemName: 'Entra ID', matchedOn: ['mobilePhone'] }] },
  resources: emptyGroup, businessRoles: emptyGroup, contexts: emptyGroup, tags: emptyGroup, reports: emptyGroup, systems: emptyGroup,
  matrices: { total: 1, items: [{ id: 'm1', displayName: 'Finance matrix', filter: { rowType: 'identity', managed: 'gaps' } }] },
  peopleValues: [{ field: 'department', value: 'Finance', count: 84 }],
  accountValues: [],
};

const ROUTES = {
  '/api/admin/dashboard-stats': fullStats,
  '/api/admin/dashboard-attention': { items: [] },
  '/api/admin/dashboard-breakdown': breakdown,
  '/api/systems': systems,
  '/api/version': version,
  '/api/search': searchAnswer,
};

const routes = (overrides = {}) => makeAuthFetch({ ...ROUTES, ...overrides });

function mount(props = {}, { auth = {}, ...opts } = {}) {
  const authFetch = auth.authFetch || routes();
  renderWithProviders(h(DashboardPage, props), { auth: { ...auth, authFetch }, ...opts });
  return authFetch;
}

beforeEach(() => sessionStorage.clear());

describe('DashboardPage — what is loaded', () => {
  it('shows the totals with their weekly change and the governed share', async () => {
    mount();
    expect(await screen.findByText('What is loaded')).toBeInTheDocument();
    const people = screen.getByRole('button', { name: /^People/ });
    expect(within(people).getByText('1.1k')).toBeInTheDocument();
    expect(await within(people).findByText('+9 this week')).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /^Accounts/ })).getByText('no change this week')).toBeInTheDocument();
    expect(screen.getByText('50% of access is governed')).toBeInTheDocument();
  });

  it('opens the list behind a tile, and leaves Assignments (no list) as plain text', async () => {
    const onNavigate = vi.fn();
    mount({ onNavigate });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Business roles/ }));
    expect(onNavigate).toHaveBeenCalledWith('access-packages');
    await user.click(screen.getByRole('button', { name: /^Systems/ }));
    expect(onNavigate).toHaveBeenCalledWith('systems');
    expect(screen.queryByRole('button', { name: /^Assignments/ })).toBeNull();
  });

  it('lists every system biggest first, with totals', async () => {
    const onNavigate = vi.fn();
    mount({ onNavigate });
    const table = await screen.findByRole('table');
    await within(table).findByText('Entra ID');
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Entra ID');
    expect(rows[1]).toHaveTextContent('5.0k');
    expect(rows[1]).toHaveTextContent('Never');
    expect(rows[2]).toHaveTextContent('Odoo HR');
    expect(within(table).getByText('2 systems')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open systems' }));
    expect(onNavigate).toHaveBeenCalledWith('systems');
  });

  it('draws resources and accounts by kind', async () => {
    mount();
    expect(await screen.findByText('Resources by kind')).toBeInTheDocument();
    expect(screen.getByText('App Role')).toBeInTheDocument();
    expect(screen.getByText('Accounts by kind')).toBeInTheDocument();
  });

  it('leaves the by-kind panel out while there are no kinds', async () => {
    mount({}, { auth: { authFetch: routes({ '/api/admin/dashboard-breakdown': { resourceKinds: [], accountKinds: [], weekAgo: null } }) } });
    await screen.findByRole('table');
    expect(screen.queryByText('Resources by kind')).toBeNull();
  });

  it('shows the no-data onboarding CTA when the database is empty', async () => {
    const onNavigate = vi.fn();
    mount({ onNavigate }, { auth: { authFetch: routes({ '/api/admin/dashboard-stats': { hasData: false } }) } });
    await userEvent.click(await screen.findByText(/Configure a crawler/i));
    expect(onNavigate).toHaveBeenCalledWith('admin');
    expect(screen.getByText(/No data loaded yet/i)).toBeInTheDocument();
  });

  it('shows a load error (not the empty state) and retries', async () => {
    let calls = 0;
    const base = routes();
    const authFetch = vi.fn(async (url) => {
      if (url.startsWith('/api/admin/dashboard-stats')) {
        calls += 1;
        return calls === 1 ? jsonResponse({ error: 'boom' }, { ok: false, status: 500 }) : jsonResponse(fullStats);
      }
      return base(url);
    });
    mount({}, { auth: { authFetch } });
    expect(await screen.findByText(/Couldn.t load the dashboard/i)).toBeInTheDocument();
    expect(screen.queryByText(/No data loaded yet/i)).toBeNull();
    await userEvent.click(screen.getByText('Retry'));
    expect(await screen.findByText('What is loaded')).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('switches to Trends from "See how it grows" and back from the tab', async () => {
    const timeseries = { data: [{ date: '2026-06-01', principals: 1200, resources: 450, assignments: 5400, governedAssignments: 2700 }] };
    const authFetch = mount({}, { auth: { authFetch: routes({ '/api/admin/dashboard-timeseries': timeseries }) } });
    const user = userEvent.setup();
    await user.click(await screen.findByText('See how it grows'));
    expect(screen.getByRole('tab', { name: 'Trends' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/Governed assignments — % of total/i)).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/dashboard-timeseries'));
    await user.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(await screen.findByText('What is loaded')).toBeInTheDocument();
  });
});

describe('DashboardPage — needs attention', () => {
  it('shows no marker when nothing needs attention', async () => {
    mount();
    await screen.findByText('What is loaded');
    expect(screen.queryByRole('button', { name: /attention/ })).toBeNull();
  });

  it('opens what failed, with a link into Admin for someone who may open it', async () => {
    const onNavigate = vi.fn();
    mount({ onNavigate }, { auth: { authFetch: routes({ '/api/admin/dashboard-attention': { items: [failed] } }) } });
    const user = userEvent.setup();
    const marker = await screen.findByRole('button', { name: '1 needs attention' });
    expect(marker).toHaveAttribute('aria-expanded', 'false');
    expect(marker.className).toContain('bg-red-50');
    await user.click(marker);
    const dialog = screen.getByRole('dialog', { name: 'Needs attention' });
    expect(within(dialog).getByText('Entra ID failed')).toBeInTheDocument();
    expect(within(dialog).getByText('Graph answered 403')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Open crawlers' }));
    expect(onNavigate).toHaveBeenCalledWith('admin?sub=crawlers');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tells a reader what failed but offers no Admin link they cannot use', async () => {
    mount({}, {
      auth: {
        authFetch: routes({ '/api/admin/dashboard-attention': { items: [{ ...failed, detail: null }] } }),
        hasWildcard: false, permissions: new Set(['data.read']),
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: /needs attention/ }));
    expect(screen.getByText('Entra ID failed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open crawlers' })).toBeNull();
  });

  it('adds the outdated compose file, opens the sync log, and closes on Escape or a click outside', async () => {
    const onNavigate = vi.fn();
    const outdated = { ...version, composeFileOutdated: true, minComposeFileVersion: 4, composeFileVersion: 3 };
    mount({ onNavigate }, { auth: { authFetch: routes({ '/api/version': outdated }) } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: '1 needs attention' }));
    expect(screen.getByText('Your docker-compose file is outdated')).toBeInTheDocument();
    expect(screen.getByText(/curl -O/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: /needs attention/ }));
    await user.click(screen.getByText('What is loaded'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: /needs attention/ }));
    await user.click(screen.getByRole('button', { name: 'Open the sync log' }));
    expect(onNavigate).toHaveBeenCalledWith('sync-log');
  });

  it('marks the count amber when nothing failed, only ran late', async () => {
    const late = { severity: 'warning', kind: 'crawler-late', title: 'X has not run on schedule', at: null, lateMinutes: 30, target: failed.target };
    mount({}, { auth: { authFetch: routes({ '/api/admin/dashboard-attention': { items: [late, late] } }) } });
    const marker = await screen.findByRole('button', { name: '2 need attention' });
    expect(marker.className).toContain('bg-amber-50');
  });
});

describe('DashboardPage — search anything', () => {
  async function search(term = 'finance', props = {}, opts = {}) {
    const authFetch = mount(props, opts);
    const user = userEvent.setup();
    const box = await screen.findByRole('combobox', { name: 'Search anything' });
    await user.type(box, term);
    return { user, box, authFetch };
  }

  it('looks up the term after a pause and shows the results grouped by kind', async () => {
    const { authFetch, box } = await search();
    expect(await screen.findByText('Ann Finance')).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith('/api/search?q=finance');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('84 people where department is Finance')).toBeInTheDocument();
    expect(screen.getByText('Found on mobile phone')).toBeInTheDocument();
    expect(screen.getByText('Saved matrices')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('14 results');
  });

  it('opens a person in a detail tab and closes the results', async () => {
    const onOpenDetail = vi.fn();
    const { user } = await search('finance', { onOpenDetail });
    await user.click(await screen.findByText('Ann Finance'));
    expect(onOpenDetail).toHaveBeenCalledWith('identity', 'i1', 'Ann Finance');
    expect(screen.queryByText('Saved matrices')).toBeNull();
  });

  it('opens the people list filtered on an attribute value', async () => {
    const onNavigate = vi.fn();
    const { user } = await search('finance', { onNavigate });
    await user.click(await screen.findByText('84 people where department is Finance'));
    expect(onNavigate).toHaveBeenCalledWith('identities');
    expect(JSON.parse(sessionStorage.getItem('iatlas.list.identity.filters'))).toEqual([{ field: 'department', value: 'Finance' }]);
    expect(JSON.parse(sessionStorage.getItem('iatlas.list.identity.search'))).toBe('');
  });

  it('opens the accounts list with the same search on every attribute from "Show all"', async () => {
    const onNavigate = vi.fn();
    const { user } = await search('finance', { onNavigate });
    await user.click(await screen.findByRole('button', { name: 'Show all 12' }));
    expect(onNavigate).toHaveBeenCalledWith('principals');
    expect(JSON.parse(sessionStorage.getItem('iatlas.list.user.search'))).toBe('finance');
    expect(JSON.parse(sessionStorage.getItem('iatlas.list.user.extendedSearch'))).toBe(true);
  });

  it('opens a saved matrix', async () => {
    const onOpenMatrix = vi.fn();
    const { user } = await search('finance', { onOpenMatrix });
    await user.click(await screen.findByText('Finance matrix'));
    expect(onOpenMatrix).toHaveBeenCalledWith({ id: 'm1', filter: { rowType: 'identity', managed: 'gaps' } });
  });

  it('closes on Escape and opens the first result on Enter', async () => {
    const onNavigate = vi.fn();
    const { user, box } = await search('finance', { onNavigate });
    await screen.findByText('Ann Finance');
    await user.keyboard('{Escape}');
    expect(box).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{Enter}');
    expect(onNavigate).toHaveBeenCalledWith('identities');
  });

  it('closes the results on a click outside and reopens them on focus', async () => {
    const { user, box } = await search();
    await screen.findByText('Ann Finance');
    await user.click(screen.getByText('What is loaded'));
    expect(screen.queryByText('Ann Finance')).toBeNull();
    await user.click(box);
    expect(screen.getByText('Ann Finance')).toBeInTheDocument();
  });

  it('does not search a single character', async () => {
    const { authFetch } = await search('f');
    await new Promise(r => setTimeout(r, 350));
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/search'));
  });

  it('says so when nothing is found', async () => {
    const nothing = { ...searchAnswer, q: 'zzz', people: emptyGroup, accounts: emptyGroup, matrices: emptyGroup, peopleValues: [] };
    await search('zzz', {}, { auth: { authFetch: routes({ '/api/search': nothing }) } });
    expect(await screen.findByText('Nothing found for “zzz”.')).toBeInTheDocument();
  });

  it('reports a failed search', async () => {
    await search('finance', {}, { auth: { authFetch: routes({ '/api/search': jsonResponse({ error: 'x' }, { ok: false, status: 500 }) }) } });
    expect(await screen.findByText('Search failed. Try again in a moment.')).toBeInTheDocument();
  });

  it('is not offered to a role without read access', async () => {
    mount({}, { auth: { hasWildcard: false, permissions: new Set(['admin.crawlers']) } });
    await screen.findByText('What is loaded');
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

describe('DashboardPage — find out more', () => {
  it('links the website, GitHub and the version-matched docs', async () => {
    mount();
    expect(await screen.findByRole('link', { name: /^Website/ })).toHaveAttribute('href', 'https://identityatlas.io');
    // 5.3.20260419.1430 is an edge build → the /edge docs alias and main's changelog.
    expect(screen.getByRole('link', { name: /^Documentation/ })).toHaveAttribute('href', 'https://docs.identityatlas.io/edge');
    expect(screen.getByRole('link', { name: /^Report an issue/ })).toHaveAttribute('href', 'https://docs.identityatlas.io/edge/contributing/report-an-issue/');
    expect(screen.getByRole('link', { name: 'Contribute' })).toHaveAttribute('href', 'https://docs.identityatlas.io/edge/contributing/contribute/');
    expect(screen.getByRole('link', { name: 'What is new' })).toHaveAttribute('href', 'https://github.com/Fortigi/IdentityAtlas/blob/main/CHANGES.md');
    expect(screen.getByText('v5.3.20260419.1430')).toBeInTheDocument();
    for (const link of screen.getAllByRole('link')) expect(link).toHaveAttribute('target', '_blank');
  });

  it("links a release's own changelog", async () => {
    mount({}, { auth: { authFetch: routes({ '/api/version': { version: '6.2.1.0' } }) } });
    await waitFor(() => expect(screen.getByRole('link', { name: 'What is new' }))
      .toHaveAttribute('href', 'https://github.com/Fortigi/IdentityAtlas/blob/v6.2.1/CHANGES.md'));
  });

  it('says the version is unknown when /api/version does not answer', async () => {
    mount({}, { auth: { authFetch: routes({ '/api/version': jsonResponse({}, { ok: false, status: 500 }) }) } });
    expect(await screen.findByText('unknown')).toBeInTheDocument();
  });
});
