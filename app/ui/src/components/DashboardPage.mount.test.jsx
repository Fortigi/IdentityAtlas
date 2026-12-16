// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import DashboardPage from './DashboardPage';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, userEvent } from '@ui/test-utils/renderWithProviders';

const fullStats = {
  hasData: true,
  systems: 3,
  principals: 1200,
  resources: 450,
  businessRoles: 12,
  identities: 1100,
  contexts: 8,
  assignments: 5400,
  relationships: 320,
  identityMembers: 1300,
  syncLogEntries: 42,
  lastSyncAt: '2026-06-01T10:00:00Z',
  activeClassifiers: 1,
  llmConfigured: true,
  riskScores: 900,
  certifications: 5,
  enabledCrawlers: 2,
  runningJobs: 1,
};

const version = { version: '5.3.20260419.1430' };

function routes(overrides = {}) {
  return makeAuthFetch({
    '/api/admin/dashboard-stats': fullStats,
    '/api/version': version,
    ...overrides,
  });
}

describe('DashboardPage (mounted)', () => {
  it('renders stat cards and feature status after load', async () => {
    const onNavigate = vi.fn();
    renderWithProviders(h(DashboardPage, { onNavigate }), { auth: { authFetch: routes() }, features: { riskScoring: true } });

    // Stat grid populates only after the dashboard-stats fetch resolves.
    // "Business Roles" and "Identity Members" are unique to the stat cards
    // (the BrainGraph SVG uses the shorter "Roles" / "ID Members" labels).
    expect(await screen.findByText('Business Roles')).toBeInTheDocument();
    expect(screen.getByText('Identity Members')).toBeInTheDocument();
    expect(screen.getByText('Loaded data')).toBeInTheDocument();

    // Feature status row (hasData true).
    expect(screen.getByText('Risk Scoring')).toBeInTheDocument();
    expect(screen.getByText('Certifications')).toBeInTheDocument();
    expect(screen.getByText('Crawlers')).toBeInTheDocument();

    // Version card rendered from /api/version.
    expect(screen.getByText('v5.3.20260419.1430')).toBeInTheDocument();
  });

  // Risk scoring is experimental: while its flag is off the dashboard says nothing
  // about it — even when the stats still carry risk numbers, the card is not drawn.
  it('draws no Risk Scoring card while risk scoring is off', async () => {
    renderWithProviders(h(DashboardPage), { auth: { authFetch: routes() }, features: { riskScoring: false } });
    expect(await screen.findByText('Certifications')).toBeInTheDocument();
    expect(screen.getByText('Crawlers')).toBeInTheDocument();
    expect(screen.queryByText('Risk Scoring')).toBeNull();
    expect(screen.queryByText(/entities scored/)).toBeNull();
  });

  it('the Risk Scoring card opens Admin → Risk Scoring and reports the scored count while on', async () => {
    const onNavigate = vi.fn();
    renderWithProviders(h(DashboardPage, { onNavigate }), { auth: { authFetch: routes() }, features: { riskScoring: true } });
    expect(await screen.findByText('900 entities scored')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Risk Scoring'));
    expect(onNavigate).toHaveBeenCalledWith('admin?sub=risk-scoring');
  });

  it('flattens stat cards to the standard surface — no gradient overuse (#756)', async () => {
    renderWithProviders(h(DashboardPage), { auth: { authFetch: routes() } });

    // A clickable, populated card (Business Roles, value 12) and a
    // non-clickable populated card (Assignments) are the two states that used
    // to carry `bg-gradient-to-br`. Both must now use the flat standard surface.
    const clickable = (await screen.findByText('Business Roles')).closest('.rounded-xl');
    // "Assignments" also labels an SVG brain-graph node; take the stat-card one.
    const plain = screen.getAllByText('Assignments').find(el => !el.closest('svg')).closest('.rounded-xl');
    for (const card of [clickable, plain]) {
      expect(card).toBeTruthy();
      expect(card.className).not.toContain('bg-gradient');
      expect(card.className).toContain('bg-white');
      expect(card.className).toContain('dark:bg-gray-800');
    }
  });

  it('links the marketing website from the Resources card', async () => {
    renderWithProviders(h(DashboardPage), { auth: { authFetch: routes() } });
    const link = await screen.findByRole('link', { name: /Website/i });
    expect(link).toHaveAttribute('href', 'https://identityatlas.io');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('links Contribute and Report-an-issue to the version-matched docs pages', async () => {
    // version 5.3.20260419.1430 is an edge build (8-digit 3rd segment) → /edge/ docs alias.
    renderWithProviders(h(DashboardPage), { auth: { authFetch: routes() } });

    const contribute = await screen.findByRole('link', { name: /Contribute/i });
    expect(contribute).toHaveAttribute(
      'href',
      'https://docs.identityatlas.io/edge/contributing/contribute/',
    );

    const report = screen.getByRole('link', { name: /Report an issue or feature request/i });
    expect(report).toHaveAttribute(
      'href',
      'https://docs.identityatlas.io/edge/contributing/report-an-issue/',
    );

    // The support email was intentionally removed from the dashboard — support
    // now routes through the report-an-issue guide (which covers SLAs), not a
    // mailto on the solution home page.
    expect(screen.queryByText(/support@identityatlas\.io/i)).toBeNull();
  });

  it('navigates when a populated stat card is clicked', async () => {
    const onNavigate = vi.fn();
    renderWithProviders(h(DashboardPage, { onNavigate }), { auth: { authFetch: routes() } });
    const user = userEvent.setup();

    // "Business Roles" is unique to the stat card; click its label — the
    // onClick handler lives on the enclosing card div.
    await user.click(await screen.findByText('Business Roles'));
    expect(onNavigate).toHaveBeenCalledWith('access-packages');

    await user.click(screen.getByText(/sync log entries/i));
    expect(onNavigate).toHaveBeenCalledWith('sync-log');

    // "Principals" appears on both the stat card and the SVG brain-graph node;
    // click the stat-card one (not inside the <svg>) — it routes to the tab.
    const principals = screen.getAllByText('Principals').find(el => !el.closest('svg'));
    await user.click(principals);
    expect(onNavigate).toHaveBeenCalledWith('principals');
  });

  it('shows the no-data onboarding CTA when the database is empty', async () => {
    const onNavigate = vi.fn();
    renderWithProviders(h(DashboardPage, { onNavigate }), {
      auth: { authFetch: routes({ '/api/admin/dashboard-stats': { hasData: false } }) },
    });
    const user = userEvent.setup();

    expect(await screen.findByText(/No data loaded yet/i)).toBeInTheDocument();
    await user.click(screen.getByText(/Configure a crawler/i));
    expect(onNavigate).toHaveBeenCalledWith('admin');
  });

  it('shows a load error (not the empty state) when stats fetch fails', async () => {
    renderWithProviders(h(DashboardPage), {
      auth: {
        authFetch: routes({
          '/api/admin/dashboard-stats': jsonResponse({ error: 'boom' }, { ok: false, status: 500 }),
        }),
      },
    });

    expect(await screen.findByText(/Couldn.t load the dashboard/i)).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
    // The onboarding CTA must NOT appear on a load error.
    expect(screen.queryByText(/No data loaded yet/i)).not.toBeInTheDocument();
  });

  it('retries the stats fetch when the Retry button is clicked', async () => {
    // First stats call fails; after Retry it succeeds — the error UI gives way
    // to the populated dashboard.
    let statsCalls = 0;
    const authFetch = vi.fn((url) => {
      if (url.startsWith('/api/admin/dashboard-stats')) {
        statsCalls += 1;
        return Promise.resolve(
          statsCalls === 1 ? jsonResponse({ error: 'boom' }, { ok: false, status: 500 }) : jsonResponse(fullStats),
        );
      }
      if (url.startsWith('/api/version')) return Promise.resolve(jsonResponse(version));
      return Promise.resolve(jsonResponse({}));
    });
    renderWithProviders(h(DashboardPage), { auth: { authFetch } });
    const user = userEvent.setup();

    await user.click(await screen.findByText('Retry'));

    expect(await screen.findByText('Business Roles')).toBeInTheDocument();
    expect(statsCalls).toBe(2);
  });

  it('switches to the Trends tab and loads the timeseries snapshot', async () => {
    const timeseries = {
      data: [
        { date: '2026-05-01', principals: 1000, resources: 400, assignments: 5000, governedAssignments: 2500 },
        { date: '2026-06-01', principals: 1200, resources: 450, assignments: 5400, governedAssignments: 2700 },
      ],
    };
    const authFetch = routes({ '/api/admin/dashboard-timeseries': timeseries });
    renderWithProviders(h(DashboardPage), { auth: { authFetch } });
    const user = userEvent.setup();

    // Wait for the overview to settle, then switch tabs.
    await screen.findByText('Business Roles');
    await user.click(screen.getByRole('tab', { name: 'Trends' }));

    // The lazy DashboardTrendsTab mounts and fetches the snapshot endpoint.
    expect(await screen.findByText(/Governed assignments — % of total/i)).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/dashboard-timeseries'));
  });

  // With the access graph on, the overview is drawn as the access graph draws a
  // detail page: the same cards (buttons named by label and second line), the
  // same captions, and a card opens its list page. Off, the brain graph stays.
  describe('the overview drawing', () => {
    it('uses the access graph cards when the accessGraph flag is on', async () => {
      const onNavigate = vi.fn();
      renderWithProviders(h(DashboardPage, { onNavigate }), { auth: { authFetch: routes() }, features: { accessGraph: true } });
      const accounts = await screen.findByRole('button', { name: 'Principals, 1.2k' });
      expect(screen.getByRole('button', { name: 'Identities, 1.1k' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Business Roles, 12' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Resources, 450' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Contexts, 8' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Systems, 3' })).toBeInTheDocument();
      expect(screen.getByText('WHO ENDS UP WITH IT')).toBeInTheDocument();
      expect(screen.getByText('WHAT IT GIVES · WHERE IT BELONGS')).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Zoom' })).toBeInTheDocument();
      // The centre card is drawn dark, as the focus of an access graph is.
      expect(accounts.className).toMatch(/\bbg-gray-900\b/);
      // No brain graph alongside it.
      expect(screen.queryByText('ID Members')).not.toBeInTheDocument();

      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Business Roles, 12' }));
      expect(onNavigate).toHaveBeenLastCalledWith('access-packages');
      await user.click(screen.getByRole('button', { name: 'Identities, 1.1k' }));
      expect(onNavigate).toHaveBeenLastCalledWith('identities');
      await user.click(screen.getByRole('button', { name: 'Systems, 3' }));
      expect(onNavigate).toHaveBeenLastCalledWith('systems');
    });

    it('hovering a card names the relations on its way to the centre', async () => {
      renderWithProviders(h(DashboardPage, { onNavigate: vi.fn() }), { auth: { authFetch: routes() }, features: { accessGraph: true } });
      const resources = await screen.findByRole('button', { name: 'Resources, 450' });
      expect(screen.queryByText('Contains')).not.toBeInTheDocument();
      await userEvent.setup().hover(resources);
      expect(screen.getByText('Direct')).toBeInTheDocument();
      expect(screen.getByText('Contains')).toBeInTheDocument();
      expect(screen.getByText('Governed')).toBeInTheDocument();
      expect(screen.queryByText('In context')).not.toBeInTheDocument();
    });

    it('keeps the brain graph while the flag is off', async () => {
      renderWithProviders(h(DashboardPage, { onNavigate: vi.fn() }), { auth: { authFetch: routes() }, features: { accessGraph: false } });
      expect(await screen.findByText('ID Members')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Principals, 1.2k' })).not.toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Zoom' })).not.toBeInTheDocument();
    });
  });
});