// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement as h, useState } from 'react';
import ContextDetailPage from './ContextDetailPage';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, fireEvent, waitFor, userEvent, within } from '@ui/test-utils/renderWithProviders';

// useFeatures uses the global `fetch` (not authFetch) to hit /api/features.
// Stub it so the riskScoring flag is available and predictable.
beforeEach(() => { global.fetch = vi.fn(async () => jsonResponse({ riskScoring: true, accountLinking: true })); });
afterEach(() => { vi.restoreAllMocks(); });

// A loaded "generated" context with a couple of members + a sub-context.
const generatedDetail = {
  attributes: {
    id: 'ctx-1', variant: 'generated', targetType: 'Identity', contextType: 'Cluster',
    displayName: 'Engineering Cluster', description: 'A generated cluster of engineers.',
    scopeSystemName: 'EntraID', sourceAlgorithmName: 'kmeans', sourceAlgorithmDisplayName: 'K-Means Clustering',
    directMemberCount: 2, totalMemberCount: 5,
    department: 'Engineering', confidence: 0.92, // surface under More details
  },
  subContexts: [{ id: 'ctx-child', displayName: 'Backend Squad', memberCount: 3 }],
};

const members = {
  total: 2,
  data: [
    { id: 'm-1', displayName: 'Alice Engineer', email: 'alice@example.com', jobTitle: 'Staff Engineer', principalType: 'User', accountEnabled: true, addedBy: 'algorithm' },
    { id: 'm-2', displayName: 'Bob Builder', email: 'bob@example.com', jobTitle: 'Engineer', principalType: 'User', accountEnabled: false, addedBy: 'analyst' },
  ],
};

const timeline = { events: [], addedCount: 0, removedCount: 0, changedCount: 0, sinceDays: 90 };

const riskData = {
  riskScore: 70, riskTier: 'High', riskScoredAt: '2026-06-01T10:00:00Z',
  riskDirectScore: 30, riskMembershipScore: 20, riskStructuralScore: 10, riskPropagatedScore: 10,
};

// Order matters: more-specific substrings (/members, /timeline) before the
// bare /api/contexts/ctx-1 detail key.
function routes(overrides = {}) {
  return makeAuthFetch({
    '/api/risk-scores/contexts/ctx-1': riskData,
    '/api/contexts/ctx-1/members': members,
    '/api/contexts/ctx-1/timeline': timeline,
    '/api/contexts/ctx-1': generatedDetail,
    ...overrides,
  });
}

const baseProps = {
  contextId: 'ctx-1',
  cachedData: null,
  onCacheData: () => {},
  onClose: () => {},
  onOpenDetail: () => {},
};

// Opens the header's ⋯ menu and returns the item named `name` (or null).
async function menuItem(user, name) {
  await user.click(await screen.findByRole('button', { name: 'More actions' }));
  return screen.queryByRole('menuitem', { name });
}

const PEOPLE_EMPTY = { data: [], total: 0, counts: { current: 0, former: 0, all: 0, decide: 0 }, linkedResources: 0 };

describe('ContextDetailPage — no owner chip; who answers for it is the Accountable', () => {
  // Both cases come from real data shapes: owners that resolve, and owners that
  // are employee numbers no principal is keyed on.
  const unitWithOwner = (owner, roles = []) => makeAuthFetch({
    '/api/contexts/ctx-1/people': PEOPLE_EMPTY,
    '/api/contexts/ctx-1/roles': roles,
    '/api/risk-scores/contexts/ctx-1': riskData,
    '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, contextCategory: 'OrganizationalUnit', targetType: 'Principal', ...owner } },
  });

  it('shows no "Owner:" chip for a resolved owner: the Accountable carries the name', async () => {
    const authFetch = unitWithOwner({ ownerUserId: 'IIQ-4711', ownerPrincipalId: 'p-owner', ownerDisplayName: 'Leo Example' },
      [{ id: 'r1', role: 'Accountable', principalId: 'p-owner', identityId: null, displayName: 'Leo Example', addedBy: 'sync' }]);
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    expect(await screen.findByRole('button', { name: 'Leo Example' })).toBeInTheDocument();
    expect(screen.queryByText(/Owner:/)).toBeNull();
    expect(screen.queryByTitle('Owner id: IIQ-4711')).toBeNull();
    expect(screen.queryByTestId('unmatched-owner')).toBeNull();
  });

  it('says the source names an owner nobody matches, while no Accountable is set', async () => {
    const authFetch = unitWithOwner({ ownerUserId: '10000737', ownerPrincipalId: null, ownerDisplayName: null });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    expect(await screen.findByTestId('unmatched-owner')).toHaveTextContent('The source names “10000737” as the owner; no account found.');
    expect(screen.queryByText(/Owner:/)).toBeNull();
  });
});

describe('ContextDetailPage — a catalog of business roles', () => {
  const catalog = {
    attributes: {
      id: 'ctx-1', variant: 'synced', targetType: 'Resource', contextType: 'AccessPackageCatalog', contextCategory: 'Catalog',
      displayName: 'Finance catalog', scopeSystemName: 'EntraID', directMemberCount: 1, totalMemberCount: 1,
    },
    subContexts: [],
  };
  const roles = [
    { id: 'r1', role: 'Accountable', principalId: 'p-own', identityId: null, displayName: 'Olga Owner', addedBy: 'sync' },
    { id: 'r2', role: 'Responsible', principalId: 'p-mgr', identityId: null, displayName: 'Max Manager', addedBy: 'sync' },
  ];

  it('names its owner and the people responsible for it, and lists its roles as members', async () => {
    const authFetch = makeAuthFetch({
      '/api/contexts/ctx-1/roles': roles,
      '/api/contexts/ctx-1/members': { total: 1, data: [{ id: 'br-1', displayName: 'Finance Approver', resourceType: 'BusinessRole', addedBy: 'sync' }] },
      '/api/contexts/ctx-1/timeline': timeline,
      '/api/risk-scores/contexts/ctx-1': riskData,
      '/api/contexts/ctx-1': catalog,
    });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    expect(await screen.findByRole('button', { name: 'Olga Owner' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Max Manager' })).toBeInTheDocument();
    expect(screen.getAllByText('Owner').length).toBeGreaterThan(0);
    expect(await screen.findByText('Finance Approver')).toBeInTheDocument();
    // The generic page: no unit profile, so no people overview and no role suggestions.
    const asked = authFetch.mock.calls.map(([u]) => String(u));
    expect(asked.some(u => u.includes('/people'))).toBe(false);
    expect(asked.some(u => u.includes('/roles/suggestions'))).toBe(false);
  });
});

describe('ContextDetailPage — the template in the header', () => {
  it('shows no classification badges and asks a context without a template for no roles', async () => {
    const authFetch = routes();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    await screen.findByText('Engineering Cluster');
    for (const badge of ['Other', 'Identity', 'Generated', 'CLUSTER']) expect(screen.queryByText(badge)).toBeNull();
    expect(screen.queryByText('People')).toBeNull();
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/roles'));
  });

  it('keeps the generic page for a tag or segment: no profile, no variants, no workflows', async () => {
    for (const contextCategory of ['Tag', 'Segment']) {
      const authFetch = routes({ '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, contextCategory } } });
      const { unmount } = renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
      expect(await screen.findByText('Engineering Cluster')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: /^About this/ })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Actions' })).toBeNull();
      expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/relationships'));
      unmount();
    }
  });

  it('gives an application its sections: Download report, its resources, Details (What we know while organisation knowledge is on) — no Actions grid', async () => {
    const authFetch = makeAuthFetch({
      '/api/contexts/ctx-1/people': PEOPLE_EMPTY,
      '/api/contexts/ctx-1/members': { total: 1, data: [{ id: 'r-1', displayName: 'SG-Ledger', resourceType: 'Group' }] },
      '/api/risk-scores/contexts/ctx-1': riskData,
      '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, contextCategory: 'LogicalApplication', targetType: 'Resource' } },
    });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    expect(await screen.findByRole('button', { name: 'Download report' })).toBeInTheDocument();
    // The section can render before its member list arrives: wait for the row, not just the region.
    const resources = await screen.findByRole('region', { name: 'Resources' });
    await waitFor(() => expect(resources).toHaveTextContent('SG-Ledger'));
    expect(screen.getByRole('region', { name: 'Details' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'What we know' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Actions' })).toBeNull();
    // An application's members are resources: its People section waits for a source to name someone.
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('/api/contexts/ctx-1/people?filter=current')));
    expect(screen.queryByRole('region', { name: 'People' })).toBeNull();
  });

  it('lists the people answering for an organisational unit under its name, in the header', async () => {
    // The roles key must sit before the bare detail key (substring match), so
    // it cannot go through routes()' overrides spread.
    const authFetch = makeAuthFetch({
      '/api/contexts/ctx-1/roles': [{ id: 'r1', role: 'Accountable', principalId: 'p-1', identityId: null, displayName: 'Mara Example', addedBy: 'algorithm' }],
      '/api/contexts/ctx-1/people': PEOPLE_EMPTY,
      '/api/risk-scores/contexts/ctx-1': riskData,
      '/api/contexts/ctx-1/timeline': timeline,
      '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, contextCategory: 'OrganizationalUnit' } },
    });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const block = await screen.findByTestId('context-people');
    await waitFor(() => expect(within(block).getByRole('group', { name: 'Accountable' })).toHaveTextContent('Mara Example'));
    // The header holds it: the same card as the name.
    expect(block.closest('.rounded-lg')).toHaveTextContent('Engineering Cluster');
    // A unit of people reads its people, not the members list.
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/contexts/ctx-1/members'));
  });
});

describe('ContextDetailPage — Authorization workbench', () => {
  const unit = (category) => makeAuthFetch({
    '/api/contexts/ctx-1/roles': [],
    '/api/contexts/ctx-1/people': PEOPLE_EMPTY,
    '/api/risk-scores/contexts/ctx-1': riskData,
    '/api/contexts/ctx-1/timeline': timeline,
    '/api/contexts/ctx-1/members': members,
    '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, contextCategory: category } },
  });

  it('opens an organizational unit’s workbench as its own tab', async () => {
    const user = userEvent.setup();
    const onOpenDetail = vi.fn();
    renderWithProviders(h(ContextDetailPage, { ...baseProps, onOpenDetail }), { auth: { authFetch: unit('OrganizationalUnit') }, features: { orgKnowledge: true } });
    await user.click(await screen.findByRole('button', { name: 'Authorization workbench' }));
    expect(onOpenDetail).toHaveBeenCalledWith('workbench', 'ctx-1', 'Workbench: Engineering Cluster');
  });

  it('offers no workbench on an application', async () => {
    const authFetch = unit('LogicalApplication');
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch }, features: { orgKnowledge: true } });
    expect(await screen.findByText('Engineering Cluster')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Authorization workbench' })).toBeNull();
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/workbench/investigations'));
  });

  it('offers no workbench, no proposed roles and asks for none while organisation knowledge is off', async () => {
    const authFetch = withProposals();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    expect(await screen.findByText('Engineering Cluster')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Authorization workbench/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Proposed roles' })).toBeNull();
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/workbench/investigations'));
  });

  // The unit's saved investigations: the key sits before the bare detail key (substring match).
  const withProposals = (extra = {}) => makeAuthFetch({
    '/api/contexts/ctx-1/workbench/investigations': { data: [
      { id: 'inv-1', name: 'First pass', proposals: [{ id: 'p1', name: 'Handler' }, { id: 'p2', name: 'Lead' }] },
      { id: 'inv-2', name: 'Second', proposals: [{ id: 'p3', name: 'Adjuster' }] },
    ] },
    '/api/workbench/investigations/inv-1': { id: 'inv-1', name: 'First pass', updatedBy: 'ann', updatedAt: '2026-10-27T09:00:00', marks: [],
      proposals: [{ id: 'p1', name: 'Handler', kind: 'requestable', members: [], entitlements: ['r1'] }, { id: 'p2', name: 'Lead', members: [], entitlements: [] }] },
    '/api/workbench/investigations/inv-2': { id: 'inv-2', name: 'Second', updatedBy: 'bob', updatedAt: '2026-10-26T09:00:00', marks: [],
      proposals: [{ id: 'p3', name: 'Adjuster', members: [], entitlements: [] }] },
    '/api/contexts/ctx-1/workbench?': { unit: { displayName: 'Engineering Cluster', accountable: null }, columns: [], people: [] },
    '/api/contexts/ctx-1/roles': [],
    '/api/contexts/ctx-1/people': PEOPLE_EMPTY,
    '/api/risk-scores/contexts/ctx-1': riskData,
    '/api/contexts/ctx-1/timeline': timeline,
    '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, contextCategory: 'OrganizationalUnit' } },
    ...extra,
  });

  it('counts the proposed roles on the workbench button and opens the workbench on one from Proposed roles', async () => {
    const user = userEvent.setup();
    const onOpenDetail = vi.fn();
    renderWithProviders(h(ContextDetailPage, { ...baseProps, onOpenDetail }), { auth: { authFetch: withProposals() }, features: { orgKnowledge: true } });
    expect(await screen.findByRole('button', { name: 'Authorization workbench 3 proposed' })).toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'Proposed roles' });
    expect(section).toHaveTextContent('3 in 2 investigations');
    // After What we know, before the Timeline.
    const order = ['What we know', 'Proposed roles', 'Timeline'].map(name => screen.getByRole('region', { name }));
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(within(section).getByRole('button', { name: /^Proposed roles/ }));
    await user.click(await within(section).findByRole('button', { name: /Adjuster/ }));
    expect(onOpenDetail).toHaveBeenCalledWith('workbench', 'ctx-1:inv-2:p3', 'Workbench: Engineering Cluster');
  });

  it('shows a reader neither the count nor the section, and does not ask', async () => {
    const authFetch = withProposals();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch, hasWildcard: false, permissions: new Set(['data.read']) } });
    expect(await screen.findByText('Engineering Cluster')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Proposed roles' })).toBeNull();
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/workbench/investigations'));
  });

  it('shows the plain button and no section when nothing is saved, or the list cannot be read', async () => {
    for (const answer of [{ data: [] }, jsonResponse({ error: 'nope' }, { ok: false, status: 500 })]) {
      const { unmount } = renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: withProposals({ '/api/contexts/ctx-1/workbench/investigations': answer }) }, features: { orgKnowledge: true } });
      expect(await screen.findByRole('button', { name: 'Authorization workbench' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Proposed roles' })).toBeNull();
      unmount();
    }
  });
});
describe('ContextDetailPage (mounted)', () => {
  it('shows the loading state before the detail fetch resolves', () => {
    // authFetch that never resolves keeps it in the loading branch.
    const authFetch = vi.fn(() => new Promise(() => {}));
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    expect(screen.getByText(/Loading context details/i)).toBeInTheDocument();
  });

  it('renders the header, the subtitle sentence and members after load', async () => {
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes() } });

    // Header: the name and one sentence, no internal words.
    expect(await screen.findByText('Engineering Cluster')).toBeInTheDocument();
    expect(screen.getByTestId('context-subtitle')).toHaveTextContent(/^Cluster · derived by the K-Means Clustering rule$/);
    expect(document.body.textContent).not.toMatch(/plugin|crawl|analyst|Sub-contexts|Relationships/);
    // Description card
    expect(screen.getByText('A generated cluster of engineers.')).toBeInTheDocument();

    // Default tab is "relationships" — sub-contexts + members render.
    expect(await screen.findByText('Sub-units (1)')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Sub-units' })).toHaveTextContent('3 people');
    expect(screen.getByText('Backend Squad')).toBeInTheDocument();
    expect(await screen.findByText('Alice Engineer')).toBeInTheDocument();
    expect(screen.getByText('Bob Builder')).toBeInTheDocument();
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText('Staff Engineer')).toBeInTheDocument();
    // A people context has no account status column.
    expect(screen.queryByText('Active')).toBeNull();
  });

  it('shows an account member\'s type and status', async () => {
    const authFetch = routes({
      '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, targetType: 'Principal' } },
    });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const alice = (await screen.findByText('Alice Engineer')).closest('tr');
    expect([...alice.cells].map(c => c.textContent).slice(0, 5)).toEqual(['Alice Engineer', 'alice@example.com', 'Staff Engineer', 'Member', 'Active']);
    expect(screen.getByText('Bob Builder').closest('tr')).toHaveTextContent('Disabled');
  });

  it('has no Attributes tab and shows each remaining attribute once, under More details', async () => {
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes() } });
    await screen.findByText('Engineering Cluster');
    expect(screen.queryByRole('tab')).toBeNull();
    // No tabs: the Timeline, Diff and Risk fold at the foot of the page, in that order.
    const folds = ['Timeline', 'Diff', 'Risk'].map(name => screen.getByRole('region', { name }));
    expect(folds[0].compareDocumentPosition(folds[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(folds[1].compareDocumentPosition(folds[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const details = screen.getByRole('region', { name: 'More details' });
    // The analyst's list (with the raw classification) is long, so it starts folded.
    await userEvent.setup().click(within(details).getByRole('button', { name: /More details/ }));
    expect(within(details).getByText('Department').nextElementSibling).toHaveTextContent('Engineering');
    expect(within(details).getByText('Confidence').nextElementSibling).toHaveTextContent('0.92');
    // A context without a profile has no member fact, so both counts are here.
    expect(within(details).getByText('Total Member Count').nextElementSibling).toHaveTextContent('5');
    // What the header or the description card already shows is not repeated.
    for (const shown of ['EntraID', 'A generated cluster of engineers.', 'Engineering']) {
      expect(screen.getAllByText(shown)).toHaveLength(1);
    }
    for (const key of ['Display Name', 'Description', 'Source Algorithm Display Name']) {
      expect(within(details).queryByText(key)).toBeNull();
    }
    // The analyst sees the raw classification behind the subtitle.
    expect(within(details).getByText('Variant').nextElementSibling).toHaveTextContent('generated');
    expect(within(details).getByText('Source Algorithm Name').nextElementSibling).toHaveTextContent('kmeans');
  });

  it('folds a long details list until it is opened', async () => {
    const many = Object.fromEntries(Array.from({ length: 8 }, (_, i) => ['field' + i, 'v' + i]));
    const authFetch = routes({ '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, ...many } } });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const toggle = await screen.findByRole('button', { name: /More details/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Field0')).toBeNull();
    await userEvent.setup().click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Field0').nextElementSibling).toHaveTextContent('v0');
  });

  it('Edit opens the editor in a modal; a save refreshes the page', async () => {
    const authFetch = routes();
    const onEdited = vi.fn();
    renderWithProviders(h(ContextDetailPage, { ...baseProps, onEdited }), { auth: { authFetch } });
    const user = userEvent.setup();
    await user.click(await menuItem(user, 'Edit'));
    expect(screen.getByRole('heading', { name: 'Edit Engineering Cluster' })).toBeInTheDocument();
    expect(screen.queryByText(/Generated context/)).toBeNull();

    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Platform Cluster');
    const detailReads = () => authFetch.mock.calls.filter(([u, o]) => u === '/api/contexts/ctx-1' && !o?.method).length;
    const before = detailReads();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(authFetch).toHaveBeenCalledWith('/api/contexts/ctx-1', expect.objectContaining({ method: 'PATCH' }));
    await waitFor(() => expect(detailReads()).toBe(before + 1));
    expect(onEdited).toHaveBeenCalled();
    await screen.findByText('Engineering Cluster');
    expect(screen.queryByRole('heading', { name: 'Edit Engineering Cluster' })).toBeNull();
  });

  it('the one delete in the Edit modal deletes after its confirm and closes the page', async () => {
    const authFetch = routes();
    const onClose = vi.fn();
    renderWithProviders(h(ContextDetailPage, { ...baseProps, onClose }), { auth: { authFetch } });
    const user = userEvent.setup();
    await user.click(await menuItem(user, 'Edit'));
    await user.click(screen.getByRole('button', { name: 'Delete…' }));
    expect(await screen.findByText(/the next refresh creates it again/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(authFetch).toHaveBeenCalledWith('/api/contexts/ctx-1', expect.objectContaining({ method: 'DELETE' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('the modal close button leaves the context untouched', async () => {
    const authFetch = routes();
    renderWithProviders(h(ContextDetailPage, { ...baseProps, embedded: true }), { auth: { authFetch } });
    const user = userEvent.setup();
    await user.click(await menuItem(user, 'Edit'));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('heading', { name: 'Edit Engineering Cluster' })).toBeNull();
    expect(authFetch).not.toHaveBeenCalledWith('/api/contexts/ctx-1', expect.objectContaining({ method: 'PATCH' }));
  });

  it('offers no Edit for a synced context, nor to a reader', async () => {
    const synced = routes({ '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, variant: 'synced' } } });
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: synced } });
    expect(await menuItem(user, 'Edit')).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Copy link' })).toBeInTheDocument();
    unmount();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes(), hasWildcard: false, permissions: new Set(['data.read']) } });
    expect(await menuItem(user, 'Edit')).toBeNull();
    // A reader gets neither the Timeline nor the Risk.
    expect(screen.queryByRole('region', { name: 'Timeline' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Risk' })).toBeNull();
  });

  it('reads the timeline only once its fold is opened', async () => {
    const authFetch = routes();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const user = userEvent.setup();

    const fold = await screen.findByRole('region', { name: 'Timeline' });
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/timeline'));
    await user.click(within(fold).getByRole('button', { name: /Timeline/ }));
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('/api/contexts/ctx-1/timeline')));
  });

  it('reads the context diff only once its fold is opened', async () => {
    const diff = {
      at: '2026-09-01T00:00:00.000Z', historySince: null, relationshipsTracked: false, omittedUnchanged: 0,
      before: { exists: true, deleted: false, attributes: { description: 'Old text' }, relationships: [] },
      after: { exists: true, deleted: false, attributes: { description: 'New text' }, relationships: [] },
    };
    // routes() matches by substring in order, and the bare detail key would
    // catch /diff — so answer the diff first.
    const base = routes();
    const authFetch = vi.fn((url, opts) => (url.includes('/diff?') ? makeAuthFetch({ '/diff': diff })(url) : base(url, opts)));
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const user = userEvent.setup();

    const fold = await screen.findByRole('region', { name: 'Diff' });
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/diff'));
    await user.click(within(fold).getByRole('button', { name: /Diff/ }));

    expect(await screen.findByText('Old text')).toBeInTheDocument();
    expect(screen.getByText(/only its attributes are compared/)).toBeInTheDocument();
  });

  it('folds the Risk score at the foot when risk data + feature flag are present, with its tier', async () => {
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes() } });
    const user = userEvent.setup();

    const fold = await screen.findByRole('region', { name: 'Risk' });
    expect(within(fold).getByTestId('risk-summary')).toHaveTextContent('High · 70');
    expect(screen.queryByText('Risk Assessment')).toBeNull();
    await user.click(within(fold).getByRole('button', { name: /Risk/ }));
    expect(await screen.findByText('Risk Assessment')).toBeInTheDocument();
  });

  it('shows no Risk fold without a score', async () => {
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes({ '/api/risk-scores/contexts/ctx-1': { riskScore: null } }) } });
    await screen.findByRole('region', { name: 'Timeline' });
    expect(screen.queryByRole('region', { name: 'Risk' })).toBeNull();
  });

  it('filters members via the search box', async () => {
    const authFetch = routes();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });

    await screen.findByText('Alice Engineer');
    fireEvent.change(screen.getByLabelText('Search members'), {
      target: { value: 'alice' },
    });

    await waitFor(() =>
      expect(authFetch).toHaveBeenCalledWith(
        expect.stringContaining('search=alice'),
      ),
    );
  });

  it('toggles include-sub-contexts which re-queries with the descendants param', async () => {
    const authFetch = routes();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });

    await screen.findByText('Alice Engineer');
    fireEvent.click(screen.getByLabelText('Include sub-units'));

    await waitFor(() =>
      expect(authFetch).toHaveBeenCalledWith(
        expect.stringContaining('include=descendants'),
      ),
    );
  });

  it('opens a sub-context via onOpenDetail when clicked', async () => {
    const onOpenDetail = vi.fn();
    renderWithProviders(
      h(ContextDetailPage, { ...baseProps, onOpenDetail }),
      { auth: { authFetch: routes() } },
    );
    const user = userEvent.setup();

    await user.click(await screen.findByText('Backend Squad'));
    expect(onOpenDetail).toHaveBeenCalledWith('context', 'ctx-child', 'Backend Squad');
  });

  it('wraps the members table in a horizontally-scrolling container', async () => {
    const { container } = renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes() } });

    await screen.findByText('Alice Engineer');
    const wrapper = container.querySelector('table').closest('.overflow-x-auto');
    expect(wrapper).toBeTruthy();
  });

  it('shows a person member\'s email, job title and department', async () => {
    const authFetch = routes({
      '/api/contexts/ctx-1/members': { total: 1, data: [
        { id: 'm-1', displayName: 'Alice Engineer', email: 'alice@example.com', jobTitle: 'Staff Engineer', department: 'R&D' },
      ] },
    });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const row = (await screen.findByText('Alice Engineer')).closest('tr');
    expect([...row.cells].map(c => c.textContent).slice(0, 4)).toEqual(['Alice Engineer', 'alice@example.com', 'Staff Engineer', 'R&D']);
    const headers = [...row.closest('table').querySelectorAll('th')].map(t => t.textContent);
    expect(headers.slice(0, 4)).toEqual(['Name', 'Email', 'Job title', 'Department']);
  });

  it('shows a resource member\'s type, description and status instead of person columns', async () => {
    const authFetch = routes({
      '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, targetType: 'Resource' } },
      '/api/contexts/ctx-1/members': { total: 1, data: [
        { id: 'r-1', displayName: 'SG-Finance', resourceType: 'Group', description: 'Finance team', enabled: false },
      ] },
    });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const row = (await screen.findByText('SG-Finance')).closest('tr');
    expect([...row.cells].map(c => c.textContent).slice(0, 4)).toEqual(['SG-Finance', 'Group', 'Finance team', 'Disabled']);
    const headers = [...row.closest('table').querySelectorAll('th')].map(t => t.textContent);
    expect(headers).not.toContain('Email');
    // A page whose rows carry no holder count or owner shows neither column.
    expect(headers).not.toContain('Users');
    expect(headers).not.toContain('Owner');
  });

  it('shows how many users hold a resource member and who owns it, the owner\'s e-mail as its tooltip', async () => {
    const authFetch = routes({
      '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, targetType: 'Resource' } },
      '/api/contexts/ctx-1/members': { total: 2, data: [
        { id: 'r-1', displayName: 'ENT_LEDGER', resourceType: 'Entitlement', holderCount: 45210, ownerDisplayName: 'Grace Hopper', ownerEmail: 'grace@example.com', ownerPrincipalId: 'p-grace' },
        { id: 'r-2', displayName: 'ENT_QUIET', resourceType: 'Entitlement', holderCount: 0, ownerDisplayName: null, ownerEmail: null },
        { id: 'r-3', displayName: 'ENT_NAMED', resourceType: 'Entitlement', holderCount: 2, ownerDisplayName: 'Only In Source', ownerEmail: null, ownerPrincipalId: null },
      ] },
    });
    const onOpenDetail = vi.fn();
    renderWithProviders(h(ContextDetailPage, { ...baseProps, onOpenDetail }), { auth: { authFetch } });
    const row = (await screen.findByText('ENT_LEDGER')).closest('tr');
    const headers = [...row.closest('table').querySelectorAll('th')];
    // Owner before Users, so the left-aligned name and the right-aligned count don't touch.
    expect(headers.map(t => t.textContent).slice(0, 4)).toEqual(['Name', 'Type', 'Owner', 'Users']);
    expect(headers[3].className).toContain('text-right');
    expect([...row.cells].map(c => c.textContent).slice(0, 4)).toEqual(['ENT_LEDGER', 'Entitlement', 'Grace Hopper', '45,210']);
    expect(row.cells[3].className).toContain('sm:text-right');
    // A resolved owner is a link to the account, without also opening the resource.
    const owner = screen.getByRole('button', { name: 'Grace Hopper' });
    expect(owner).toHaveAttribute('title', 'grace@example.com');
    await userEvent.setup().click(owner);
    expect(onOpenDetail).toHaveBeenCalledTimes(1);
    expect(onOpenDetail).toHaveBeenCalledWith('user', 'p-grace', 'Grace Hopper');
    // An owner only the source named has no account: plain text.
    expect(screen.queryByRole('button', { name: 'Only In Source' })).toBeNull();
    expect(screen.getByText('Only In Source')).toBeInTheDocument();
    // Nobody holds it: a 0, not a blank; nobody owns it: an empty cell.
    const quiet = screen.getByText('ENT_QUIET').closest('tr');
    expect([...quiet.cells].map(c => c.textContent).slice(2, 4)).toEqual(['', '0']);
  });

  it('renders the empty members state', async () => {
    const authFetch = routes({
      '/api/contexts/ctx-1/members': { total: 0, data: [] },
    });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });

    expect(await screen.findByText('No members found.')).toBeInTheDocument();
  });

  it('renders the error state and retries on click', async () => {
    let calls = 0;
    const authFetch = vi.fn(async (url) => {
      if (String(url).includes('/api/contexts/ctx-1') &&
          !url.includes('/members') && !url.includes('/timeline')) {
        calls += 1;
        if (calls === 1) return jsonResponse({ error: 'boom' }, { ok: false, status: 500 });
        return jsonResponse(generatedDetail);
      }
      if (url.includes('/members')) return jsonResponse(members);
      if (url.includes('/timeline')) return jsonResponse(timeline);
      if (url.includes('/risk-scores')) return jsonResponse(riskData);
      return jsonResponse({}, { ok: false, status: 404 });
    });

    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const user = userEvent.setup();

    expect(await screen.findByText('Failed to load context')).toBeInTheDocument();
    expect(screen.getByText('HTTP 500')).toBeInTheDocument();

    await user.click(screen.getByText('Retry'));
    // Second fetch succeeds → header renders.
    expect(await screen.findByText('Engineering Cluster')).toBeInTheDocument();
  });

  it('caches the loaded detail via onCacheData', async () => {
    const onCacheData = vi.fn();
    renderWithProviders(
      h(ContextDetailPage, { ...baseProps, onCacheData }),
      { auth: { authFetch: routes() } },
    );

    await screen.findByText('Engineering Cluster');
    expect(onCacheData).toHaveBeenCalledWith('ctx-1', 'context', generatedDetail);
  });
});

describe('ContextDetailPage — embedded in the Contexts page', () => {
  it('has no close button but an "Open as page" button that hands over the context', async () => {
    const onOpenAsPage = vi.fn();
    const onClose = vi.fn();
    renderWithProviders(
      h(ContextDetailPage, { ...baseProps, embedded: true, onOpenAsPage, onClose }),
      { auth: { authFetch: routes() } },
    );
    await screen.findByText('Engineering Cluster');
    expect(screen.queryByTitle('Close')).toBeNull();
    const user = userEvent.setup();
    expect(await menuItem(user, 'Back to Contexts')).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Open as page' }));
    expect(onOpenAsPage).toHaveBeenCalledWith(expect.objectContaining({ id: 'ctx-1', displayName: 'Engineering Cluster' }));
    expect(onClose).not.toHaveBeenCalled();
    // The menu closed behind the choice.
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('as a page gives the analyst "Back to Contexts" and offers no "Open as page"', async () => {
    const onClose = vi.fn();
    renderWithProviders(h(ContextDetailPage, { ...baseProps, onClose, onOpenAsPage: vi.fn() }), { auth: { authFetch: routes() } });
    const user = userEvent.setup();
    expect(await menuItem(user, 'Open as page')).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Back to Contexts' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows "Context not found" without a Close link when embedded, with one as a page', async () => {
    const authFetch = routes({ '/api/contexts/ctx-1': { attributes: null } });
    const { unmount } = renderWithProviders(h(ContextDetailPage, { ...baseProps, embedded: true }), { auth: { authFetch } });
    expect(await screen.findByText(/Context not found/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    unmount();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    expect(await screen.findByText(/Context not found/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('re-reads the context and its members when refreshKey changes', async () => {
    const authFetch = routes();
    const onEdited = vi.fn();
    // The page around it bumps refreshKey after a tree edit.
    function Harness() {
      const [key, setKey] = useState(0);
      return h('div', null,
        h('button', { onClick: () => setKey(k => k + 1) }, 'bump'),
        h(ContextDetailPage, { ...baseProps, embedded: true, refreshKey: key, onEdited }));
    }
    renderWithProviders(h(Harness), { auth: { authFetch } });
    await screen.findByText('Engineering Cluster');
    const detailReads = () => authFetch.mock.calls.filter(([u]) => u === '/api/contexts/ctx-1').length;
    const memberReads = () => authFetch.mock.calls.filter(([u]) => String(u).startsWith('/api/contexts/ctx-1/members')).length;
    // The first member read can land after the name renders (slow under coverage): wait for it before counting.
    await waitFor(() => expect(memberReads()).toBeGreaterThan(0));
    const [detailBefore, membersBefore] = [detailReads(), memberReads()];
    fireEvent.click(screen.getByRole('button', { name: 'bump' }));
    await waitFor(() => expect(detailReads()).toBe(detailBefore + 1));
    await waitFor(() => expect(memberReads()).toBe(membersBefore + 1));
    expect(await screen.findByText('Engineering Cluster')).toBeInTheDocument();
    expect(onEdited).not.toHaveBeenCalled(); // a refresh from outside is not an edit here
  });
});

describe('ContextDetailPage — a unit of an uploaded list', () => {
  const uploaded = {
    attributes: {
      id: 'ctx-1', variant: 'synced', targetType: 'Principal', contextType: 'OrgUnit', contextCategory: 'OrganizationalUnit',
      displayName: 'Acme', scopeSystemId: 42, scopeSystemName: 'Klanten (upload)', scopeSystemType: 'Upload',
      createdAt: '2026-10-01T10:00:00.000Z',
      uploadedFrom: 'klanten.xlsx', uploadedAt: '2026-10-01T10:00:00.000Z', uploadedBy: 'analyst@example.com',
      lastUploadFile: 'klanten-v2.xlsx', lastUploadAt: '2026-10-20T10:00:00.000Z', lastUploadBy: 'analyst@example.com',
    },
    subContexts: [],
  };

  it('says under its header that it came from an upload, when, by whom, and when it was last updated', async () => {
    const authFetch = routes({ '/api/contexts/ctx-1': uploaded });
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const line = await screen.findByTestId('upload-provenance');
    expect(line.textContent).toMatch(/^Uploaded from klanten\.xlsx on .+ by analyst@example\.com; last updated by an upload of klanten-v2\.xlsx on .+\. This unit exists since .+\.$/);
  });

  it('says nothing about uploads for a context from anywhere else', async () => {
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes() } });
    await screen.findByText('Engineering Cluster');
    expect(screen.queryByTestId('upload-provenance')).toBeNull();
  });

  it('offers the typical access of a unit of people, compared only once opened', async () => {
    const base = routes();
    const links = { context: { id: 'ctx-1' }, tree: { id: 'root', displayName: 'Contoso' }, members: 12, others: 80, total: 1, truncated: false, candidatesTruncated: false,
      links: [{ resourceId: 'r-1', displayName: 'SG-Engineering', resourceType: 'Group', system: 'Entra ID', holders: 12, share: 1, otherHolders: 1, otherShare: 0.0125, strength: 0.7, level: 'strong' }] };
    const authFetch = vi.fn((url, opts) => (String(url).includes('/resource-links') ? Promise.resolve(jsonResponse(links)) : base(url, opts)));
    const onOpenDetail = vi.fn();
    renderWithProviders(h(ContextDetailPage, { ...baseProps, onOpenDetail }), { auth: { authFetch } });
    const fold = await screen.findByRole('region', { name: 'Typical access' });
    // Before the Timeline, and nothing is compared while it is folded.
    expect(fold.compareDocumentPosition(screen.getByRole('region', { name: 'Timeline' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const read = () => authFetch.mock.calls.filter(([url]) => String(url).includes('/resource-links'));
    expect(read()).toHaveLength(0);
    const user = userEvent.setup();
    await user.click(within(fold).getByRole('button', { name: /Typical access/ }));
    await user.click(await within(fold).findByRole('button', { name: 'SG-Engineering' }));
    expect(read().map(([url]) => url)).toEqual(['/api/contexts/ctx-1/resource-links?limit=200']);
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'r-1', 'SG-Engineering');
  });

  it('has a folded Movers section for a unit of persons, read when it is opened', async () => {
    const base = routes();
    const side = { total: 0, measured: 0, truncated: false, people: [] };
    const none = { total: 0, truncated: false, others: 0, patterns: [] };
    const movers = { context: { id: 'ctx-1' }, tree: null, other: null, window: { days: 90, since: 365, logSince: null }, joiners: side, leavers: side, gained: none, lost: none };
    const authFetch = vi.fn((url, opts) => (String(url).endsWith('/movers') ? Promise.resolve(jsonResponse(movers)) : base(url, opts)));
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const fold = await screen.findByRole('region', { name: 'Movers' });
    // After the typical access, before the Timeline; nothing is read while it is folded.
    expect(screen.getByRole('region', { name: 'Typical access' }).compareDocumentPosition(fold) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fold.compareDocumentPosition(screen.getByRole('region', { name: 'Timeline' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const read = () => authFetch.mock.calls.filter(([url]) => String(url).endsWith('/movers'));
    expect(read()).toHaveLength(0);
    await userEvent.setup().click(within(fold).getByRole('button', { name: /Movers/ }));
    expect(await within(fold).findByText(/^Nobody joined or left in the last 365 days/)).toBeInTheDocument();
    expect(read().map(([url]) => url)).toEqual(['/api/contexts/ctx-1/movers']);
  });

  it('has a folded Access to re-evaluate section after Movers, read when it is opened', async () => {
    const base = routes();
    const answer = { context: { id: 'ctx-1' }, tree: null, grace: 30, level: 'strong', since: '2026-11-16', former: { total: 0, inGrace: 0, considered: 0 },
      linked: 0, resources: 0, resourcesTruncated: false, explained: 0, total: 0, truncated: false, flags: [] };
    const authFetch = vi.fn((url, opts) => (String(url).includes('/reevaluation') ? Promise.resolve(jsonResponse(answer)) : base(url, opts)));
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
    const fold = await screen.findByRole('region', { name: 'Access to re-evaluate' });
    expect(screen.getByRole('region', { name: 'Movers' }).compareDocumentPosition(fold) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fold.compareDocumentPosition(screen.getByRole('region', { name: 'Timeline' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const read = () => authFetch.mock.calls.filter(([url]) => String(url).includes('/reevaluation'));
    expect(read()).toHaveLength(0);
    await userEvent.setup().click(within(fold).getByRole('button', { name: /Access to re-evaluate/ }));
    expect(await within(fold).findByText(/^According to the HR source nobody has left this unit./)).toBeInTheDocument();
    expect(read().map(([url]) => url)).toEqual(['/api/contexts/ctx-1/reevaluation?limit=200']);
  });

  it('has no Movers section for a context of accounts or resources, nor for a reader', async () => {
    for (const targetType of ['Principal', 'Resource']) {
      const authFetch = routes({ '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, targetType } } });
      const { unmount } = renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch } });
      await screen.findByRole('region', { name: 'Timeline' });
      expect(screen.queryByRole('region', { name: 'Movers' })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Access to re-evaluate' })).toBeNull();
      unmount();
    }
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes(), hasWildcard: false, permissions: new Set(['data.read']) } });
    await screen.findByText('Engineering Cluster');
    expect(screen.queryByRole('region', { name: 'Movers' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Access to re-evaluate' })).toBeNull();
  });

  it('has no typical access for a context of resources, nor for a reader', async () => {
    const ofResources = routes({ '/api/contexts/ctx-1': { ...generatedDetail, attributes: { ...generatedDetail.attributes, targetType: 'Resource' } } });
    const { unmount } = renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: ofResources } });
    await screen.findByRole('region', { name: 'Timeline' });
    expect(screen.queryByRole('region', { name: 'Typical access' })).toBeNull();
    unmount();
    renderWithProviders(h(ContextDetailPage, baseProps), { auth: { authFetch: routes(), hasWildcard: false, permissions: new Set(['data.read']) } });
    await screen.findByText('Engineering Cluster');
    expect(screen.queryByRole('region', { name: 'Typical access' })).toBeNull();
  });
});
