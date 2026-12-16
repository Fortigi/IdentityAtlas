// @vitest-environment jsdom
// The access graph of an account: what it holds, in the side panel and in the
// list under the graph (filters, search, paging, export, the stacked card).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement as h } from 'react';
import AccessGraphView from './AccessGraphView';
import { renderWithProviders, makeAuthFetch, screen, waitFor, userEvent, within } from '@ui/test-utils/renderWithProviders';

vi.mock('@ui/utils/download', () => ({ triggerDownload: vi.fn() }));
const { triggerDownload } = await import('@ui/utils/download');

const C = 'principal:carla';
const CARD = 'cluster:down:principal:carla:direct:resource';
const GRAPH = {
  focus: C, truncated: false, summary: null,
  nodes: [
    { key: C, kind: 'principal', id: 'carla', label: 'Carla Cash', type: 'User' },
    { key: 'resource:br', kind: 'resource', id: 'br', label: 'All Employees', type: 'BusinessRole' },
    { key: CARD, kind: 'cluster', side: 'down', anchor: C, rel: 'direct', memberKind: 'resource', count: 29,
      sample: [{ key: 'resource:g00', id: 'g00', label: 'Group 00', type: 'Group' }] },
  ],
  edges: [{ from: C, to: 'resource:br', rel: 'governed' }, { from: C, to: CARD, rel: 'direct' }],
};
const row = (label, type, how, through = []) => ({ id: label.toLowerCase().replace(/ /g, '-'), label, type, system: 'Entra ID', how, through });
// 27 direct groups, 2 via the role, 1 nested group; 1 direct and 1 nested app role; the role; owner of one.
const HOLDINGS = {
  truncated: false,
  holdings: [
    ...Array.from({ length: 27 }, (_, i) => row(`Group ${String(i).padStart(2, '0')}`, 'Group', 'direct')),
    row('Miro', 'Group', 'role', ['All Employees']), row('Office', 'Group', 'role', ['All Employees']),
    row('Parent', 'Group', 'nested', ['Group 03']),
    row('Reader', 'AppRole', 'direct'), row('Writer', 'AppRole', 'nested', ['Group 07']),
    row('All Employees', 'BusinessRole', 'direct'),
    row('Group 01', 'Group', 'owner'),
  ],
};

function mount({ holdings = HOLDINGS, onOpenDetail = vi.fn() } = {}) {
  const authFetch = makeAuthFetch({ '/api/access-graph/principal/carla/holdings': holdings, '/api/access-graph/principal/carla': GRAPH });
  renderWithProviders(h(AccessGraphView, { entityKind: 'user', entityId: 'carla', entityName: 'Carla Cash', authFetch, onOpenDetail }), { auth: { authFetch } });
  return { authFetch, onOpenDetail };
}
const list = () => screen.findByRole('region', { name: 'Everything Carla Cash holds' });
const pill = (group, name) => within(screen.getByRole('group', { name: group })).getByRole('button', { name: new RegExp(`^${name}`) });
const names = (region) => within(region).getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[0].textContent);

beforeEach(() => triggerDownload.mockReset());

describe('AccessGraphView — whether a permission is used', () => {
  const used = { status: 'used', lastSeen: '2026-12-14T10:00:00Z', events: 3, usedTypes: ['Read'], idleTypes: ['Write'], since: '2026-11-12T00:00:00Z', unmeasuredTypes: [] };
  const idle = { status: 'notUsed', lastSeen: null, events: null, usedTypes: [], idleTypes: ['Read'], since: '2026-11-12T00:00:00Z', unmeasuredTypes: [] };
  const WITH_USE = { truncated: false, holdings: [
    { ...row('Invoices', 'NtfsPermission', 'direct'), usage: used },
    { ...row('Vault', 'NtfsPermission', 'direct'), usage: idle },
    row('Sales', 'Group', 'direct'),
  ] };
  const cellsOf = (region, name) => within(within(region).getByText(name).closest('tr')).getAllByRole('cell').map(c => c.textContent);

  it('shows no Use column and no Use filter when no row has an answer', async () => {
    mount();
    const region = await list();
    expect(within(region).queryByRole('columnheader', { name: 'Use' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Use' })).toBeNull();
  });

  it('shows the answer per permission, and a dash for what is no permission', async () => {
    mount({ holdings: WITH_USE });
    const region = await list();
    expect(within(region).getByRole('columnheader', { name: 'Use' })).toBeInTheDocument();
    expect(cellsOf(region, 'Invoices')[4]).toMatch(/^Last seen .*read · 3 timesNothing seen of change, measured since .*$/);
    expect(cellsOf(region, 'Vault')[4]).toMatch(/^Nothing seenMeasured since /);
    expect(cellsOf(region, 'Sales')[4]).toBe('—');
  });

  it('filters on the answer, keeping the What filter', async () => {
    const user = userEvent.setup();
    mount({ holdings: WITH_USE });
    const region = await list();
    await user.click(pill('Use', 'Nothing seen'));
    expect(names(region)).toEqual(['Vault']);
    await user.click(pill('Use', 'Any'));
    expect(names(region)).toEqual(['Invoices', 'Sales', 'Vault']);
  });
});

describe('AccessGraphView — what an account holds', () => {
  it('a group another system provisioned says what it is a copy of', async () => {
    const copy = { ...row('APP-Requester', 'Group', 'direct'), system: 'ServiceNow', syncedFrom: { id: 'eg', label: 'APP-Requester', system: 'Entra ID' } };
    mount({ holdings: { truncated: false, holdings: [copy, row('Sales', 'Group', 'direct')] } });
    const region = await list();
    expect(within(region).getByText('Copy of APP-Requester in Entra ID')).toBeInTheDocument();
    expect(within(region).getAllByText(/^Copy of/)).toHaveLength(1);
  });

  it('the side panel sums it up by kind, with how it is held', async () => {
    mount();
    const groups = (await screen.findByText('27 direct · 2 via a business role · 1 through group nesting')).closest('button');
    expect(groups).toHaveTextContent(/^Groups30/);
    expect(screen.getByText('1 direct · 1 through group nesting').closest('button')).toHaveTextContent(/^App roles2/);
    expect(screen.getByText('WHAT IT HOLDS')).toBeInTheDocument();
  });

  it('the list under the graph has everything, 25 a page, and pages on', async () => {
    mount();
    const region = await list();
    expect(names(region)).toHaveLength(25);
    expect(within(region).getByText(/1–25 of 34/)).toBeInTheDocument();
    await userEvent.click(within(region).getByRole('button', { name: 'Next' }));
    expect(names(region)).toHaveLength(9);
    expect(within(region).getByRole('button', { name: 'Next' })).toBeDisabled();
    await userEvent.click(within(region).getByRole('button', { name: 'Previous' }));
    expect(within(region).getByText(/1–25 of 34/)).toBeInTheDocument();
  });

  it('a line in the side panel opens the list on it: every group, however held', async () => {
    mount();
    await userEvent.click((await screen.findByText('27 direct · 2 via a business role · 1 through group nesting')).closest('button'));
    const region = await list();
    expect(pill('What', 'Groups')).toHaveAttribute('aria-pressed', 'true');
    expect(within(region).getByRole('button', { name: 'Export 30 to CSV' })).toBeInTheDocument();
    await userEvent.click(pill('How', 'Through group nesting'));
    expect(names(region)).toEqual(['Parent']);
    expect(within(region).getByRole('row', { name: /Parent/ })).toHaveTextContent('Group 03');
  });

  it('the export takes every row of the filter, not one page', async () => {
    mount();
    const region = await list();
    await userEvent.click(within(region).getByRole('button', { name: 'Export 34 to CSV' }));
    const [file, blob] = triggerDownload.mock.calls[0];
    expect(file).toBe('Carla Cash - holdings.csv');
    const text = await blob.text();
    expect(text.split('\r\n')).toHaveLength(35);
    expect(text).toContain('"Miro","Group","Entra ID","Via a business role","All Employees"');
  });

  it('search narrows the list and the export to names, or what they come through', async () => {
    mount();
    const region = await list();
    await userEvent.type(within(region).getByRole('searchbox', { name: 'Search what it holds' }), 'all employees');
    expect(names(region)).toEqual(['All Employees', 'Miro', 'Office']);
    expect(within(region).getByRole('button', { name: 'Export 3 to CSV' })).toBeInTheDocument();
  });

  it('the stacked card on the account opens the list on what it stands for, with a way back', async () => {
    mount();
    await userEvent.click(await screen.findByRole('button', { name: /^29 resources,/ }));
    const region = await list();
    expect(within(region).getByText(/Showing what the stacked card stands for/)).toBeInTheDocument();
    expect(pill('How', 'Direct')).toHaveAttribute('aria-pressed', 'true');
    expect(within(region).getByRole('button', { name: 'Export 29 to CSV' })).toBeInTheDocument();
    expect(screen.queryByText(/Click a stacked card/)).not.toBeInTheDocument();
    await userEvent.click(within(region).getByRole('button', { name: 'Show everything' }));
    expect(pill('How', 'Any')).toHaveAttribute('aria-pressed', 'true');
    expect(within(region).queryByText(/stacked card stands for/)).not.toBeInTheDocument();
  });

  it('a row opens its page; an ownership opens the group it is about', async () => {
    const { onOpenDetail } = mount();
    const region = await list();
    await userEvent.click(pill('What', 'Owner of'));
    await userEvent.click(within(region).getByRole('button', { name: 'Group 01' }));
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'group-01', 'Group 01');
    await userEvent.click(pill('What', 'Business roles'));
    await userEvent.click(within(region).getByRole('button', { name: 'All Employees' }));
    expect(onOpenDetail).toHaveBeenLastCalledWith('access-package', 'all-employees', 'All Employees');
  });

  it('a row a context owner may not open is named, not a link', async () => {
    const holdings = { ...HOLDINGS, holdings: HOLDINGS.holdings.map(r => (r.label === 'Reader' ? { ...r, accessible: false } : r)) };
    const { onOpenDetail } = mount({ holdings });
    const region = await list();
    await userEvent.click(pill('What', 'App roles'));
    expect(within(region).getByTitle('No access to details')).toHaveTextContent('Reader');
    expect(within(region).queryByRole('button', { name: /Reader/ })).not.toBeInTheDocument();
    await userEvent.click(within(region).getByRole('button', { name: 'Writer' }));
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'writer', 'Writer');
  });

  it('says so when it is cut short, and when nothing matches', async () => {
    mount({ holdings: { ...HOLDINGS, truncated: true } });
    const region = await list();
    expect(within(region).getByText(/Only the first 34 are listed/)).toBeInTheDocument();
    await userEvent.type(within(region).getByRole('searchbox'), 'zzz');
    expect(within(region).getByText(/Nothing matches/)).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Export 0 to CSV' })).toBeDisabled();
  });

  it('says so when it cannot be loaded', async () => {
    const authFetch = makeAuthFetch((url) => (String(url).includes('/holdings') ? undefined : GRAPH));
    renderWithProviders(h(AccessGraphView, { entityKind: 'user', entityId: 'carla', entityName: 'Carla Cash', authFetch }), { auth: { authFetch } });
    await waitFor(() => expect(screen.getByText(/What this account holds could not be loaded/)).toBeInTheDocument());
  });
});
