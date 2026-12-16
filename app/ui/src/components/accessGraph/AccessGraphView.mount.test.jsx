// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { createElement as h } from 'react';
import AccessGraphView from './AccessGraphView';
import { accessGraphUrl } from './accessGraphPresentation';
import EntityDetailPage from '@ui/components/EntityDetailPage';
import { AccessGraphSection } from '@ui/components/contexts/page/PageSections';
import { SharedViewContext } from '@ui/contexts/SharedViewContext';
import { ContextOwnerScopeContext } from '@ui/contexts/ContextOwnerScopeContext';
import { renderWithProviders, makeAuthFetch, screen, waitFor, userEvent, within } from '@ui/test-utils/renderWithProviders';

const F = 'resource:ff';
const node = (key, label, extra = {}) => ({ key, kind: key.split(':')[0], id: key.split(':')[1], label, ...extra });
const GRAPH = {
  focus: F,
  truncated: false,
  summary: { Direct: 3, Indirect: 120, Eligible: 1 },
  nodes: [
    node(F, 'CA-Exclude', { type: 'Group', system: 'Entra ID' }),
    node('principal:ines', 'Ines Varga', { type: 'User', photo: 'data:image/jpeg;base64,SW5lcw==' }),
    node('resource:sd', 'Team-ServiceDesk', { type: 'Group' }),
    node('resource:all', 'CA-All', { type: 'Group' }),
    { key: 'cluster:up:resource:sd:direct', kind: 'cluster', side: 'up', anchor: 'resource:sd', rel: 'direct', memberKind: 'principal', count: 111,
      sample: [{ key: 'principal:aiko', id: 'aiko', label: 'Aiko Tanaka', type: 'User' }] },
  ],
  edges: [
    { from: 'principal:ines', to: F, rel: 'direct' },
    { from: 'principal:ines', to: 'resource:sd', rel: 'direct' },
    { from: 'resource:sd', to: F, rel: 'direct' },
    { from: 'cluster:up:resource:sd:direct', to: 'resource:sd', rel: 'direct' },
    { from: F, to: 'resource:all', rel: 'eligible' },
  ],
};
const SD_GRAPH = { focus: 'resource:sd', truncated: true, summary: null, nodes: [node('resource:sd', 'Team-ServiceDesk', { type: 'Group' })], edges: [] };

const SD_LIST = { members: [{ key: 'principal:bo', kind: 'principal', id: 'bo', label: 'Bo Berg', type: 'User' }, { key: 'principal:aiko', kind: 'principal', id: 'aiko', label: 'Aiko Tanaka', type: 'ServicePrincipal' }], truncated: false };

function mount({ authFetch = makeAuthFetch({ '/api/access-graph/resource/sd/cluster': SD_LIST, '/api/access-graph/resource/sd': SD_GRAPH, '/api/access-graph/resource/ff': GRAPH }), onOpenDetail = vi.fn() } = {}) {
  renderWithProviders(h(AccessGraphView, { entityKind: 'resource', entityId: 'ff', entityName: 'CA-Exclude', authFetch, onOpenDetail }), { auth: { authFetch } });
  return { authFetch, onOpenDetail };
}
const nodeButton = (name) => screen.findByRole('button', { name: new RegExp(`^${name},`) });
const lastUrl = (authFetch) => String(authFetch.mock.calls.at(-1)[0]);

describe('accessGraphUrl', () => {
  it('asks for the kind, id and every option', () => {
    expect(accessGraphUrl({ kind: 'principal', id: 'a b' }, { depth: 4, persons: true, systems: true }))
      .toBe('/api/access-graph/principal/a%20b?depth=4&persons=true&systems=true');
    // Systems are off unless asked for.
    expect(accessGraphUrl({ kind: 'resource', id: 'x' }, { depth: 1, persons: false })).toBe('/api/access-graph/resource/x?depth=1&persons=false&systems=false');
  });
});

describe('AccessGraphView', () => {
  it('draws every node with its kind, the holder counts and the notes', async () => {
    mount();
    expect(await nodeButton('Ines Varga')).toHaveAccessibleName('Ines Varga, Account');
    expect(await nodeButton('Team-ServiceDesk')).toBeInTheDocument();
    expect(await nodeButton('111 accounts')).toBeInTheDocument();
    expect(screen.getByText('WHO ENDS UP WITH IT')).toBeInTheDocument();
    expect(screen.getByText('WHAT IT GIVES')).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ines Varga gets it 2 ways.' })).toBeInTheDocument();
  });

  it('shows the profile photo on an account that has one, and the kind icon where there is none or it breaks', async () => {
    mount();
    const ines = await nodeButton('Ines Varga');
    const img = ines.querySelector('img');
    expect(img).toHaveAttribute('src', 'data:image/jpeg;base64,SW5lcw==');
    expect((await nodeButton('Team-ServiceDesk')).querySelector('img')).toBeNull();
    fireEvent.error(img);
    expect(ines.querySelector('img')).toBeNull();
    expect(ines.querySelector('svg')).not.toBeNull();
  });

  it('draws the graph in a zoomable box', async () => {
    mount();
    await nodeButton('Ines Varga');
    await userEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(screen.getByRole('button', { name: 'Zoom to 100%, now 80%' })).toBeInTheDocument();
  });

  it('clicking a node shows how it reaches the focus, every path', async () => {
    mount();
    await userEvent.click(await nodeButton('Ines Varga'));
    expect(screen.getByText('Direct — one step, 2 paths')).toBeInTheDocument();
    expect(screen.getByText('HOW IT REACHES CA-EXCLUDE')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close details' }));
    expect(screen.queryByText('Direct — one step, 2 paths')).not.toBeInTheDocument();
  });

  it('a note selects the node it is about', async () => {
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Ines Varga gets it 2 ways.' }));
    expect(screen.getByText('Direct — one step, 2 paths')).toBeInTheDocument();
  });

  it('a cluster shows a few of its accounts in the graph, then folds back', async () => {
    mount();
    await userEvent.click(await nodeButton('111 accounts'));
    await userEvent.click(screen.getByRole('button', { name: 'Show 1 in the graph' }));
    expect(await nodeButton('Aiko Tanaka')).toBeInTheDocument();
    expect(await nodeButton('110 more accounts')).toBeInTheDocument();
  });

  it('opens one step out, both ways, with no direction to pick; the options are asked of the API', async () => {
    const { authFetch } = mount();
    await nodeButton('Ines Varga');
    expect(String(authFetch.mock.calls[0][0])).toBe('/api/access-graph/resource/ff?depth=1&persons=false&systems=false');
    expect(screen.getByRole('button', { name: '1 step' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('group', { name: 'Show' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Who has it' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(lastUrl(authFetch)).toContain('depth=4'));
    await userEvent.click(screen.getByRole('button', { name: 'Persons behind accounts' }));
    await waitFor(() => expect(lastUrl(authFetch)).toContain('persons=true'));
  });

  it('the Systems toggle asks for the systems and draws each as a card with In system lines', async () => {
    const sysNode = (side) => ({ key: `system:${side}:e`, kind: 'system', id: 'e', label: 'Entra ID', type: 'EntraID', system: null });
    const SYS_GRAPH = {
      ...GRAPH,
      nodes: [...GRAPH.nodes, sysNode('up'), sysNode('down')],
      edges: [...GRAPH.edges, { from: 'system:up:e', to: 'principal:ines', rel: 'inSystem' }, { from: F, to: 'system:down:e', rel: 'inSystem' }],
    };
    const authFetch = makeAuthFetch((url) => (String(url).includes('systems=true') ? SYS_GRAPH : GRAPH));
    const { onOpenDetail } = mount({ authFetch });
    await nodeButton('Ines Varga');
    const toggle = screen.getByRole('button', { name: 'Systems' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: /^Entra ID,/ })).not.toBeInTheDocument();
    await userEvent.click(toggle);
    await waitFor(() => expect(lastUrl(authFetch)).toContain('systems=true'));
    expect(screen.getByRole('button', { name: 'Systems' })).toHaveAttribute('aria-pressed', 'true');
    const cards = await screen.findAllByRole('button', { name: 'Entra ID, System · EntraID' });
    expect(cards).toHaveLength(2);
    // The legend names the new line, and hiding it takes the system cards away.
    const legend = screen.getByRole('group', { name: 'Relations shown' });
    await userEvent.click(within(legend).getByRole('button', { name: 'In system' }));
    expect(screen.queryByRole('button', { name: /^Entra ID,/ })).not.toBeInTheDocument();
    expect(onOpenDetail).not.toHaveBeenCalled();
  });

  it('the legend hides a relation, and what only it reached', async () => {
    mount();
    await nodeButton('CA-All');
    const legend = screen.getByRole('group', { name: 'Relations shown' });
    await userEvent.click(within(legend).getByRole('button', { name: 'Eligible' }));
    expect(screen.queryByRole('button', { name: /^CA-All,/ })).not.toBeInTheDocument();
    expect(within(legend).getByRole('button', { name: 'Eligible' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('centres on another node, says it is too large, and goes back', async () => {
    const { authFetch } = mount();
    await userEvent.click(await nodeButton('Team-ServiceDesk'));
    await userEvent.click(screen.getByRole('button', { name: 'Centre the graph here' }));
    await waitFor(() => expect(lastUrl(authFetch)).toContain('/api/access-graph/resource/sd'));
    expect(await screen.findByText(/too large to draw whole/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to CA-Exclude' }));
    expect(await nodeButton('Ines Varga')).toBeInTheDocument();
  });

  it('opens a node\'s page with the detail kind it belongs to', async () => {
    const { onOpenDetail } = mount();
    await userEvent.click(await nodeButton('Ines Varga'));
    await userEvent.click(screen.getByRole('button', { name: 'Open its page' }));
    expect(onOpenDetail).toHaveBeenCalledWith('user', 'ines', 'Ines Varga');
  });

  it('a node a context owner may not open is named, with no way to open it or centre on it', async () => {
    const marked = { ...GRAPH, nodes: GRAPH.nodes.map(n => (n.key === 'principal:ines' ? { ...n, accessible: false } : n)) };
    const { onOpenDetail } = mount({ authFetch: makeAuthFetch({ '/api/access-graph/resource/ff': marked }) });
    await userEvent.click(await nodeButton('Ines Varga'));
    expect(screen.getByText('No access to details.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open its page' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Centre the graph here' })).not.toBeInTheDocument();
    expect(onOpenDetail).not.toHaveBeenCalled();
  });

  it('a stacked card keeps the marks: a member opened into the graph, and one in the list, the owner may not open', async () => {
    const marked = { ...GRAPH, nodes: GRAPH.nodes.map(n => (n.kind === 'cluster' ? { ...n, sample: n.sample.map(x => ({ ...x, accessible: false })) } : n)) };
    const list = { ...SD_LIST, members: SD_LIST.members.map(m => (m.id === 'bo' ? { ...m, accessible: false } : m)) };
    mount({ authFetch: makeAuthFetch({ '/api/access-graph/resource/sd/cluster': list, '/api/access-graph/resource/ff': marked }) });
    await userEvent.click(await nodeButton('111 accounts'));
    const table = await screen.findByRole('table');
    expect(await within(table).findByText('Bo Berg')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Bo Berg' })).not.toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Aiko Tanaka' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show 1 in the graph' }));
    await userEvent.click(await nodeButton('Aiko Tanaka'));
    expect(screen.getByText('No access to details.')).toBeInTheDocument();
  });

  it('an ownership record says which group it owns; the graph is that group\'s', async () => {
    const authFetch = makeAuthFetch({ '/api/access-graph/resource/own': { ...GRAPH, ownershipRecord: 'resource:own' } });
    renderWithProviders(h(AccessGraphView, { entityKind: 'resource', entityId: 'own', entityName: 'CA-Exclude owners', authFetch }), { auth: { authFetch } });
    expect(await nodeButton('Ines Varga')).toBeInTheDocument();
    const note = screen.getByText(/is the ownership of/);
    expect(note).toHaveTextContent('CA-Exclude owners is the ownership of CA-Exclude. The graph is centred on that group');
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
  });

  it('an ordinary resource has no ownership note', async () => {
    mount();
    await nodeButton('Ines Varga');
    expect(screen.queryByText(/is the ownership of/)).not.toBeInTheDocument();
  });

  it('with stacked cards on the graph, says a full list is there', async () => {
    mount();
    expect(await screen.findByText(/Click a stacked card in the graph to list everything/)).toBeInTheDocument();
  });

  it('a stacked card lists all its members under the graph, sortable and exportable', async () => {
    const { authFetch, onOpenDetail } = mount();
    await userEvent.click(await nodeButton('111 accounts'));
    expect(screen.getByText('The full list is under the graph, with an export to CSV.')).toBeInTheDocument();
    expect(await screen.findByText('Who has Team-ServiceDesk — Direct')).toBeInTheDocument();
    expect(authFetch.mock.calls.some(([u]) => String(u) === '/api/access-graph/resource/sd/cluster?side=up&rel=direct&kind=principal')).toBe(true);
    const table = screen.getByRole('table');
    // The header row holds the sort buttons; the names are the body rows' links.
    const [head, body] = within(table).getAllByRole('rowgroup');
    expect(within(head).getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending');
    const names = within(body).getAllByRole('button').map(b => b.textContent);
    expect(names).toEqual(['Aiko Tanaka', 'Bo Berg']);
    expect(within(table).getByText('Service Principal')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: 'Bo Berg' }));
    expect(onOpenDetail).toHaveBeenCalledWith('user', 'bo', 'Bo Berg');
  });

  it('says when the list is cut short', async () => {
    mount({ authFetch: makeAuthFetch({ '/api/access-graph/resource/sd/cluster': { ...SD_LIST, truncated: true }, '/api/access-graph/resource/ff': GRAPH }) });
    await userEvent.click(await nodeButton('111 accounts'));
    expect(await screen.findByText('Only the first 2 are listed.')).toBeInTheDocument();
  });

  it('a list that fails to load says so', async () => {
    mount({ authFetch: makeAuthFetch({ '/api/access-graph/resource/ff': GRAPH }) });
    await userEvent.click(await nodeButton('111 accounts'));
    expect(await screen.findByText(/The list could not be loaded/)).toBeInTheDocument();
  });

  it('an account shows where it belongs: its context opens the context page; both can be the centre', async () => {
    const graph = {
      focus: 'principal:ines', truncated: false, summary: null,
      nodes: [node('principal:ines', 'Ines Varga', { type: 'User' }), node('context:fin', 'Finance', { type: 'Department' }), node('principal:boss', 'Bo Boss', { type: 'User' })],
      edges: [{ from: 'principal:ines', to: 'context:fin', rel: 'inContext' }, { from: 'principal:ines', to: 'principal:boss', rel: 'manager' }],
    };
    const authFetch = makeAuthFetch({ '/api/access-graph/principal/ines': graph });
    const onOpenDetail = vi.fn();
    renderWithProviders(h(AccessGraphView, { entityKind: 'user', entityId: 'ines', entityName: 'Ines Varga', authFetch, onOpenDetail }), { auth: { authFetch } });
    expect(await screen.findByText('WHAT IT GIVES · WHERE IT BELONGS')).toBeInTheDocument();
    await userEvent.click(await nodeButton('Finance'));
    expect(screen.getByText('In context — one step')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Centre the graph here' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open its page' }));
    expect(onOpenDetail).toHaveBeenCalledWith('context', 'fin', 'Finance');
    await userEvent.click(await nodeButton('Bo Boss'));
    expect(screen.getByText('Reports to — one step')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Centre the graph here' })).toBeInTheDocument();
    // The manager sits left of the account, one row above it.
    const box = (name) => screen.getByRole('button', { name: new RegExp(`^${name},`) }).style;
    expect(parseFloat(box('Bo Boss').left)).toBeLessThan(parseFloat(box('Ines Varga').left));
    expect(parseFloat(box('Ines Varga').top) - parseFloat(box('Bo Boss').top)).toBe(54);
    // Centred on the context, and back on the account, the graph stays one step out.
    await userEvent.click(await nodeButton('Finance'));
    await userEvent.click(screen.getByRole('button', { name: 'Centre the graph here' }));
    await waitFor(() => expect(authFetch.mock.calls.map(([u]) => String(u)).filter(u => !u.includes('/holdings')).at(-1)).toContain('/context/fin?depth=1&'));
    await userEvent.click(screen.getByRole('button', { name: /^Back to/ }));
    await waitFor(() => expect(authFetch.mock.calls.map(([u]) => String(u)).filter(u => !u.includes('/holdings')).at(-1)).toContain('/principal/ines?depth=1&'));
  });

  it('a context at the centre: who answers above, where it sits left, sub-units below, members right; one step', async () => {
    const graph = {
      focus: 'context:fin', truncated: false, summary: null,
      nodes: [node('context:fin', 'Finance', { type: 'Department' }), node('principal:ines', 'Ines Varga', { type: 'User' }),
        node('context:ap', 'Accounts Payable', { type: 'Department' }), node('context:org', 'Contoso', { type: 'Department' })],
      edges: [{ from: 'principal:ines', to: 'context:fin', rel: 'inContext' }, { from: 'principal:ines', to: 'context:fin', rel: 'accountable' },
        { from: 'context:ap', to: 'context:fin', rel: 'inContext' }, { from: 'context:fin', to: 'context:org', rel: 'inContext' }],
    };
    const authFetch = makeAuthFetch({ '/api/access-graph/context/fin': graph });
    renderWithProviders(h(AccessGraphView, { entityKind: 'context', entityId: 'fin', entityName: 'Finance', authFetch, onOpenDetail: vi.fn() }), { auth: { authFetch } });
    expect(await screen.findByText('WHO ANSWERS FOR IT')).toBeInTheDocument();
    for (const caption of ['WHERE IT SITS', 'SUB-UNITS']) expect(screen.getByText(caption)).toBeInTheDocument();
    // Her only member is Accountable as well: she sits above, so there is no Members part.
    expect(screen.queryByText('MEMBERS')).not.toBeInTheDocument();
    expect(String(authFetch.mock.calls[0][0])).toContain('depth=1');
    const at = (name) => parseFloat(screen.getByRole('button', { name: new RegExp(`^${name},`) }).style.left);
    expect(at('Contoso')).toBeLessThan(at('Finance'));
    await userEvent.click(await nodeButton('Ines Varga'));
    expect(screen.getByText('2 paths', { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText('Accountable').length).toBeGreaterThan(0);
    await userEvent.click(await nodeButton('Accounts Payable'));
    expect(screen.getByRole('button', { name: 'Centre the graph here' })).toBeInTheDocument();
  });

  it('without contexts or a manager the right side is only what it gives', async () => {
    mount();
    expect(await screen.findByText('WHAT IT GIVES')).toBeInTheDocument();
  });

  it('says so when the graph cannot be loaded', async () => {
    mount({ authFetch: makeAuthFetch({}) });
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
  });
});

describe('EntityDetailPage — which graph the Relationships tab draws', () => {
  const data = { attributes: { displayName: 'CA-Exclude' }, assignmentByType: { Direct: 1 } };
  function page(features, { shared = false, ownerScope = null } = {}) {
    const authFetch = makeAuthFetch({ '/api/access-graph/resource/ff': GRAPH });
    const wrap = (el) => h(SharedViewContext.Provider, { value: shared }, h(ContextOwnerScopeContext.Provider, { value: ownerScope }, el));
    renderWithProviders(wrap(h(EntityDetailPage, {
      entityKind: 'resource', entityId: 'ff', authFetch, cachedData: { core: data }, fetchData: vi.fn(),
      getGraphRootExtras: () => ({}), graphCenterLabel: 'Resource', initialTab: 'relationships',
      getTabs: () => [{ key: 'attributes', label: 'Attributes' }, { key: 'relationships', label: 'Relationships' }],
      getAttributeEntries: () => [], renderHeader: () => null, entityLabel: 'resource', onClose: vi.fn(), onOpenDetail: vi.fn(),
    })), { auth: { authFetch }, features });
    return authFetch;
  }

  it('the access graph when the flag is on', async () => {
    const authFetch = page({ accessGraph: true });
    expect(await nodeButton('Ines Varga')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Depth' })).getByRole('button', { name: 'All' })).toBeInTheDocument();
    expect(lastUrl(authFetch)).toContain('/api/access-graph/resource/ff');
  });

  it('the access graph on a context owner\'s page too (the API marks what they may open)', async () => {
    const authFetch = page({ accessGraph: true }, { shared: true, ownerScope: new Set(['fin']) });
    expect(await nodeButton('Ines Varga')).toBeInTheDocument();
    expect(lastUrl(authFetch)).toContain('/api/access-graph/resource/ff');
    // Two steps out at most: the API refuses more for an owner.
    const depth = within(screen.getByRole('group', { name: 'Depth' })).getAllByRole('button').map(b => b.textContent);
    expect(depth).toEqual(['1 step', '2 steps']);
  });

  it('not yet for a share link\'s recipient: the radial graph, without asking for the access graph', async () => {
    const authFetch = page({ accessGraph: true }, { shared: true });
    await waitFor(() => expect(document.getElementById('eg-grad-center')).not.toBeNull()); // the radial graph
    expect(authFetch.mock.calls.some(([u]) => String(u).includes('/api/access-graph'))).toBe(false);
  });

  it('the radial graph when it is off, without asking for the access graph', async () => {
    const authFetch = page({});
    expect(await screen.findByText(/Click a node in the graph to fan it out/)).toBeInTheDocument();
    expect(authFetch.mock.calls.some(([u]) => String(u).includes('/api/access-graph'))).toBe(false);
  });
});

describe('a context page — the Access graph section', () => {
  const graph = { focus: 'context:fin', truncated: false, summary: null, edges: [], nodes: [node('context:fin', 'Finance', { type: 'Department' })] };
  function section(features) {
    const authFetch = makeAuthFetch({ '/api/access-graph/context/fin': graph });
    renderWithProviders(h(AccessGraphSection, { contextId: 'fin', name: 'Finance', authFetch, onOpenDetail: vi.fn() }), { auth: { authFetch }, features });
    return authFetch;
  }

  it('is open, centred on the context, when the flag is on', async () => {
    const authFetch = section({ accessGraph: true });
    expect(screen.getByRole('button', { name: /Access graph/ })).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(authFetch.mock.calls.some(([u]) => String(u).startsWith('/api/access-graph/context/fin?'))).toBe(true));
  });

  it('is not there while the flag is off', () => {
    const authFetch = section({});
    expect(screen.queryByRole('region', { name: 'Access graph' })).not.toBeInTheDocument();
    expect(authFetch).not.toHaveBeenCalled();
  });
});
