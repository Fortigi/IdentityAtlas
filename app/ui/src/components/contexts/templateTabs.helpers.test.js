import { describe, it, expect } from 'vitest';
import { tabOf, templateTabs, effectiveTab, rootsForTab, oneTreePerUnit } from './templateTabs.helpers';

const r = (id, contextCategory, targetType = 'Identity') => ({ id, contextCategory, targetType });
const ROOTS = [
  r('ou-ppl-1', 'OrganizationalUnit', 'Identity'),
  r('ou-ppl-2', 'OrganizationalUnit', 'Identity'),
  r('ou-acc', 'OrganizationalUnit', 'Principal'),
  r('app-1', 'LogicalApplication', 'Resource'),
  r('cat-1', 'Catalog', 'Resource'),
  r('cat-2', 'Catalog', 'Resource'),
  r('tag-1', 'Tag', 'Resource'),
];

describe('tabOf', () => {
  it('is the template, or Other for none or an unknown one', () => {
    expect(tabOf(r('a', 'Segment'))).toBe('Segment');
    expect(tabOf(r('a', null))).toBe('Other');
    expect(tabOf(r('a', 'Gadget'))).toBe('Other');
    expect(tabOf(undefined)).toBe('Other');
  });
});

describe('templateTabs', () => {
  it('lists the five templates in order with their counts, without Other when nothing is uncategorised', () => {
    expect(templateTabs(ROOTS)).toEqual([
      { key: 'OrganizationalUnit', label: 'Organisation', count: 3 },
      { key: 'LogicalApplication', label: 'Applications', count: 1 },
      { key: 'Catalog', label: 'Role portfolios', count: 2 },
      { key: 'Tag', label: 'Tags', count: 1 },
      { key: 'Segment', label: 'Segments', count: 0 },
    ]);
  });

  it('adds Other, last, once a root has no template', () => {
    const tabs = templateTabs([...ROOTS, r('x', null), r('y', 'Gadget')]);
    expect(tabs.at(-1)).toEqual({ key: 'Other', label: 'Other', count: 2 });
    expect(tabs).toHaveLength(6);
  });

  it('copes with no roots at all', () => {
    expect(templateTabs(undefined).map(t => t.count)).toEqual([0, 0, 0, 0, 0]);
  });

  it('puts a catalog on Role portfolios, not on Applications, though both hold resources', () => {
    expect(tabOf(r('c', 'Catalog', 'Resource'))).toBe('Catalog');
    expect(rootsForTab(ROOTS, 'Catalog').map(x => x.id)).toEqual(['cat-1', 'cat-2']);
    expect(rootsForTab(ROOTS, 'LogicalApplication').map(x => x.id)).toEqual(['app-1']);
  });
});

describe('effectiveTab', () => {
  const tabs = templateTabs([r('t', 'Tag'), r('s', 'Segment')]);

  it('keeps a chosen tab that exists, even an empty one', () => {
    expect(effectiveTab(tabs, 'OrganizationalUnit')).toBe('OrganizationalUnit');
  });

  it('falls back to the first tab with trees when nothing (or a vanished tab) is chosen', () => {
    expect(effectiveTab(tabs, null)).toBe('Tag');
    expect(effectiveTab(tabs, 'Other')).toBe('Tag');
  });

  it('falls back to Organisation when every tab is empty', () => {
    expect(effectiveTab(templateTabs([]), null)).toBe('OrganizationalUnit');
  });
});

describe('rootsForTab', () => {
  it('lists every kind of organisation tree in Organisation', () => {
    expect(rootsForTab(ROOTS, 'OrganizationalUnit').map(x => x.id)).toEqual(['ou-ppl-1', 'ou-ppl-2', 'ou-acc']);
  });

  it('lists the roots of every other tab as they are', () => {
    expect(rootsForTab(ROOTS, 'Tag').map(x => x.id)).toEqual(['tag-1']);
    expect(rootsForTab(ROOTS, 'LogicalApplication').map(x => x.id)).toEqual(['app-1']);
  });

  it('copes with no roots', () => {
    expect(rootsForTab(undefined, 'Tag')).toEqual([]);
    expect(rootsForTab(undefined, 'OrganizationalUnit')).toEqual([]);
  });

  it('folds a tree into its pair in Organisation only', () => {
    const tag = { ...r('tag-a', 'Tag', 'Resource'), sameUnitAs: [{ id: 'tag-b' }] };
    const tagPair = { ...r('tag-b', 'Tag', 'Identity'), sameUnitAs: [{ id: 'tag-a' }] };
    expect(rootsForTab([tag, tagPair], 'Tag').map(x => x.id)).toEqual(['tag-a', 'tag-b']);
  });
});

describe('oneTreePerUnit', () => {
  const link = (root, ...others) => ({ ...root, sameUnitAs: others.map(o => ({ id: o.id, targetType: o.targetType })) });
  const people = r('p', 'OrganizationalUnit', 'Identity');
  const accounts = r('a', 'OrganizationalUnit', 'Principal');
  const resources = r('x', 'OrganizationalUnit', 'Resource');

  it('keeps the people tree of a unit and folds its accounts and resources trees into it', () => {
    const roots = [link(resources, people, accounts), link(accounts, people, resources), link(people, accounts, resources)];
    expect(oneTreePerUnit(roots).map(x => x.id)).toEqual(['p']);
  });

  it('keeps accounts over resources when there are no people', () => {
    expect(oneTreePerUnit([link(resources, accounts), link(accounts, resources)]).map(x => x.id)).toEqual(['a']);
  });

  it('keeps the lower id between two trees of one kind', () => {
    const b = r('b', 'OrganizationalUnit', 'Identity');
    expect(oneTreePerUnit([link(b, people), link(people, b)]).map(x => x.id)).toEqual(['b']);
  });

  it('keeps a tree whose pair is not listed, or that has none, and an unknown kind after the known ones', () => {
    const odd = r('o', 'OrganizationalUnit', 'System');
    expect(oneTreePerUnit([link(resources, { id: 'gone', targetType: 'Identity' }), accounts, link(odd, accounts)]).map(x => x.id))
      .toEqual(['x', 'a']);
    expect(oneTreePerUnit(undefined)).toEqual([]);
  });
});
