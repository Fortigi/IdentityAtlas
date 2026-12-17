// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { fireEvent } from '@testing-library/react';
import AccessGraphCanvas from './AccessGraphCanvas';
import { layoutGraph, NODE_W, NODE_H } from './accessGraphLayout';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';

const ENTRA = 'principal:entra';
const AD = 'principal:ad';
const n = (key, label, extra) => ({ key, kind: key.split(':')[0], id: key.split(':')[1], label, type: 'User', ...extra });
// Centred on Carla's Entra account; the walk crossed to her AD account from there.
const GRAPH = {
  focus: ENTRA,
  nodes: [n(ENTRA, 'Carla Cash', { system: 'EntraID' }), n(AD, 'Carla Cash AD', { system: 'Active Directory' }),
    { key: 'resource:g', kind: 'resource', id: 'g', label: 'AD-Finance', type: 'Group', system: 'Active Directory' }],
  edges: [
    { from: ENTRA, to: AD, rel: 'synced', source: AD },
    { from: AD, to: 'resource:g', rel: 'direct' },
  ],
};

function mount(graph = GRAPH) {
  const layout = layoutGraph(graph);
  const view = renderWithProviders(h(AccessGraphCanvas, { graph, layout, selected: null, active: null, isDark: false, onSelect: vi.fn(), onHover: vi.fn() }));
  return { layout, ...view };
}

describe('AccessGraphCanvas — a synced pair', () => {
  it('marks the source and the synced copy on their cards', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Carla Cash AD, Account · Active Directory, source' })).toHaveTextContent('Source');
    expect(screen.getByRole('button', { name: 'Carla Cash, Account · EntraID, synced copy' })).toHaveTextContent('Synced copy');
    expect(screen.getByRole('button', { name: 'AD-Finance, Group · Active Directory' })).not.toHaveTextContent(/Source|Synced copy/);
  });

  it('draws the line down from the source card into the copy card', () => {
    const { layout, container } = mount();
    const src = layout.pos.get(AD);
    const copy = layout.pos.get(ENTRA);
    const d = [...container.querySelectorAll('path')].map(p => p.getAttribute('d')).find(x => x.startsWith(`M ${src.x + NODE_W / 2} ${src.y + NODE_H}`));
    expect(d).toBeDefined();
    expect(d).toContain(`${copy.x + NODE_W / 2} ${copy.y - 3}`);
  });

  it('names the line by where the account is synced from when it lights up', () => {
    const layout = layoutGraph(GRAPH);
    renderWithProviders(h(AccessGraphCanvas, { graph: GRAPH, layout, selected: null, active: AD, isDark: true, onSelect: vi.fn(), onHover: vi.fn() }));
    expect(screen.getByText('Synced from Active Directory')).toBeInTheDocument();
  });

  it('reports hovering and clicking a card', () => {
    const onHover = vi.fn();
    const onSelect = vi.fn();
    const layout = layoutGraph(GRAPH);
    renderWithProviders(h(AccessGraphCanvas, { graph: GRAPH, layout, selected: AD, active: null, isDark: false, onSelect, onHover }));
    const card = screen.getByRole('button', { name: /^Carla Cash AD,/ });
    fireEvent.mouseEnter(card);
    fireEvent.click(card);
    expect(onHover).toHaveBeenCalledWith(AD);
    expect(onSelect).toHaveBeenCalledWith(AD);
  });
});

describe('AccessGraphCanvas — what a context holds', () => {
  it('badges a context with the kind of its members and says it under the name', () => {
    const graph = {
      focus: 'context:ppl',
      nodes: [
        { key: 'context:ppl', kind: 'context', id: 'ppl', label: 'Zero Trust', type: 'OrgUnit', holds: 'Identity' },
        { key: 'context:res', kind: 'context', id: 'res', label: 'Zero Trust', type: 'OrgUnit', holds: 'Resource' },
        { key: 'context:old', kind: 'context', id: 'old', label: 'Platform', type: 'Department' },
      ],
      edges: [{ from: 'context:res', to: 'context:ppl', rel: 'same', source: 'context:ppl' }, { from: 'context:ppl', to: 'context:old', rel: 'inContext' }],
    };
    mount(graph);
    expect(screen.getByRole('button', { name: 'Zero Trust, Org Unit · people' }).querySelector('[data-testid="holds-badge"]').dataset.holds).toBe('people');
    expect(screen.getByRole('button', { name: 'Zero Trust, Org Unit · resources' }).querySelector('[data-testid="holds-badge"]').dataset.holds).toBe('resources');
    expect(screen.getByRole('button', { name: 'Platform, Department' }).querySelector('[data-testid="holds-badge"]')).toBeNull();
  });
});
