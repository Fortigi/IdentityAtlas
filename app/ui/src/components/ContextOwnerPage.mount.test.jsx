// @vitest-environment jsdom
//
// A context owner's page: their context(s), read-only, with the report card.
// The context is a MANUAL unit on purpose — for an analyst that variant shows
// Edit, the member picker and Remove buttons, so their absence here is the
// read-only mode at work, not a context that never had them.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ContextOwnerPage from './ContextOwnerPage';
import {
  renderWithProviders, makeAuthFetch, jsonResponse, screen, waitFor, userEvent, within,
} from '@ui/test-utils/renderWithProviders';

const UNIT = 'aaaaaaaa-0000-4000-8000-000000000001';
const SECOND = 'aaaaaaaa-0000-4000-8000-000000000004';
const RESOURCES = 'aaaaaaaa-0000-4000-8000-000000000002'; // variant, in scope
const ACCOUNTS = 'aaaaaaaa-0000-4000-8000-000000000003';  // variant of a variant, NOT in scope
const OWN_SUB = 'aaaaaaaa-0000-4000-8000-0000000000c2';   // sub-unit without an owner of its own, in scope
const OWNED_SUB = 'aaaaaaaa-0000-4000-8000-0000000000c3'; // sub-unit with its own owner, NOT in scope

const unit = (id, displayName, extra = {}) => ({
  attributes: {
    id, displayName, variant: 'manual', targetType: 'Identity', contextType: 'Department',
    contextCategory: 'OrganizationalUnit', directMemberCount: 1, totalMemberCount: 1, ...extra,
  },
  subContexts: [{ id: 'aaaaaaaa-0000-4000-8000-0000000000c1', displayName: 'Payroll team', memberCount: 1 }],
});

const relationships = [
  { id: 'r1', relationshipType: 'SameUnitAs', relatedContextId: RESOURCES, relatedDisplayName: 'Finance', relatedTargetType: 'Resource', relatedTotalMemberCount: 4 },
  { id: 'r2', relationshipType: 'SameUnitAs', relatedContextId: ACCOUNTS, relatedDisplayName: 'Finance', relatedTargetType: 'Principal', relatedTotalMemberCount: 9 },
];

function api(unitExtra = {}) {
  return makeAuthFetch((url) => {
    const u = String(url);
    if (u.includes('/people')) return PEOPLE;
    if (u.includes('/roles/suggestion')) return { principalId: 'p-guess', displayName: 'Guessed Person', reason: 'manages most members' };
    if (u.includes('/roles')) return [{ id: 'role-1', role: 'Responsible', principalId: 'p-1', displayName: 'Rita Responsible', addedBy: 'analyst', accessible: false }];
    if (u.includes(`${RESOURCES}/relationships`)) {
      return [{ id: 'r1', relationshipType: 'SameUnitAs', relatedContextId: UNIT, relatedDisplayName: 'Finance', relatedTargetType: 'Identity', relatedTotalMemberCount: 1 }];
    }
    if (u.includes('/relationships')) return relationships;
    if (u.includes('/references')) {
      return { memberType: 'Identity', groups: [
        { key: 'resources', total: 51, items: [{ displayName: 'Finance-Admins', resourceType: 'Group', systemName: 'Entra ID', assignmentType: 'Direct' }] },
        { key: 'businessRoles', total: 0, items: [] },
        { key: 'contexts', total: 1, items: [{ displayName: 'Sales', contextType: 'Department' }] },
      ] };
    }
    if (u.includes('/members')) return { total: 1, data: [{ id: 'm-1', displayName: 'Alice Member', principalType: 'User', addedBy: 'analyst' }] };
    if (u.includes('/timeline')) return { events: [] };
    if (u.includes('/risk-scores/')) return jsonResponse({}, { ok: false, status: 404 });
    if (u.endsWith(`/api/contexts/${UNIT}`)) return unit(UNIT, 'Finance', unitExtra);
    if (u.endsWith(`/api/contexts/${SECOND}`)) return unit(SECOND, 'Payroll');
    if (u.endsWith(`/api/contexts/${OWN_SUB}`)) return unit(OWN_SUB, 'Accounts payable', { parentContextId: UNIT, parentDisplayName: 'Finance' });
    if (u.endsWith(`/api/contexts/${RESOURCES}`)) return unit(RESOURCES, 'Finance', { targetType: 'Resource' });
    if (u.endsWith(`/api/contexts/${ACCOUNTS}`)) return jsonResponse({ error: 'Context owners can only open their own context' }, { ok: false, status: 403 });
    return undefined;
  });
}

// The People overview of a unit of people: one current member, named as their list has them.
const PEOPLE = { data: [{ key: 'identityId:m-1', status: 'current', former: false, principalId: null, identityId: 'm-1', displayName: 'Alice Member', roles: [], role: null, sources: ['list'], claims: [], contradictions: [], liveEntitlements: 3, linkedEntitlements: null }], total: 1, counts: { current: 1, former: 0, all: 1, decide: 0 }, linkedResources: 0 };

const ctx = (id, displayName, role) => ({ id, displayName, role, contextCategory: 'OrganizationalUnit', targetType: 'Identity' });

function mount(contexts, contextIds = [UNIT, RESOURCES, SECOND], unitExtra = {}, me = null) {
  const authFetch = api(unitExtra);
  const logout = vi.fn();
  const view = renderWithProviders(<ContextOwnerPage />, {
    auth: {
      authFetch, logout, authEnabled: true, hasWildcard: false, permissions: new Set(),
      account: { name: 'Olivia Owner', username: 'olivia@example.com' },
      contextOwner: { contexts, contextIds },
      me,
    },
  });
  return { authFetch, logout, container: view.container };
}

const fetched = (authFetch, fragment) => authFetch.mock.calls.some(([u]) => String(u).includes(fragment));

beforeEach(() => {
  global.fetch = vi.fn(async () => jsonResponse({ riskScoring: true }));
});
afterEach(() => vi.restoreAllMocks());

describe('ContextOwnerPage — one context', () => {
  it('shows that context directly, with no list beside it, and the signed-in user', async () => {
    mount([ctx(UNIT, 'Finance', 'Accountable')]);
    expect(await screen.findByRole('heading', { name: 'Finance', level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'What you answer for' })).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.getByText('Olivia Owner')).toBeInTheDocument();
  });

  it('shows the owner\'s own profile photo in the header, as the app\'s header does', async () => {
    const photo = 'data:image/png;base64,AQID';
    const { container } = mount([ctx(UNIT, 'Finance', 'Accountable')], undefined, {}, { photo });
    await screen.findByRole('heading', { name: 'Finance', level: 2 });
    expect(container.querySelector('header img[alt=""]')?.getAttribute('src')).toBe(photo);
  });

  it('falls back to the initial without a photo', async () => {
    const { container } = mount([ctx(UNIT, 'Finance', 'Accountable')]);
    await screen.findByRole('heading', { name: 'Finance', level: 2 });
    expect(container.querySelector('header img[alt=""]')).toBeNull();
    expect(within(container.querySelector('header')).getByText('O')).toBeInTheDocument();
  });

  it('signs out from the header', async () => {
    const { logout } = mount([ctx(UNIT, 'Finance', 'Accountable')]);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('is read-only: no Edit, no Open as page, no pencils, no member editing, no best guess', async () => {
    const { authFetch } = mount([ctx(UNIT, 'Finance', 'Responsible')]);
    await screen.findByText('Alice Member');
    expect(await screen.findByText('Rita Responsible')).toBeInTheDocument();

    // Nothing in the ⋯ menu is the owner's: no Edit, no Open as page, no Copy link, no matrix — so no menu.
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add information' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit members' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit (Accountable|Responsible)$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('best-guess')).not.toBeInTheDocument();
    expect(fetched(authFetch, '/roles/suggestion')).toBe(false);
  });

  it('does not link to what the API marked out of reach, nor to a sub-context outside the scope', async () => {
    mount([ctx(UNIT, 'Finance', 'Responsible')]);
    await screen.findByText('Alice Member');
    // The member's name is the references toggle (names only, in place); "Open" beside it opens the page.
    expect(screen.getAllByRole('button', { name: 'Alice Member' })[0]).toHaveAttribute('aria-expanded', 'false');
    // The API marked this holder accessible: false — named, lighter, not a link.
    expect(screen.queryByRole('button', { name: 'Rita Responsible' })).not.toBeInTheDocument();
    expect(screen.getByText('Rita Responsible').closest('[title]')).toHaveAttribute('title', 'No access to details');
    expect(screen.getByText('Payroll team')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Payroll team/ })).not.toBeInTheDocument();
  });

  it('offers the unit report on a unit of people, without the matrix or the coming-soon surveys', async () => {
    mount([ctx(UNIT, 'Finance', 'Responsible')]);
    const report = await screen.findByRole('button', { name: 'Download report' });
    expect(report).toHaveAttribute('title', expect.stringMatching(/^Everyone in this unit/));
    expect(screen.queryByRole('link', { name: /View in matrix/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
    expect(screen.queryByText(/survey/i)).not.toBeInTheDocument();
  });

  it('offers nothing to do on a unit of resources: no matrix (out of reach) and no report for it', async () => {
    mount([ctx(UNIT, 'Finance', 'Responsible')], undefined, { targetType: 'Resource' });
    await screen.findByRole('region', { name: 'Members' });
    expect(screen.queryByRole('button', { name: 'Download report' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
  });

  it('offers the report on an application they own, still without the matrix', async () => {
    mount([ctx(UNIT, 'Finance', 'Accountable')], undefined, { contextCategory: 'LogicalApplication', targetType: 'Resource' });
    const report = await screen.findByRole('button', { name: 'Download report' });
    expect(report).toHaveAttribute('title', expect.stringMatching(/^Every entitlement held here/));
    expect(screen.queryByRole('link', { name: /View in matrix/ })).not.toBeInTheDocument();
  });

  it('has no Copy link, and names the parent without reading it', async () => {
    const PARENT = 'aaaaaaaa-0000-4000-8000-0000000000f1';
    const { authFetch } = mount([ctx(UNIT, 'Finance', 'Accountable')], undefined,
      { parentContextId: PARENT, parentDisplayName: 'Company' });
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByText('Company')).toBeInTheDocument();
    expect(within(crumbs).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy link' })).not.toBeInTheDocument();
    expect(fetched(authFetch, PARENT)).toBe(false);
  });

  it('opens an in-scope variant in place, and ignores one outside the scope', async () => {
    const { authFetch } = mount([ctx(UNIT, 'Finance', 'Responsible')]);
    // The variants are a fact about the unit: in Details (What we know while organisation knowledge is on), folded.
    await userEvent.click(await screen.findByRole('button', { name: /^Details/ }));
    const variants = await screen.findByRole('group', { name: 'This unit as' });

    await userEvent.click(within(variants).getByRole('button', { name: 'Accounts 9' }));
    expect(screen.getByRole('group', { name: 'This unit as' })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'This unit as' })).getByRole('button', { name: /^People/ }))
      .toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(within(variants).getByRole('button', { name: 'Resources 4' }));
    await waitFor(() => expect(fetched(authFetch, `/api/contexts/${RESOURCES}/members`)).toBe(true));
    // The resources variant is its own page: its Details start folded again.
    const know = await screen.findByRole('button', { name: /^Details/ });
    if (know.getAttribute('aria-expanded') !== 'true') await userEvent.click(know);
    const group = await screen.findByRole('group', { name: 'This unit as' });
    expect(within(group).getByRole('button', { name: /^Resources/ })).toHaveAttribute('aria-pressed', 'true');
    expect(fetched(authFetch, `/api/contexts/${ACCOUNTS}/members`)).toBe(false);
  });
});

describe('ContextOwnerPage — sub-units', () => {
  const withSubs = { subContexts: [
    { id: OWN_SUB, displayName: 'Accounts payable', memberCount: 2 },
    { id: OWNED_SUB, displayName: 'Treasury', memberCount: 3 },
  ] };
  function mountWithSubs() {
    const authFetch = makeAuthFetch((url) => {
      if (String(url).endsWith(`/api/contexts/${UNIT}`)) return { ...unit(UNIT, 'Finance'), ...withSubs };
      return api()(url);
    });
    renderWithProviders(<ContextOwnerPage />, {
      auth: {
        authFetch, logout: vi.fn(), authEnabled: true, hasWildcard: false, permissions: new Set(),
        account: { name: 'Olivia Owner' },
        contextOwner: { contexts: [ctx(UNIT, 'Finance', 'Accountable')], contextIds: [UNIT, OWN_SUB] },
      },
    });
    return authFetch;
  }

  it('opens a sub-unit in scope in place, leaves one with its own owner as plain text, and leads back by the breadcrumb', async () => {
    const authFetch = mountWithSubs();
    const subUnits = await screen.findByRole('region', { name: 'Sub-units' });
    expect(within(subUnits).queryByRole('button', { name: /Treasury/ })).toBeNull();
    expect(within(subUnits).getByText('Treasury')).toBeInTheDocument();

    await userEvent.click(within(subUnits).getByRole('button', { name: /Accounts payable/ }));
    expect(await screen.findByRole('heading', { name: 'Accounts payable', level: 2 })).toBeInTheDocument();
    await waitFor(() => expect(fetched(authFetch, `/api/contexts/${OWN_SUB}/people`)).toBe(true));
    expect(fetched(authFetch, OWNED_SUB)).toBe(false);

    // Its parent is the owner's own unit: a link back, opened in place.
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    await userEvent.click(within(crumbs).getByRole('button', { name: 'Finance' }));
    expect(await screen.findByRole('heading', { name: 'Finance', level: 2 })).toBeInTheDocument();
  });
});

describe('ContextOwnerPage — the references of a member', () => {
  it('expands a member to the names of what it holds, read for that member of that context', async () => {
    const { authFetch } = mount([ctx(UNIT, 'Finance', 'Responsible')]);
    const toggle = await screen.findByRole('button', { name: 'Alice Member' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(fetched(authFetch, '/references')).toBe(false);

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const held = await screen.findByRole('region', { name: 'Groups & resources' });
    expect(within(held).getByText('Finance-Admins')).toBeInTheDocument();
    expect(within(held).getByText('+ 50 more')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Other contexts' })).getByText('Sales')).toBeInTheDocument();
    expect(fetched(authFetch, `/api/contexts/${UNIT}/members/m-1/references`)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Finance-Admins' })).toBeNull();

    await userEvent.click(toggle);
    expect(screen.queryByRole('region', { name: 'Groups & resources' })).toBeNull();
  });

  it('offers no references for someone the member list does not hold (a former member)', async () => {
    const former = { ...PEOPLE.data[0], key: 'identityId:m-2', identityId: 'm-2', displayName: 'Fred Former', status: 'left', former: true, sources: ['interview'], accessible: false };
    const authFetch = makeAuthFetch((url) => (String(url).includes('/people') ? { ...PEOPLE, data: [...PEOPLE.data, former] } : api()(url)));
    renderWithProviders(<ContextOwnerPage />, {
      auth: {
        authFetch, logout: vi.fn(), authEnabled: true, hasWildcard: false, permissions: new Set(),
        contextOwner: { contexts: [ctx(UNIT, 'Finance', 'Responsible')], contextIds: [UNIT] },
      },
    });
    expect((await screen.findAllByRole('button', { name: 'Alice Member' }))[0]).toBeInTheDocument();
    expect(screen.getByText('Fred Former')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Fred Former' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fred Former' })).toBeNull();
  });
});

describe('ContextOwnerPage — several contexts', () => {
  it('lists them with their role, shows the first, and switches on click', async () => {
    const { authFetch } = mount([ctx(UNIT, 'Finance', 'Accountable'), ctx(SECOND, 'Payroll', 'Responsible')]);
    const nav = screen.getByRole('navigation', { name: 'What you answer for' });
    const finance = within(nav).getByRole('button', { name: /Finance/ });
    expect(finance).toHaveAttribute('aria-current', 'true');
    expect(within(finance).getByText('Accountable')).toBeInTheDocument();
    expect(within(within(nav).getByRole('button', { name: /Payroll/ })).getByText('Responsible')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Finance', level: 2 })).toBeInTheDocument();

    await userEvent.click(within(nav).getByRole('button', { name: /Payroll/ }));
    expect(await screen.findByRole('heading', { name: 'Payroll', level: 2 })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /Payroll/ })).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(fetched(authFetch, `/api/contexts/${SECOND}/people`)).toBe(true));
  });
});

describe('ContextOwnerPage — what kind each context is', () => {
  it('marks a unit and an application by icon and label in the list', () => {
    mount([ctx(UNIT, 'Finance', 'Accountable'), { ...ctx(SECOND, 'Azure', 'Accountable'), contextCategory: 'LogicalApplication', targetType: 'Resource' }]);
    const nav = screen.getByRole('navigation', { name: 'What you answer for' });
    const [unitKind, appKind] = within(nav).getAllByTestId('context-kind');
    expect(unitKind).toHaveAttribute('title', 'Organisation');
    expect(unitKind.querySelector('svg')).toHaveAttribute('data-template', 'OrganizationalUnit');
    expect(appKind).toHaveAttribute('title', 'Application');
    expect(appKind.querySelector('svg')).toHaveAttribute('data-template', 'LogicalApplication');
    // The label is part of the button's accessible name.
    expect(within(nav).getByRole('button', { name: /Application:\s*Azure/ })).toBeInTheDocument();
  });

  it('falls back to the neutral icon for a context without a template', () => {
    mount([ctx(UNIT, 'Finance', 'Accountable'), { ...ctx(SECOND, 'Misc', 'Accountable'), contextCategory: null }]);
    const kinds = within(screen.getByRole('navigation', { name: 'What you answer for' })).getAllByTestId('context-kind');
    expect(kinds[1].querySelector('svg')).toHaveAttribute('data-template', 'Other');
  });
});

describe('ContextOwnerPage — exploring the team', () => {
  it('opens a team member\x27s page from "Open", with every tab, and goes back to the unit', async () => {
    const { authFetch } = mount([ctx(UNIT, 'Finance', 'Responsible')]);
    const openButtons = await screen.findAllByRole('button', { name: 'Open Alice Member' });
    await userEvent.click(openButtons[0]);
    await waitFor(() => expect(fetched(authFetch, '/api/identities/m-1')).toBe(true));
    await userEvent.click(screen.getByTestId('owner-back'));
    expect(await screen.findByRole('heading', { name: 'Finance', level: 2 })).toBeInTheDocument();
  });

  it('offers the team matrix on a unit of people and opens it in place', async () => {
    const { authFetch } = mount([ctx(UNIT, 'Finance', 'Responsible')]);
    await userEvent.click(await screen.findByTestId('team-matrix'));
    expect(await screen.findByRole('region', { name: 'Team matrix' })).toBeInTheDocument();
    expect(screen.getByTestId('owner-back')).toHaveTextContent('Back to Finance');
    await waitFor(() => expect(authFetch.mock.calls.some(([u]) => String(u) === '/api/matrix/data')).toBe(true));
    const posted = () => authFetch.mock.calls.filter(([u]) => String(u) === '/api/matrix/data').map(([, init]) => JSON.parse(init.body).filter);
    expect(posted()[0].subject.include).toEqual([{ kind: 'context', contextId: UNIT, includeChildren: true }]);
    // Grouped by the unit's own tree by default …
    expect(posted()[0].sortHierarchy).toEqual({ contextId: UNIT });
    // … and flat (with the business-role band) with "Group by unit" off.
    await userEvent.click(screen.getByTestId('group-by-unit'));
    await waitFor(() => expect(posted().at(-1).sortHierarchy).toBeUndefined());
    expect(posted().at(-1).subject.include).toEqual([{ kind: 'context', contextId: UNIT, includeChildren: true }]);
  });

  it('offers the application matrix on a context of resources, bounded on the resource axis', async () => {
    const { authFetch } = mount([ctx(UNIT, 'Finance', 'Responsible')], undefined, { targetType: 'Resource' });
    const button = await screen.findByTestId('team-matrix');
    expect(button).toHaveTextContent('Application matrix');
    await userEvent.click(button);
    expect(await screen.findByRole('region', { name: 'Application matrix' })).toBeInTheDocument();
    await waitFor(() => expect(authFetch.mock.calls.some(([u]) => String(u) === '/api/matrix/data')).toBe(true));
    const { filter } = JSON.parse(authFetch.mock.calls.find(([u]) => String(u) === '/api/matrix/data')[1].body);
    expect(filter.resource.include).toEqual([{ kind: 'context', contextId: UNIT, includeChildren: true }]);
    expect(filter.subject.include).toEqual([]);
  });

  it('an owner of a unit and an application switches between them, each with its own matrix', async () => {
    const authFetch = makeAuthFetch((url) => {
      const u = String(url);
      if (u.endsWith(`/api/contexts/${SECOND}`)) return unit(SECOND, 'Payroll app', { targetType: 'Resource', contextCategory: 'LogicalApplication' });
      return api()(url);
    });
    renderWithProviders(<ContextOwnerPage />, {
      auth: {
        authFetch, logout: vi.fn(), authEnabled: true, hasWildcard: false, permissions: new Set(),
        contextOwner: { contexts: [ctx(UNIT, 'Finance', 'Accountable'), { ...ctx(SECOND, 'Payroll app', 'Accountable'), targetType: 'Resource' }], contextIds: [UNIT, SECOND] },
      },
    });
    expect(await screen.findByTestId('team-matrix')).toHaveTextContent('Team matrix');
    const nav = screen.getByRole('navigation', { name: 'What you answer for' });
    await userEvent.click(within(nav).getByRole('button', { name: /Payroll app/ }));
    expect(await screen.findByRole('heading', { name: 'Payroll app', level: 2 })).toBeInTheDocument();
    await userEvent.click(await screen.findByTestId('team-matrix'));
    expect(await screen.findByRole('region', { name: 'Application matrix' })).toBeInTheDocument();
    // Switching context from the list closes what was opened on the other one.
    await userEvent.click(within(nav).getByRole('button', { name: /Finance/ }));
    expect(await screen.findByRole('heading', { name: 'Finance', level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Application matrix' })).toBeNull();
  });
});
