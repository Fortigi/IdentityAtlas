import { describe, it, expect, vi } from 'vitest';
import { searchSections, resultCount, matchedLine, openAction } from './searchResults';

const empty = { total: 0, items: [] };
const answer = (over = {}) => ({
  q: 'finance',
  people: empty, accounts: empty, resources: empty, businessRoles: empty, contexts: empty,
  tags: empty, matrices: empty, reports: empty, systems: empty,
  peopleValues: [], accountValues: [],
  ...over,
});

describe('matchedLine', () => {
  it('names up to three matched attributes in plain words, the last path segment of a nested one', () => {
    expect(matchedLine(['mobilePhone', 'onPremises.employeeNumber', 'department', 'city']))
      .toBe('Found on mobile phone, employee number, department');
  });

  it('is null when nothing beyond the name matched', () => {
    expect(matchedLine([])).toBeNull();
    expect(matchedLine(undefined)).toBeNull();
  });
});

describe('searchSections', () => {
  it('is empty without an answer, and leaves out groups that found nothing', () => {
    expect(searchSections(null)).toEqual([]);
    expect(searchSections(answer())).toEqual([]);
  });

  it('puts attribute values above the people found, each opening the filtered list', () => {
    const [people] = searchSections(answer({
      peopleValues: [{ field: 'department', value: 'Finance', count: 84 }, { field: 'jobTitle', value: 'Finance lead', count: 1 }],
      people: { total: 1, items: [{ id: 'i1', displayName: 'Ann', jobTitle: 'Controller', department: 'Finance', matchedOn: [] }] },
    }));
    expect(people.label).toBe('People');
    expect(people.rows.map(r => r.label)).toEqual([
      '84 people where department is Finance', '1 person where job title is Finance lead', 'Ann',
    ]);
    expect(people.rows[0].action).toEqual({
      kind: 'list', entityType: 'identity', page: 'identities',
      preset: { filters: [{ field: 'department', value: 'Finance' }] },
    });
    expect(people.rows[2]).toMatchObject({ meta: 'Controller · Finance', matched: null, action: { kind: 'detail', type: 'identity', id: 'i1', name: 'Ann' } });
    expect(people.more).toBeNull();
  });

  it('offers "Show all" with the same search on every attribute when there are more than shown', () => {
    const [accounts] = searchSections(answer({
      accounts: { total: 104, items: [{ id: 'p1', displayName: 'fin-bot', principalType: 'ServicePrincipal', systemName: 'Entra ID', matchedOn: ['mobilePhone'] }] },
    }));
    expect(accounts.rows[0]).toMatchObject({ meta: 'ServicePrincipal · Entra ID', matched: 'Found on mobile phone', action: { type: 'user', id: 'p1' } });
    expect(accounts.more).toEqual({
      label: 'Show all 104',
      action: { kind: 'list', entityType: 'user', page: 'principals', preset: { search: 'finance', extendedSearch: true } },
    });
  });

  it('opens each kind where it lives', () => {
    const one = (id, extra = {}) => ({ total: 1, items: [{ id, displayName: id, ...extra }] });
    const sections = searchSections(answer({
      resources: one('r1', { resourceType: 'SharePointSite', systemName: 'SharePoint' }),
      businessRoles: one('b1'),
      contexts: one('c1', { contextType: 'Department', targetType: 'Identity' }),
      tags: one('t1', { targetType: 'Resource' }),
      matrices: one('m1', { filter: { rowType: 'identity' } }),
      reports: one('orphaned-accounts'),
      systems: one(3, { systemType: 'EntraID' }),
    }));
    const byKey = Object.fromEntries(sections.map(s => [s.key, s.rows[0]]));
    expect(sections.map(s => s.key)).toEqual(['resources', 'businessRoles', 'contexts', 'tags', 'matrices', 'reports', 'systems']);
    expect(byKey.resources).toMatchObject({ meta: 'Share Point Site · SharePoint', action: { type: 'resource' } });
    expect(byKey.businessRoles.action).toMatchObject({ type: 'access-package', id: 'b1' });
    expect(byKey.contexts).toMatchObject({ meta: 'Department · Identity', action: { type: 'context' } });
    expect(byKey.tags).toMatchObject({ meta: 'Tag · Resource', action: { type: 'context', id: 't1' } });
    expect(byKey.matrices.action).toEqual({ kind: 'matrix', row: { id: 'm1', filter: { rowType: 'identity' } } });
    expect(byKey.reports.action).toEqual({ kind: 'detail', type: 'report', id: 'orphaned-accounts', name: 'orphaned-accounts' });
    expect(byKey.systems).toMatchObject({ meta: 'EntraID', action: { kind: 'page', page: 'systems' } });
  });

  it('reads a value from an unlisted column as words, and a resource without a type as Resource', () => {
    const [accounts, resources] = searchSections(answer({
      accountValues: [{ field: 'costCenter', value: 'FIN', count: 2 }],
      resources: { total: 1, items: [{ id: 'r', displayName: 'r', resourceType: null, systemName: null }] },
    }));
    expect(accounts.rows[0].label).toBe('2 accounts where cost center is FIN');
    expect(resources.rows[0].meta).toBe('Resource');
  });
});

describe('resultCount', () => {
  it('adds up the totals of every group', () => {
    expect(resultCount(null)).toBe(0);
    expect(resultCount(answer({ people: { total: 3, items: [] }, reports: { total: 2, items: [] } }))).toBe(5);
  });
});

describe('openAction', () => {
  const handlers = () => ({ onNavigate: vi.fn(), onOpenDetail: vi.fn(), onOpenMatrix: vi.fn(), presetList: vi.fn() });

  it('opens a detail tab', () => {
    const h = handlers();
    openAction({ kind: 'detail', type: 'identity', id: 'i1', name: 'Ann' }, h);
    expect(h.onOpenDetail).toHaveBeenCalledWith('identity', 'i1', 'Ann');
    expect(h.onNavigate).not.toHaveBeenCalled();
  });

  it('opens a saved matrix', () => {
    const h = handlers();
    openAction({ kind: 'matrix', row: { id: 'm1' } }, h);
    expect(h.onOpenMatrix).toHaveBeenCalledWith({ id: 'm1' });
  });

  it('presets a list before opening it', () => {
    const h = handlers();
    openAction({ kind: 'list', entityType: 'user', page: 'principals', preset: { search: 'x' } }, h);
    expect(h.presetList).toHaveBeenCalledWith('user', { search: 'x' });
    expect(h.onNavigate).toHaveBeenCalledWith('principals');
  });

  it('opens a page without presetting anything', () => {
    const h = handlers();
    openAction({ kind: 'page', page: 'systems' }, h);
    expect(h.presetList).not.toHaveBeenCalled();
    expect(h.onNavigate).toHaveBeenCalledWith('systems');
  });
});
