// The timing signal: who moved, what changed in their window, and the numbers.
// The reads are in movers.test.js; the SQL runs in contract-tests/contextMovers.contract.test.js.
import { describe, it, expect } from 'vitest';
import {
  parseMoversQuery, dayNumber, dayOf, addDays, splitMovers, isMeasurable, changesAfterMove, median, candidateResources,
  scoreChange, exceptionsOf, byPattern,
  DEFAULT_DAYS, MAX_DAYS, DEFAULT_SINCE, MAX_SINCE, MIN_MOVERS, EXCEPTION_LIMIT,
} from './moverSignals.js';

const OTHER = '11111111-2222-3333-4444-555555555555';

describe('parseMoversQuery', () => {
  it('defaults: 90 days after a move, moves of the last year, 50 patterns, any counterpart', () => {
    expect(parseMoversQuery()).toEqual({ days: 90, since: 365, limit: 50, other: null });
    expect(parseMoversQuery({ days: 'x', since: '', limit: null, other: '' })).toEqual({ days: DEFAULT_DAYS, since: DEFAULT_SINCE, limit: 50, other: null });
  });

  it('keeps each number inside its range', () => {
    expect(parseMoversQuery({ days: '30', since: '730', limit: '7' })).toMatchObject({ days: 30, since: 730, limit: 7 });
    expect(parseMoversQuery({ days: '0', since: '-5', limit: '0' })).toMatchObject({ days: 1, since: 1, limit: 1 });
    expect(parseMoversQuery({ days: '9999', since: '99999', limit: '999' })).toMatchObject({ days: MAX_DAYS, since: MAX_SINCE, limit: 200 });
  });

  it('takes a context id as the counterpart and refuses anything else', () => {
    expect(parseMoversQuery({ other: OTHER }).other).toBe(OTHER);
    expect(parseMoversQuery({ other: 'marketing' })).toEqual({ error: 'other must be a context id' });
    expect(parseMoversQuery({ other: `${OTHER}x` })).toEqual({ error: 'other must be a context id' });
  });
});

describe('days', () => {
  it('counts whole UTC days, so two days subtract', () => {
    expect(dayNumber('2026-12-10') - dayNumber('2026-11-02')).toBe(38);
    expect(dayOf('2026-12-10T00:00:00.000Z')).toBe(dayNumber('2026-12-10'));
    expect(dayOf('2026-12-10T23:59:59.999Z')).toBe(dayNumber('2026-12-10'));
    expect(dayOf(new Date('2026-12-11T00:00:00.000Z'))).toBe(dayNumber('2026-12-10') + 1);
  });

  it('adds and subtracts days across a month and a year', () => {
    expect(addDays('2026-12-16', -365)).toBe('2025-12-16');
    expect(addDays('2026-11-02', 90)).toBe('2027-01-31');
    expect(addDays('2026-03-01', 0)).toBe('2026-03-01');
  });
});

describe('splitMovers', () => {
  const stint = (identityId, from, to, over = {}) => ({ identityId, displayName: `P ${identityId}`, from, to, open: to === null, prevKnown: false, nextKnown: false, ...over });
  const opts = { today: '2026-12-16', since: 365 };

  it('a stint that started inside the look-back is a joiner; one that ended inside it a leaver', () => {
    const out = splitMovers([
      stint('old', '2020-01-01', null),
      stint('joined', '2026-11-02', null),
      stint('left', '2019-05-01', '2026-10-01'),
      stint('both', '2026-02-01', '2026-06-01'),
    ], opts);
    expect(out.joiners.map(m => [m.identityId, m.date])).toEqual([['joined', '2026-11-02'], ['both', '2026-02-01']]);
    expect(out.leavers.map(m => [m.identityId, m.date])).toEqual([['left', '2026-10-01'], ['both', '2026-06-01']]);
  });

  it('the first and last day of the look-back count; the day before and tomorrow do not', () => {
    const out = splitMovers([
      stint('edge', '2025-12-16', null), stint('before', '2025-12-15', null), stint('today', '2026-12-16', null), stint('tomorrow', '2026-12-17', null),
      stint('l-edge', '2020-01-01', '2025-12-16'), stint('l-before', '2020-01-01', '2025-12-15'), stint('l-future', '2020-01-01', '2026-12-17'),
    ], opts);
    expect(out.joiners.map(m => m.identityId)).toEqual(['today', 'edge']);
    expect(out.leavers.map(m => m.identityId)).toEqual(['l-edge']);
  });

  it('an open stint has no leaver even when the read gave it an end', () => {
    expect(splitMovers([stint('x', '2020-01-01', '2026-06-01', { open: true })], opts).leavers).toEqual([]);
  });

  it('says where the record has the person before and after; null when it has nothing', () => {
    const [row] = [stint('m', '2026-11-02', '2026-12-01', {
      prevKnown: true, prevDepartment: 'Development', prevContextId: 'c-dev', prevManagerIdentityId: 'boss-1', prevManagerName: 'Bo',
      nextKnown: true, nextDepartment: 'Sales', nextContextId: null, nextManagerIdentityId: null, nextManagerName: null,
    })];
    const out = splitMovers([row, stint('hire', '2026-11-03', null)], opts);
    expect(out.joiners).toEqual([
      { identityId: 'hire', displayName: 'P hire', date: '2026-11-03', from: null },
      { identityId: 'm', displayName: 'P m', date: '2026-11-02', from: { department: 'Development', contextId: 'c-dev', managerIdentityId: 'boss-1', managerName: 'Bo' } },
    ]);
    expect(out.leavers).toEqual([
      { identityId: 'm', displayName: 'P m', date: '2026-12-01', to: { department: 'Sales', contextId: null, managerIdentityId: null, managerName: null } },
    ]);
  });

  it('a person who came twice counts once, by the latest move; same day: by name', () => {
    const out = splitMovers([
      stint('twice', '2026-03-01', '2026-05-01'), stint('twice', '2026-09-01', null),
      { ...stint('b', '2026-09-01', null), displayName: 'Bea' }, { ...stint('a', '2026-09-01', null), displayName: 'Ann' },
    ], opts);
    expect(out.joiners.map(m => [m.identityId, m.date])).toEqual([['a', '2026-09-01'], ['b', '2026-09-01'], ['twice', '2026-09-01']]);
    expect(out.leavers.map(m => m.identityId)).toEqual(['twice']);
  });

  it('with a counterpart: only who came from it, and only who went to it', () => {
    const from = (id, ctx) => stint(id, '2026-11-02', null, { prevKnown: true, prevContextId: ctx });
    const to = (id, ctx) => stint(id, '2020-01-01', '2026-11-02', { nextKnown: true, nextContextId: ctx });
    const out = splitMovers([from('a', OTHER), from('b', 'elsewhere'), stint('hire', '2026-11-02', null), to('c', OTHER), to('d', 'elsewhere'), stint('gone', '2020-01-01', '2026-11-02')],
      { ...opts, other: OTHER });
    expect(out.joiners.map(m => m.identityId)).toEqual(['a']);
    expect(out.leavers.map(m => m.identityId)).toEqual(['c']);
  });
});

describe('isMeasurable', () => {
  const LOG = '2026-12-09T10:39:23.102Z';
  it('a move counts when its window reaches the day the log starts', () => {
    expect(isMeasurable({ date: '2026-11-02' }, 90, LOG)).toBe(true);
    expect(isMeasurable({ date: '2026-11-02' }, 37, LOG)).toBe(true); // the window's last day is the log's first
    expect(isMeasurable({ date: '2026-11-02' }, 36, LOG)).toBe(false);
    expect(isMeasurable({ date: '2026-12-15' }, 1, LOG)).toBe(true);
  });
  it('nothing is measurable without a log', () => {
    expect(isMeasurable({ date: '2026-12-15' }, 90, null)).toBe(false);
  });
});

describe('changesAfterMove', () => {
  const ev = (identityId, resourceId, eventType, occurredAt) => ({ identityId, resourceId, eventType, occurredAt });
  const movers = [{ identityId: 'ann', date: '2026-11-02' }, { identityId: 'bob', date: '2026-12-01' }];
  const gained = (events, days = 90) => Object.fromEntries(changesAfterMove(movers, events, { eventType: 'Added', days }));

  it('counts an add on the day of the move up to the last day of the window, per person from their own move', () => {
    expect(gained([
      ev('ann', 'r1', 'Added', '2026-11-02T00:00:00Z'),
      ev('ann', 'r2', 'Added', '2026-12-09T10:00:00Z'),
      ev('bob', 'r2', 'Added', '2026-12-09T10:00:00Z'),
      ev('ann', 'r3', 'Added', '2026-11-01T23:59:59Z'), // the day before the move
      ev('bob', 'r4', 'Added', '2026-11-15T10:00:00Z'), // before bob moved, though after ann did
    ])).toEqual({ r1: [{ identityId: 'ann', days: 0 }], r2: [{ identityId: 'ann', days: 37 }, { identityId: 'bob', days: 8 }] });
  });

  it('the window closes after `days` days', () => {
    const events = [ev('ann', 'r1', 'Added', '2026-12-02T00:00:00Z'), ev('ann', 'r2', 'Added', '2026-12-03T00:00:00Z')]; // day 30 and 31
    expect(Object.keys(gained(events, 30))).toEqual(['r1']);
    expect(Object.keys(gained(events, 31))).toEqual(['r1', 'r2']);
  });

  it('the net change counts: removed and given back is not a loss, added and taken away not a gain', () => {
    const events = [
      ev('ann', 'rebuilt', 'Removed', '2026-12-09T10:00:00Z'), ev('ann', 'rebuilt', 'Added', '2026-12-09T10:00:05Z'),
      ev('ann', 'brief', 'Added', '2026-12-09T10:00:00Z'), ev('ann', 'brief', 'Removed', '2026-12-10T10:00:00Z'),
    ];
    expect(gained(events)).toEqual({ rebuilt: [{ identityId: 'ann', days: 37 }] });
    expect(Object.fromEntries(changesAfterMove(movers, events, { eventType: 'Removed', days: 90 }))).toEqual({ brief: [{ identityId: 'ann', days: 38 }] });
  });

  it('at the same moment the removal comes first, whatever order the events arrive in', () => {
    const at = '2026-12-09T10:00:00Z';
    for (const events of [[ev('ann', 'r', 'Added', at), ev('ann', 'r', 'Removed', at)], [ev('ann', 'r', 'Removed', at), ev('ann', 'r', 'Added', at)]]) {
      expect(Object.keys(gained(events))).toEqual(['r']);
      expect(changesAfterMove(movers, events, { eventType: 'Removed', days: 90 }).size).toBe(0);
    }
  });

  it('an event outside the window does not decide: a later removal leaves the gain', () => {
    const events = [ev('ann', 'r', 'Added', '2026-11-10T00:00:00Z'), ev('ann', 'r', 'Removed', '2026-12-20T00:00:00Z')];
    expect(gained(events, 30)).toEqual({ r: [{ identityId: 'ann', days: 8 }] });
    expect(gained(events, 90)).toEqual({});
  });

  it('nothing for movers without events, and nothing for events of people who did not move', () => {
    expect(changesAfterMove(movers, [ev('cas', 'r', 'Added', '2026-12-09T10:00:00Z')], { eventType: 'Added', days: 90 }).size).toBe(0);
    expect(changesAfterMove([], [ev('ann', 'r', 'Added', '2026-12-09T10:00:00Z')], { eventType: 'Added', days: 90 }).size).toBe(0);
  });
});

describe('median', () => {
  it('the middle one, the mean of the two middle ones, null for none; the input keeps its order', () => {
    const input = [37, 8, 70];
    expect(median(input)).toBe(37);
    expect(input).toEqual([37, 8, 70]);
    expect(median([10, 2, 30, 4])).toBe(7);
    expect(median([100, 9])).toBe(54.5); // by number, not by text
    expect(median([5])).toBe(5);
    expect(median([])).toBeNull();
  });
});

describe('candidateResources', () => {
  const cases = n => Array.from({ length: n }, (_, i) => ({ identityId: `p${i}`, days: i }));
  it('what at least two movers changed, the most common first, then by id; capped', () => {
    const changes = new Map([['one', cases(1)], ['b', cases(2)], ['a', cases(2)], ['many', cases(5)]]);
    expect(MIN_MOVERS).toBe(2);
    expect(candidateResources(changes, 10)).toEqual(['many', 'a', 'b']);
    expect(candidateResources(changes, 2)).toEqual(['many', 'a']);
    expect(candidateResources(new Map(), 10)).toEqual([]);
  });
});

describe('scoreChange', () => {
  it('nine of nine joiners against 245 of 1466 others is a strong pattern, with the typical delay', () => {
    const cases = [37, 37, 37, 37, 38, 37, 37, 37, 37].map((days, i) => ({ identityId: `p${i}`, days }));
    expect(scoreChange(cases, 9, 245, 1466)).toEqual({
      changed: 9, of: 9, otherChanged: 245, others: 1466, share: 1, otherShare: 0.167, lift: 6, strength: 0.514, level: 'strong', medianDays: 37,
    });
  });

  it('what everybody got in the same span is no pattern, however many movers got it', () => {
    const cases = Array.from({ length: 7 }, (_, i) => ({ identityId: `p${i}`, days: 37 }));
    expect(scoreChange(cases, 7, 1464, 1468)).toMatchObject({ changed: 7, of: 7, share: 1, otherShare: 0.997, strength: 0, level: 'weak' });
  });

  it('two of two is not strong, and nobody to compare with gives no strength', () => {
    const cases = [{ identityId: 'a', days: 3 }, { identityId: 'b', days: 9 }];
    expect(scoreChange(cases, 2, 0, 1000)).toMatchObject({ changed: 2, of: 2, strength: 0.339, level: 'moderate', lift: null, medianDays: 6 });
    expect(scoreChange(cases, 5, 0, 0)).toMatchObject({ changed: 2, of: 5, share: 0.4, otherShare: null, strength: null, level: null });
  });
});

describe('exceptionsOf', () => {
  const movers = [{ identityId: 'a', displayName: 'Ann', date: 'x' }, { identityId: 'b', displayName: 'Bob', date: 'x' }, { identityId: 'c', displayName: 'Cas', date: 'x' }];
  it('joiners who do not hold it now, or leavers who still do', () => {
    const holders = new Set(['a', 'c']);
    expect(exceptionsOf(movers, holders, false)).toEqual({ exceptions: [{ identityId: 'b', displayName: 'Bob' }], exceptionsTotal: 1 });
    expect(exceptionsOf(movers, holders, true)).toEqual({ exceptions: [{ identityId: 'a', displayName: 'Ann' }, { identityId: 'c', displayName: 'Cas' }], exceptionsTotal: 2 });
  });
  it('names at most fifty and still counts them all', () => {
    const many = Array.from({ length: EXCEPTION_LIMIT + 3 }, (_, i) => ({ identityId: `p${i}`, displayName: `P${i}` }));
    const out = exceptionsOf(many, new Set(), false);
    expect(out.exceptions).toHaveLength(50);
    expect(out.exceptionsTotal).toBe(53);
  });
});

describe('byPattern', () => {
  it('strongest first; equal strength the larger gap; then the name, then the id', () => {
    const p = (resourceId, displayName, strength, share, otherShare) => ({ resourceId, displayName, strength, share, otherShare });
    const rows = [p('1', 'Zeta', 0, 1, 0.99), p('2', 'Beta', 0.5, 1, 0.1), p('3', 'Alpha', 0, 0.6, 0.1), p('5', 'Same', 0.2, 1, 0.5), p('4', 'Same', 0.2, 1, 0.5), p('6', 'Aaa', 0.2, 1, 0.5)];
    expect(rows.sort(byPattern).map(r => r.resourceId)).toEqual(['2', '6', '4', '5', '3', '1']);
  });
});
