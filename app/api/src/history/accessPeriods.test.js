import { describe, it, expect } from 'vitest';
import { periodsOfHolding, accessPeriods, countPeriods, holdingKey } from './accessPeriods.js';

const H = { principalId: 'acc-1', resourceId: 'res-1', assignmentType: 'Direct' };
const ev = (eventType, occurredAt, over = {}) => ({ ...H, eventType, occurredAt, actorName: `${eventType}-by`, ...over });
const base = { ...H, from: null, to: null, startKnown: false, endKnown: false, current: false, startedBy: null, endedBy: null };

describe('holdingKey', () => {
  it('tells accounts, resources and assignment types apart', () => {
    const keys = [H, { ...H, principalId: 'acc-2' }, { ...H, resourceId: 'res-2' }, { ...H, assignmentType: 'Eligible' }].map(holdingKey);
    expect(new Set(keys).size).toBe(4);
    expect(keys[0]).toBe('acc-1|res-1|Direct');
  });
});

describe('periodsOfHolding', () => {
  it('pairs an Added with the next Removed into a closed period, whoever is held today', () => {
    const events = [ev('Removed', '2026-12-13T09:00:00Z'), ev('Added', '2026-12-09T08:00:00Z')];
    const closed = { ...base, from: '2026-12-09T08:00:00.000Z', to: '2026-12-13T09:00:00.000Z', startKnown: true, endKnown: true, startedBy: 'Added-by', endedBy: 'Removed-by' };
    expect(periodsOfHolding(events, false)).toEqual([closed]);
  });

  it('keeps an Added that is still held as the current period, start known', () => {
    expect(periodsOfHolding([ev('Added', '2026-12-09T08:00:00Z')], true))
      .toEqual([{ ...base, from: '2026-12-09T08:00:00.000Z', startKnown: true, current: true, startedBy: 'Added-by' }]);
  });

  it('marks an Added that is no longer held as ended at a moment the log does not give', () => {
    const [p] = periodsOfHolding([ev('Added', '2026-12-09T08:00:00Z')], false);
    expect(p).toMatchObject({ from: '2026-12-09T08:00:00.000Z', to: null, startKnown: true, endKnown: false, current: false });
  });

  it('reads a Removed without an Added as a period that started before the log', () => {
    expect(periodsOfHolding([ev('Removed', '2026-12-13T09:00:00Z')], false))
      .toEqual([{ ...base, to: '2026-12-13T09:00:00.000Z', endKnown: true, endedBy: 'Removed-by' }]);
  });

  it('adds the current period when it was removed before and is held again without an Added in the log', () => {
    const periods = periodsOfHolding([ev('Removed', '2026-12-13T09:00:00Z')], true);
    expect(periods).toHaveLength(2);
    expect(periods[1]).toEqual({ ...base, current: true });
  });

  it('gives two periods for added, removed, added again', () => {
    const events = [ev('Added', '2026-12-01T00:00:00Z'), ev('Removed', '2026-12-05T00:00:00Z'), ev('Added', '2026-12-10T00:00:00Z')];
    const periods = periodsOfHolding(events, true);
    expect(periods.map(p => [p.from, p.to, p.current])).toEqual([
      ['2026-12-01T00:00:00.000Z', '2026-12-05T00:00:00.000Z', false],
      ['2026-12-10T00:00:00.000Z', null, true],
    ]);
  });

  it('keeps the earlier start when the log holds a second Added without a Removed between', () => {
    const events = [ev('Added', '2026-12-10T00:00:00Z', { actorName: 'second' }), ev('Added', '2026-12-01T00:00:00Z', { actorName: 'first' })];
    expect(periodsOfHolding(events, true)).toEqual([{ ...base, from: '2026-12-01T00:00:00.000Z', startKnown: true, current: true, startedBy: 'first' }]);
  });

  it('reads an Added and a Removed at the same instant as held for no time, not as still open', () => {
    const at = '2026-12-09T08:00:00Z';
    const periods = periodsOfHolding([ev('Removed', at), ev('Added', at)], false);
    expect(periods).toHaveLength(1);
    expect(periods[0]).toMatchObject({ from: '2026-12-09T08:00:00.000Z', to: '2026-12-09T08:00:00.000Z', current: false, endKnown: true });
  });

  it('orders by the moment, also when the moments are written with different offsets', () => {
    const events = [ev('Removed', '2026-12-09T10:00:00+01:00'), ev('Added', '2026-12-09T08:30:00Z')];
    // 10:00+01:00 is 09:00Z: after the Added.
    expect(periodsOfHolding(events, false)[0]).toMatchObject({ from: '2026-12-09T08:30:00.000Z', to: '2026-12-09T09:00:00.000Z' });
  });

  it('leaves the actor empty when the log names none', () => {
    const [p] = periodsOfHolding([ev('Added', '2026-12-01T00:00:00Z', { actorName: '' }), ev('Removed', '2026-12-02T00:00:00Z', { actorName: null })], false);
    expect(p.startedBy).toBeNull();
    expect(p.endedBy).toBeNull();
  });

  it('takes dates as well as text', () => {
    const [p] = periodsOfHolding([ev('Added', new Date('2026-12-09T08:00:00Z'))], true);
    expect(p.from).toBe('2026-12-09T08:00:00.000Z');
  });

  it('says nothing without an event', () => {
    expect(periodsOfHolding([], true)).toEqual([]);
  });

  it('does not change the list it was given', () => {
    const events = [ev('Removed', '2026-12-13T09:00:00Z'), ev('Added', '2026-12-09T08:00:00Z')];
    periodsOfHolding(events, false);
    expect(events.map(e => e.eventType)).toEqual(['Removed', 'Added']);
  });
});

describe('accessPeriods', () => {
  const other = { principalId: 'acc-1', resourceId: 'res-2', assignmentType: 'Direct' };
  const eligible = { ...H, assignmentType: 'Eligible' };
  const second = { ...H, principalId: 'acc-2' };

  it('keeps the events of each holding apart: another resource, another type, another account', () => {
    const events = [
      ev('Added', '2026-12-01T00:00:00Z'),
      ev('Removed', '2026-12-02T00:00:00Z', other),
      ev('Added', '2026-12-03T00:00:00Z', eligible),
      ev('Removed', '2026-12-04T00:00:00Z', second),
    ];
    const periods = accessPeriods(events, [H]);
    expect(periods).toHaveLength(4);
    // The Removed of another resource did not close this one.
    expect(periods.find(p => holdingKey(p) === holdingKey(H))).toMatchObject({ from: '2026-12-01T00:00:00.000Z', to: null, current: true });
    expect(periods.find(p => holdingKey(p) === holdingKey(eligible))).toMatchObject({ current: false, endKnown: false });
  });

  it('adds what is held today without any event, as current with an unknown start', () => {
    const periods = accessPeriods([ev('Added', '2026-12-01T00:00:00Z')], [H, other]);
    expect(periods).toHaveLength(2);
    expect(periods[1]).toEqual({ ...base, resourceId: 'res-2', current: true });
  });

  it('does not add a holding twice when the log has its events', () => {
    expect(accessPeriods([ev('Added', '2026-12-01T00:00:00Z')], [H])).toHaveLength(1);
  });

  it('lists dated periods first, the latest change on top, then the undated in a stable order', () => {
    const events = [
      ev('Added', '2026-12-01T00:00:00Z'), ev('Removed', '2026-12-03T00:00:00Z'),
      ev('Added', '2026-12-10T00:00:00Z', other),
      ev('Removed', '2026-12-05T00:00:00Z', second),
    ];
    const undatedA = { principalId: 'acc-1', resourceId: 'res-9', assignmentType: 'Direct' };
    const undatedB = { principalId: 'acc-1', resourceId: 'res-8', assignmentType: 'Direct' };
    const periods = accessPeriods(events, [other, undatedA, undatedB]);
    expect(periods.map(p => `${p.principalId}/${p.resourceId}`)).toEqual([
      'acc-1/res-2',  // started 10 Dec
      'acc-2/res-1',  // ended 5 Dec
      'acc-1/res-1',  // ended 3 Dec
      'acc-1/res-8', 'acc-1/res-9',
    ]);
  });

  it('orders two periods of the same moment by their holding', () => {
    const at = '2026-12-10T00:00:00Z';
    const periods = accessPeriods([ev('Added', at, other), ev('Added', at)], [H, other]);
    expect(periods.map(p => p.resourceId)).toEqual(['res-1', 'res-2']);
  });

  it('is empty without events and holdings', () => {
    expect(accessPeriods([], [])).toEqual([]);
  });
});

describe('countPeriods', () => {
  it('counts what runs now, what ended and what has a stated start', () => {
    const periods = [
      { current: true, startKnown: true }, { current: true, startKnown: false },
      { current: false, startKnown: true }, { current: false, startKnown: true }, { current: false, startKnown: false },
    ];
    expect(countPeriods(periods)).toEqual({ current: 2, ended: 3, startKnown: 3 });
    expect(countPeriods([])).toEqual({ current: 0, ended: 0, startKnown: 0 });
  });
});
