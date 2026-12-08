import { describe, it, expect } from 'vitest';
import {
  isMine, splitTags, isUnused, filterTags, sortTags, usedInSummary, deleteTagMessage, SHOW_OPTIONS, SORTERS,
} from './tagOverview';

const tag = (name, extra = {}) => ({ id: name, name, assignmentCount: 1, mine: false, usedIn: [], ...extra });

const TAGS = [
  tag('Finance', { mine: true, createdBy: 'ann@example.com', assignmentCount: 12, createdAt: '2026-01-10', lastUsedAt: '2026-12-01', lastChangedAt: '2026-11-01' }),
  tag('adobe', { createdBy: 'bob@example.com', assignmentCount: 0, createdAt: '2026-03-01', lastChangedAt: '2026-03-02' }),
  tag('Zeta', { createdBy: null, assignmentCount: 3, createdAt: '2025-06-01', usedIn: [{ kind: 'matrix', id: 'm', name: 'Zeta matrix' }] }),
];
const names = (list) => list.map(t => t.name);

describe('isMine / splitTags', () => {
  it('treats a tag as the viewer\'s own unless the API says it is not', () => {
    expect(isMine({ mine: true })).toBe(true);
    expect(isMine({})).toBe(true);          // older API: no flag
    expect(isMine({ mine: false })).toBe(false);
  });

  it('splits into mine and others, keeping the order', () => {
    const { mine, others } = splitTags([tag('a'), tag('b', { mine: true }), tag('c'), tag('d', { mine: undefined })]);
    expect(names(mine)).toEqual(['b', 'd']);
    expect(names(others)).toEqual(['a', 'c']);
  });
});

describe('isUnused', () => {
  it('is unused only when nobody filtered on it and nothing saved refers to it', () => {
    expect(isUnused(tag('x'))).toBe(true);
    expect(isUnused(tag('x', { usedIn: undefined }))).toBe(true);
    expect(isUnused(tag('x', { lastUsedAt: '2026-12-01' }))).toBe(false);
    expect(isUnused(tag('x', { usedIn: [{ kind: 'matrix', id: 'm', name: 'M' }] }))).toBe(false);
  });
});

describe('filterTags', () => {
  it('each quick filter keeps exactly its tags', () => {
    expect(names(filterTags(TAGS))).toEqual(['Finance', 'adobe', 'Zeta']);
    expect(names(filterTags(TAGS, { show: 'mine' }))).toEqual(['Finance']);
    expect(names(filterTags(TAGS, { show: 'others' }))).toEqual(['adobe', 'Zeta']);
    expect(names(filterTags(TAGS, { show: 'empty' }))).toEqual(['adobe']);
    expect(names(filterTags(TAGS, { show: 'unused' }))).toEqual(['adobe']);
    expect(names(filterTags(TAGS, { show: 'no-such-filter' }))).toEqual(['Finance', 'adobe', 'Zeta']);
    expect(SHOW_OPTIONS.map(o => o.key)).toEqual(['all', 'mine', 'others', 'empty', 'unused']);
  });

  it('searches the name and the creator, case-insensitively, on top of the quick filter', () => {
    expect(names(filterTags(TAGS, { search: ' FIN ' }))).toEqual(['Finance']);
    expect(names(filterTags(TAGS, { search: 'bob@' }))).toEqual(['adobe']);
    expect(names(filterTags(TAGS, { search: 'a', show: 'others' }))).toEqual(['adobe', 'Zeta']);
    expect(filterTags(TAGS, { search: 'nothing' })).toEqual([]);
  });
});

describe('sortTags', () => {
  it('sorts by name without regard to case, both ways, and leaves the input alone', () => {
    expect(names(sortTags(TAGS))).toEqual(['adobe', 'Finance', 'Zeta']);
    expect(names(sortTags(TAGS, 'name', 'desc'))).toEqual(['Zeta', 'Finance', 'adobe']);
    expect(names(TAGS)).toEqual(['Finance', 'adobe', 'Zeta']);
  });

  it('sorts numbers as numbers and dates as dates', () => {
    expect(names(sortTags(TAGS, 'assignmentCount', 'desc'))).toEqual(['Finance', 'Zeta', 'adobe']);
    expect(names(sortTags(TAGS, 'createdAt', 'asc'))).toEqual(['Zeta', 'Finance', 'adobe']);
    expect(names(sortTags(TAGS, 'lastChangedAt', 'desc'))).toEqual(['Finance', 'adobe', 'Zeta']);
    expect(names(sortTags(TAGS, 'usedIn', 'desc'))).toEqual(['Zeta', 'adobe', 'Finance']);
  });

  it('puts a missing value first ascending, and breaks ties by name', () => {
    expect(names(sortTags(TAGS, 'lastUsedAt', 'asc'))).toEqual(['adobe', 'Zeta', 'Finance']);
    expect(names(sortTags(TAGS, 'createdBy', 'asc'))).toEqual(['Zeta', 'Finance', 'adobe']);
    expect(names(sortTags(TAGS, 'lastUsedAt', 'desc'))).toEqual(['Finance', 'adobe', 'Zeta']);
  });

  it('falls back to the name for a column it does not know', () => {
    expect(names(sortTags(TAGS, 'nope'))).toEqual(['adobe', 'Finance', 'Zeta']);
    expect(Object.keys(SORTERS)).toEqual(['name', 'assignmentCount', 'createdBy', 'createdAt', 'lastChangedAt', 'lastUsedAt', 'usedIn']);
  });
});

describe('usedInSummary / deleteTagMessage', () => {
  const refs = [
    { kind: 'matrix', id: '1', name: 'A' }, { kind: 'matrix', id: '2', name: 'B' },
    { kind: 'reportView', id: '3', name: 'C' }, { kind: 'share', id: '4', name: 'D' },
  ];

  it('counts per kind, singular and plural, in a fixed order', () => {
    expect(usedInSummary(refs)).toBe('2 saved matrices, 1 matrix share, 1 report view');
    expect(usedInSummary([refs[0]])).toBe('1 saved matrix');
    expect(usedInSummary([refs[2], { ...refs[2], id: '5' }])).toBe('2 report views');
    expect(usedInSummary([])).toBe('');
    expect(usedInSummary(undefined)).toBe('');
  });

  it('asks plainly when nothing uses the tag, and names what does otherwise', () => {
    expect(deleteTagMessage(tag('x'))).toBe('Delete this tag and all its assignments?');
    expect(deleteTagMessage(undefined)).toBe('Delete this tag and all its assignments?');
    expect(deleteTagMessage(tag('Finance', { usedIn: [refs[0], refs[2]] }))).toBe(
      '"Finance" is used in 1 saved matrix, 1 report view: "A", "C". They will no longer filter on it. Delete this tag and all its assignments?');
  });
});
