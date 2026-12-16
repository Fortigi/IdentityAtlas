import { describe, it, expect } from 'vitest';
import { NO_HOLDERS, filterHolders, holderFacets, holderUsageUrl, holdersCsv, holdersOf, howHeld, introText } from './holderUsage.helpers';
import { formatDateOnly } from '@ui/utils/formatters';

const SINCE = '2026-12-01T00:00:00.000Z';
const LAST = '2026-12-14T10:15:00.000Z';
const usage = (status, over = {}) => ({ status, lastSeen: null, events: null, usedTypes: [], idleTypes: [], since: null, unmeasuredTypes: [], ...over });
const holder = (displayName, grantName, status, over = {}) => ({
  principalId: displayName.toLowerCase(), displayName, grantId: grantName.toLowerCase(), grantName,
  setOnId: null, setOnName: null, direct: false, usage: usage(status), ...over,
});
const LIST = [
  holder('Joshua', 'Modify', 'notUsed'),
  holder('Tessa', 'Modify', 'used'),
  holder('Tessa', 'Read', 'notUsed'),
  holder('Daan', 'Full Control', 'notMeasured'),
];

describe('holderUsageUrl', () => {
  it('is the resource\'s own path, with the id encoded', () => {
    expect(holderUsageUrl('a/b')).toBe('/api/resources/a%2Fb/holder-usage');
  });
});

describe('holdersOf', () => {
  it('is the list, and none for a body without one', () => {
    expect(holdersOf({ holders: LIST })).toBe(LIST);
    expect(holdersOf(null)).toEqual([]);
    expect(holdersOf({ attributes: {} })).toEqual([]);
    expect(holdersOf({ holders: 'x' })).toEqual([]);
    expect(holdersOf(NO_HOLDERS)).toEqual([]);
  });
});

describe('howHeld', () => {
  it('tells a direct grant from one through a group', () => {
    expect(howHeld({ direct: true })).toBe('Direct');
    expect(howHeld({ direct: false })).toBe('Through a group');
  });
});

describe('holderFacets', () => {
  it('offers All and each answer that occurs, in the fixed order, with its count', () => {
    expect(holderFacets(LIST)).toEqual([
      { key: 'any', label: 'All', count: 4 },
      { key: 'used', label: 'Seen', count: 1 },
      { key: 'notUsed', label: 'Nothing seen', count: 2 },
      { key: 'notMeasured', label: 'Not measured', count: 1 },
    ]);
  });

  it('leaves out an answer nobody has, and keeps All for an empty list', () => {
    expect(holderFacets([LIST[1]]).map(o => o.key)).toEqual(['any', 'used']);
    expect(holderFacets([])).toEqual([{ key: 'any', label: 'All', count: 0 }]);
  });
});

describe('filterHolders', () => {
  const who = (rows) => rows.map(h => `${h.displayName}/${h.grantName}`);

  it('keeps everything without a filter', () => {
    expect(filterHolders(LIST)).toEqual(LIST);
    expect(filterHolders(LIST, {})).toEqual(LIST);
  });

  it('keeps one answer', () => {
    expect(who(filterHolders(LIST, { use: 'notUsed' }))).toEqual(['Joshua/Modify', 'Tessa/Read']);
    expect(who(filterHolders(LIST, { use: 'notMeasured' }))).toEqual(['Daan/Full Control']);
  });

  it('searches the account\'s and the permission\'s name, whatever the case and outer spaces', () => {
    expect(who(filterHolders(LIST, { search: ' TESS ' }))).toEqual(['Tessa/Modify', 'Tessa/Read']);
    expect(who(filterHolders(LIST, { search: 'full con' }))).toEqual(['Daan/Full Control']);
    expect(filterHolders(LIST, { search: 'nobody' })).toEqual([]);
  });

  it('applies both together, and survives a row without names', () => {
    expect(who(filterHolders(LIST, { use: 'notUsed', search: 'modify' }))).toEqual(['Joshua/Modify']);
    const bare = { principalId: 'x', grantId: 'g', displayName: null, grantName: null, usage: usage('used') };
    expect(filterHolders([bare], { search: 'a' })).toEqual([]);
    expect(filterHolders([bare], { use: 'used' })).toEqual([bare]);
  });
});

describe('introText', () => {
  it('names the place and says use is counted there and below', () => {
    expect(introText({ place: { displayName: 'Finance' }, forPermission: false }))
      .toBe('Everyone who can get into Finance, and what was seen of them here or in anything below it.');
  });

  it('reads differently on a permission\'s own page', () => {
    expect(introText({ place: { displayName: 'Finance' }, forPermission: true }))
      .toBe('Everyone who holds this permission, and what was seen of them at Finance or in anything below it.');
  });

  it('does without a name', () => {
    expect(introText(null)).toMatch(/^Everyone who can get into this resource,/);
    expect(introText({ place: null, forPermission: true })).toMatch(/at this resource or in anything below it\.$/);
  });
});

describe('holdersCsv', () => {
  it('writes one line per row with where an inherited permission is set and the answer in words', () => {
    const rows = [
      holder('Tessa', 'Modify', 'used', { direct: true, setOnName: 'Finance', usage: usage('used', { lastSeen: LAST, events: 3, usedTypes: ['Read'] }) }),
      holder('Joshua', 'Modify', 'notUsed', { usage: usage('notUsed', { idleTypes: ['Read'], since: SINCE }) }),
    ];
    expect(holdersCsv(rows).split('\r\n')).toEqual([
      'Account,Permission,Set on,How it is held,Use',
      `"Tessa","Modify","Finance","Direct","Last seen ${formatDateOnly(LAST)}; read · 3 times"`,
      `"Joshua","Modify","","Through a group","Nothing seen; Measured since ${formatDateOnly(SINCE)}"`,
    ]);
  });

  it('guards a cell a spreadsheet would run, and doubles a quote', () => {
    const [, line] = holdersCsv([holder('=cmd()', 'Say "hi"', 'notMeasured')]).split('\r\n');
    expect(line).toBe(`"'=cmd()","Say ""hi""","","Through a group","Not measured"`);
  });

  it('is the header alone for no rows', () => {
    expect(holdersCsv([])).toBe('Account,Permission,Set on,How it is held,Use');
  });
});
