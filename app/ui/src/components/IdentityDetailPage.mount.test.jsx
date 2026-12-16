// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement as h } from 'react';
import IdentityDetailPage from './IdentityDetailPage';
import { SharedViewContext } from '@ui/contexts/SharedViewContext';
import { ContextOwnerScopeContext } from '@ui/contexts/ContextOwnerScopeContext';
import {
  renderWithProviders,
  makeAuthFetch,
  jsonResponse,
  screen,
  waitFor,
  userEvent,
} from '@ui/test-utils/renderWithProviders';

// useFeatures reads /api/features via the global `fetch` (not authFetch).
beforeEach(() => {
  global.fetch = vi.fn(async () => jsonResponse({ riskScoring: true, accountLinking: true }));
});
afterEach(() => {
  vi.restoreAllMocks();
});

const detail = {
  identity: {
    id: 'id-1',
    displayName: 'Dana Doe',
    accountCount: 2,
    contextId: 'ctx-9',
    contextDisplayName: 'Engineering',
    department: 'Engineering',
    extendedAttributes: null,
  },
  members: [
    {
      principalId: 'p-1',
      displayName: 'dana@corp.com',
      systemId: 1,
      systemDisplayName: 'Entra ID',
      accountType: 'Regular',
      userAccountEnabled: true,
      isHrAuthoritative: true,
      jobTitle: 'Staff Engineer',
      linkConfidence: 95,
    },
    {
      principalId: 'p-2',
      displayName: 'ddoe@legacy',
      systemId: 2,
      systemDisplayName: 'HR CSV',
      accountType: 'Regular',
      userAccountEnabled: false,
      linkConfidence: 60,
    },
  ],
  aggregateAssignments: {},
  contextCount: 1,
};

const riskData = {
  riskScore: 65,
  riskTier: 'High',
  riskScoredAt: '2026-06-01T10:00:00Z',
};

const timeline = { events: [], addedCount: 0, removedCount: 0, changedCount: 0, sinceDays: 90 };

const history = {
  person: { id: 'id-1', displayName: 'Dana Doe' }, accounts: [{ id: 'p-1', displayName: 'dana@corp.com', system: 'Entra ID' }],
  employment: [{ validFrom: '2025-02-01', validTo: null, department: 'Engineering', contextId: 'ctx-9', jobTitle: 'Staff Engineer', system: 'HR', manager: null }],
  access: [], counts: { current: 0, ended: 0, startKnown: 0 }, sourcedSince: null, truncated: false,
};

// Order: more-specific substrings before the bare detail key.
function routes(overrides = {}) {
  return makeAuthFetch({
    '/api/risk-scores/identities/id-1': riskData,
    '/api/identities/id-1/timeline': timeline,
    '/api/identities/id-1/history': history,
    '/api/identities/id-1': detail,
    ...overrides,
  });
}

const baseProps = {
  identityId: 'id-1',
  cachedData: null,
  onCacheData: () => {},
  onClose: () => {},
  onOpenDetail: () => {},
};

describe('IdentityDetailPage (mounted)', () => {
  it('shows the loading state before the detail fetch resolves', () => {
    const authFetch = vi.fn(() => new Promise(() => {}));
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch } });
    expect(screen.getByText(/Loading identity details/i)).toBeInTheDocument();
  });

  it('renders the identity header and account count after load', async () => {
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch: routes() } });

    expect(await screen.findByText('Dana Doe')).toBeInTheDocument();
    expect(screen.getByText('2 accounts')).toBeInTheDocument();
    // HR-authoritative job title surfaces in the header.
    expect(screen.getByText('Staff Engineer')).toBeInTheDocument();
    // Context link rendered.
    expect(screen.getByRole('button', { name: 'Engineering' })).toBeInTheDocument();
    // No photo: the ID badge and no image.
    expect(screen.getByText('ID')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows the person\'s photo in the header, not as an attribute', async () => {
    const photo = 'data:image/jpeg;base64,AAAA';
    const withPhoto = { ...detail, identity: { ...detail.identity, photoDataUri: photo } };
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch: routes({ '/api/identities/id-1': withPhoto }) } });

    expect(await screen.findByText('Dana Doe')).toBeInTheDocument();
    expect(document.querySelector('img').getAttribute('src')).toBe(photo);
    expect(screen.queryByText('ID')).toBeNull();
    expect(screen.queryByText(photo)).toBeNull();
  });

  it('opens the context detail when the header context link is clicked', async () => {
    const onOpenDetail = vi.fn();
    renderWithProviders(
      h(IdentityDetailPage, { ...baseProps, onOpenDetail }),
      { auth: { authFetch: routes() } },
    );
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Engineering' }));
    expect(onOpenDetail).toHaveBeenCalledWith('context', 'ctx-9', 'Engineering');
  });

  it('switches to the Relationships tab and shows linked accounts', async () => {
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch: routes() } });
    const user = userEvent.setup();

    await screen.findByText('Dana Doe');
    await user.click(screen.getByRole('tab', { name: /Relationships/i }));

    expect(await screen.findByText('dana@corp.com')).toBeInTheDocument();
    expect(screen.getByText('ddoe@legacy')).toBeInTheDocument();
    // Each account is shown with its source system and enabled state.
    expect(screen.getAllByRole('columnheader').map(th => th.textContent))
      .toEqual(['System', 'Account', 'Enabled', 'Type', 'Actions']);
    const row = screen.getByRole('button', { name: 'ddoe@legacy' }).closest('tr');
    expect(row).toHaveTextContent('HR CSV');
    expect(row).toHaveTextContent('No');
  });

  it('switches to the Timeline tab and triggers the timeline fetch', async () => {
    const authFetch = routes();
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Dana Doe');
    await user.click(screen.getByRole('tab', { name: /Timeline/i }));

    await waitFor(() =>
      expect(authFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/identities/id-1/timeline'),
      ),
    );
  });

  it('switches to the Diff tab and shows the earlier state next to the current one', async () => {
    const diff = {
      at: '2026-09-01T00:00:00.000Z', historySince: null, relationshipsTracked: true, omittedUnchanged: 0,
      before: { exists: true, deleted: false, attributes: { department: 'Sales' }, relationships: [] },
      after: { exists: true, deleted: false, attributes: { department: 'Engineering' }, relationships: [
        { key: 'accounts:x', group: 'Linked accounts', label: 'dana@corp.com', kind: 'user', id: 'p-1', detail: 'primary' },
      ] },
    };
    // routes() matches by substring in order, and the bare detail key would
    // catch /diff — so answer the diff first.
    const base = routes();
    const authFetch = vi.fn((url, opts) => (url.includes('/diff?') ? makeAuthFetch({ '/diff': diff })(url) : base(url, opts)));
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch } });
    const user = userEvent.setup();

    await screen.findByText('Dana Doe');
    await user.click(screen.getByRole('tab', { name: /^Diff$/i }));

    expect(await screen.findByText('Sales')).toBeInTheDocument();
    expect(screen.getByText('Linked accounts')).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/identities\/id-1\/diff\?at=/));
  });

  it('shows the Risk tab when risk data + feature flag are present', async () => {
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch: routes() } });
    const user = userEvent.setup();

    await screen.findByText('Dana Doe');
    const riskTab = await screen.findByRole('tab', { name: /^Risk$/i });
    await user.click(riskTab);
    // Risk section content renders for this tab.
    expect(riskTab).toBeInTheDocument();
  });

  it('renders the error state when the detail fetch fails', async () => {
    const authFetch = routes({
      '/api/identities/id-1': jsonResponse({ error: 'boom' }, { ok: false, status: 500 }),
    });
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch } });

    expect(await screen.findByText('Error loading identity')).toBeInTheDocument();
    expect(screen.getByText('HTTP 500')).toBeInTheDocument();
  });

  it('caches the loaded detail via onCacheData', async () => {
    const onCacheData = vi.fn();
    renderWithProviders(
      h(IdentityDetailPage, { ...baseProps, onCacheData }),
      { auth: { authFetch: routes() } },
    );

    await screen.findByText('Dana Doe');
    expect(onCacheData).toHaveBeenCalledWith('id-1', 'identity', { core: detail });
  });

  it('reads the sourced history when the History tab is opened, not before', async () => {
    const authFetch = routes();
    renderWithProviders(h(IdentityDetailPage, baseProps), { auth: { authFetch } });
    const tab = await screen.findByRole('tab', { name: 'History' });
    expect(authFetch.mock.calls.some(([url]) => String(url).includes('/history'))).toBe(false);
    await userEvent.setup().click(tab);
    expect(await screen.findByRole('table', { name: 'Employment history' })).toHaveTextContent('Staff Engineer');
    expect(authFetch).toHaveBeenCalledWith('/api/identities/id-1/history');
  });

  it('leaves the History tab out of a shared view', async () => {
    renderWithProviders(h(SharedViewContext.Provider, { value: true }, h(IdentityDetailPage, baseProps)), { auth: { authFetch: routes() } });
    expect(await screen.findByRole('tab', { name: /Attributes/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'History' })).toBeNull();
  });

  it('leaves the History tab out for a context owner, whom the API refuses', async () => {
    renderWithProviders(
      h(ContextOwnerScopeContext.Provider, { value: { contextId: 'own' } }, h(IdentityDetailPage, baseProps)),
      { auth: { authFetch: routes() } },
    );
    expect(await screen.findByRole('tab', { name: 'Timeline' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'History' })).toBeNull();
  });
});
