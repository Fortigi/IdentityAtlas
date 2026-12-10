import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SORT, UNUSED_AFTER_DAYS, ariaSortOf, bulkDeleteMessage, isUnused, nextSort, sortMatrices, visibleMatrices,
} from './openMatrixListModel';

// Names, makers and dates deliberately disagree on order, so sorting on one
// column can never pass by accident on another's order.
const rows = [
  { id: 'a', name: 'beta',  createdBy: 'zoe@example.com',  updatedBy: 'ann@example.com', createdAt: '2026-03-01T10:00:00Z', updatedAt: '2026-09-01T10:00:00Z', mine: false, shared: true },
  { id: 'b', name: 'Alpha', createdBy: 'ann@example.com',  updatedBy: 'ann@example.com', createdAt: '2026-05-01T10:00:00Z', updatedAt: '2026-06-01T10:00:00Z', mine: true,  shared: false },
  { id: 'c', name: 'gamma', createdBy: null,               updatedBy: null,              createdAt: '2026-01-01T10:00:00Z', updatedAt: null,                   mine: false, shared: false, description: 'Quarterly finance review' },
];
const ids = list => list.map(row => row.id);

describe('nextSort / ariaSortOf', () => {
  it('starts another column ascending and flips the current one', () => {
    expect(nextSort({ key: 'name', dir: 'asc' }, 'createdAt')).toEqual({ key: 'createdAt', dir: 'asc' });
    expect(nextSort({ key: 'name', dir: 'desc' }, 'createdAt')).toEqual({ key: 'createdAt', dir: 'asc' });
    expect(nextSort({ key: 'name', dir: 'asc' }, 'name')).toEqual({ key: 'name', dir: 'desc' });
    expect(nextSort({ key: 'name', dir: 'desc' }, 'name')).toEqual({ key: 'name', dir: 'asc' });
  });

  it('names the sorted column and its direction for assistive tech', () => {
    expect(ariaSortOf({ key: 'name', dir: 'asc' }, 'name')).toBe('ascending');
    expect(ariaSortOf({ key: 'name', dir: 'desc' }, 'name')).toBe('descending');
    expect(ariaSortOf({ key: 'name', dir: 'desc' }, 'createdAt')).toBe('none');
  });
});

describe('sortMatrices', () => {
  it('sorts names without regard to case, by default', () => {
    // A plain code-point sort would put "Alpha" first too, but "beta" AFTER
    // "gamma" is impossible either way; the capital is what tells them apart
    // when it is the lower-case name that should lead.
    const mixed = [{ id: 1, name: 'beta' }, { id: 2, name: 'Zulu' }, { id: 3, name: 'alpha' }];
    expect(ids(sortMatrices(mixed))).toEqual([3, 1, 2]);
    expect(ids(sortMatrices(rows, DEFAULT_SORT))).toEqual(['b', 'a', 'c']);
  });

  it('sorts by date in both directions', () => {
    expect(ids(sortMatrices(rows, { key: 'createdAt', dir: 'asc' }))).toEqual(['c', 'a', 'b']);
    expect(ids(sortMatrices(rows, { key: 'createdAt', dir: 'desc' }))).toEqual(['b', 'a', 'c']);
  });

  it('compares dates as moments, not as text', () => {
    // As strings "2026-10…" sorts before "2026-9…"; as dates it is later.
    const odd = [{ id: 'late', createdAt: '2026-10-01' }, { id: 'early', createdAt: '2026-9-01' }];
    expect(ids(sortMatrices(odd, { key: 'createdAt', dir: 'asc' }))).toEqual(['early', 'late']);
  });

  it('keeps a row without a value last in both directions', () => {
    expect(ids(sortMatrices(rows, { key: 'createdBy', dir: 'asc' }))).toEqual(['b', 'a', 'c']);
    expect(ids(sortMatrices(rows, { key: 'createdBy', dir: 'desc' }))).toEqual(['a', 'b', 'c']);
    expect(ids(sortMatrices(rows, { key: 'updatedAt', dir: 'asc' }))).toEqual(['b', 'a', 'c']);
    expect(ids(sortMatrices(rows, { key: 'updatedAt', dir: 'desc' }))).toEqual(['a', 'b', 'c']);
  });

  it('falls back to the name for an unknown column, and leaves its input alone', () => {
    const before = ids(rows);
    expect(ids(sortMatrices(rows, { key: 'nope', dir: 'asc' }))).toEqual(['b', 'a', 'c']);
    expect(ids(rows)).toEqual(before);
  });
});

describe('visibleMatrices', () => {
  it('shows everything, sorted by name, when nothing narrows it', () => {
    expect(ids(visibleMatrices(rows))).toEqual(['b', 'a', 'c']);
  });

  it('searches the name, ignoring case and surrounding spaces', () => {
    expect(ids(visibleMatrices(rows, { search: '  ALPH ' }))).toEqual(['b']);
  });

  it('searches the maker, the last changer and the description', () => {
    expect(ids(visibleMatrices(rows, { search: 'zoe@' }))).toEqual(['a']);
    // ann made b and last changed a: both, not just the one she created.
    expect(ids(visibleMatrices(rows, { search: 'ann@' }))).toEqual(['b', 'a']);
    expect(ids(visibleMatrices(rows, { search: 'finance' }))).toEqual(['c']);
    expect(visibleMatrices(rows, { search: 'nothing-like-this' })).toEqual([]);
  });

  it('keeps only the caller\'s own with "Only mine", combined with the search', () => {
    expect(ids(visibleMatrices(rows, { onlyMine: true }))).toEqual(['b']);
    expect(visibleMatrices(rows, { onlyMine: true, search: 'beta' })).toEqual([]);
  });

  it('applies the chosen sort to what is left', () => {
    expect(ids(visibleMatrices(rows, { search: 'a', sort: { key: 'createdAt', dir: 'asc' } }))).toEqual(['c', 'a', 'b']);
  });
});

describe('isUnused / "Not opened in 90 days"', () => {
  const NOW = new Date('2026-12-08T12:00:00Z').getTime();
  const DAY = 24 * 60 * 60 * 1000;
  const openedDaysAgo = days => ({ lastOpenedAt: new Date(NOW - days * DAY).toISOString() });

  it('draws the line at exactly the limit: on it is still in use, a moment past is not', () => {
    expect(UNUSED_AFTER_DAYS).toBe(90);
    expect(isUnused(openedDaysAgo(90), NOW)).toBe(false);
    expect(isUnused({ lastOpenedAt: new Date(NOW - 90 * DAY - 1).toISOString() }, NOW)).toBe(true);
    expect(isUnused(openedDaysAgo(1), NOW)).toBe(false);
    expect(isUnused(openedDaysAgo(400), NOW)).toBe(true);
  });

  it('counts a matrix with no open on record as unused', () => {
    expect(isUnused({ lastOpenedAt: null }, NOW)).toBe(true);
    expect(isUnused({}, NOW)).toBe(true);
  });

  it('measures against the present when no moment is given', () => {
    expect(isUnused({ lastOpenedAt: new Date().toISOString() })).toBe(false);
    expect(isUnused({ lastOpenedAt: '2001-01-01T00:00:00Z' })).toBe(true);
  });

  it('narrows the list to the unused ones, together with the other filters', () => {
    const list = [
      { id: 'fresh', name: 'Fresh', mine: true, ...openedDaysAgo(2) },
      { id: 'old', name: 'Old', mine: true, ...openedDaysAgo(200) },
      { id: 'none', name: 'None', mine: false },
    ];
    expect(ids(visibleMatrices(list, { onlyUnused: true, now: NOW }))).toEqual(['none', 'old']);
    expect(ids(visibleMatrices(list, { onlyUnused: true, onlyMine: true, now: NOW }))).toEqual(['old']);
    expect(ids(visibleMatrices(list, { now: NOW }))).toEqual(['fresh', 'none', 'old']);
  });

  it('sorts on the last open, unopened last, and searches the last opener', () => {
    const list = [
      { id: 'none', name: 'A' },
      { id: 'old', name: 'B', ...openedDaysAgo(200), lastOpenedBy: 'guest@example.com' },
      { id: 'fresh', name: 'C', ...openedDaysAgo(2) },
    ];
    expect(ids(sortMatrices(list, { key: 'lastOpenedAt', dir: 'asc' }))).toEqual(['old', 'fresh', 'none']);
    expect(ids(sortMatrices(list, { key: 'lastOpenedAt', dir: 'desc' }))).toEqual(['fresh', 'old', 'none']);
    expect(ids(visibleMatrices(list, { search: 'guest@' }))).toEqual(['old']);
  });
});

describe('status: sorting and "Only with problems"', () => {
  const withStatus = (id, status) => ({ id, name: id, health: status && { status } });
  // Listed in an order that is neither alphabetical nor by severity.
  const list = [withStatus('works', 'ok'), withStatus('broken', 'broken'), withStatus('never', undefined), withStatus('empty', 'empty')];

  it('sorts the Status column worst first, and best first when flipped', () => {
    expect(ids(sortMatrices(list, { key: 'health', dir: 'asc' }))).toEqual(['broken', 'empty', 'never', 'works']);
    expect(ids(sortMatrices(list, { key: 'health', dir: 'desc' }))).toEqual(['works', 'never', 'empty', 'broken']);
  });

  it('keeps only broken and empty matrices with "Only with problems"', () => {
    expect(ids(visibleMatrices(list, { onlyProblems: true }))).toEqual(['broken', 'empty']);
    expect(ids(visibleMatrices(list, { onlyProblems: true, search: 'emp' }))).toEqual(['empty']);
    expect(ids(visibleMatrices(list))).toEqual(['broken', 'empty', 'never', 'works']);
  });
});

describe('bulkDeleteMessage', () => {
  it('counts the matrices and says nothing of sharing when none is shared', () => {
    expect(bulkDeleteMessage([rows[1], rows[2]])).toBe(
      'These 2 matrices are visible to everyone in the org, and deleting them affects them all.',
    );
  });

  it('counts out the shared ones, in the singular and the plural', () => {
    expect(bulkDeleteMessage(rows)).toBe(
      'These 3 matrices are visible to everyone in the org, and deleting them affects them all. 1 of them is shared — deleting it stops that link working.',
    );
    expect(bulkDeleteMessage([rows[0], { ...rows[1], shared: true }])).toMatch(
      /2 of them are shared — deleting them stops those links working\.$/,
    );
  });
});
