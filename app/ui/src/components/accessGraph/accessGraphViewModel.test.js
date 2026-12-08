import { describe, it, expect } from 'vitest';
import { viewOf } from './accessGraphViewModel';

const node = (key, extra = {}) => ({ key, kind: key.split(':')[0], id: key.split(':')[1], label: key, ...extra });
const DATA = {
  focus: 'resource:g',
  nodes: [node('resource:g', { type: 'Group' }), node('principal:a'), node('resource:r'),
    { key: 'cluster:up:resource:g:direct', kind: 'cluster', anchor: 'resource:g', rel: 'direct', side: 'up', memberKind: 'principal', count: 40, sample: [] }],
  edges: [
    { from: 'principal:a', to: 'resource:g', rel: 'owner' },
    { from: 'cluster:up:resource:g:direct', to: 'resource:g', rel: 'direct' },
    { from: 'resource:g', to: 'resource:r', rel: 'direct' },
  ],
};

describe('viewOf', () => {
  it('lists each relation once, for the legend, from what the API sent', () => {
    expect(viewOf(DATA, new Set(), new Set(['owner'])).rels).toEqual(['owner', 'direct']);
  });

  it('hides a switched-off relation and what only it reached', () => {
    const v = viewOf(DATA, new Set(), new Set(['owner']));
    expect(v.graph.nodes.map(n => n.key)).not.toContain('principal:a');
    expect(v.layout.pos.has('principal:a')).toBe(false);
  });

  it('knows whether any stacked card is left to list', () => {
    expect(viewOf(DATA, new Set(), new Set()).hasClusters).toBe(true);
    expect(viewOf(DATA, new Set(), new Set(['direct'])).hasClusters).toBe(false);
  });

  it('names the resource an ownership record was centred on, and nothing otherwise', () => {
    expect(viewOf({ ...DATA, ownershipRecord: 'resource:own' }, new Set(), new Set()).owned.key).toBe('resource:g');
    expect(viewOf(DATA, new Set(), new Set()).owned).toBeNull();
  });

  it('carries the notes for the drawn graph', () => {
    expect(Array.isArray(viewOf(DATA, new Set(), new Set()).findings)).toBe(true);
  });
});
