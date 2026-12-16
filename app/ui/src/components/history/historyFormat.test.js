import { describe, it, expect } from 'vitest';
import { formatDateOnly, formatUtcDay } from '@ui/utils/formatters';
import { accessFrom, accessSummary, accessUntil, accountName, employmentPeriod, periodKey, splitAccess } from './historyFormat';

const period = (over) => ({
  principalId: 'p1', resource: { id: 'r1' }, assignmentType: 'Direct',
  from: '2026-12-02T12:00:00.000Z', to: '2026-12-05T12:00:00.000Z', startKnown: true, endKnown: true, current: false, ...over,
});

describe('historyFormat', () => {
  it('writes an employment period as calendar days, open-ended when it runs', () => {
    expect(employmentPeriod({ validFrom: '2024-03-01', validTo: '2026-01-01' })).toBe(`${formatUtcDay('2024-03-01')} – ${formatUtcDay('2026-01-01')}`);
    expect(employmentPeriod({ validFrom: '2026-01-01', validTo: null })).toBe(`${formatUtcDay('2026-01-01')} – now`);
    // The two days differ, so a swap of from and to would show.
    expect(formatUtcDay('2024-03-01')).not.toBe(formatUtcDay('2026-01-01'));
  });

  it('gives the start date only when the source states one', () => {
    expect(accessFrom(period())).toBe(formatDateOnly('2026-12-02T12:00:00.000Z'));
    expect(accessFrom(period({ from: null, startKnown: false }))).toBe('Before the log starts');
  });

  it('says Now for what is held, the end date for what ended, and admits a missed end', () => {
    expect(accessUntil(period())).toBe(formatDateOnly('2026-12-05T12:00:00.000Z'));
    expect(accessUntil(period({ to: null, endKnown: false, current: true }))).toBe('Now');
    expect(accessUntil(period({ to: null, endKnown: false, current: false }))).toBe('Not recorded');
  });

  it('separates the periods with a date from those without any, keeping the order', () => {
    const a = period({ resource: { id: 'a' } });
    const b = period({ resource: { id: 'b' }, from: null, to: null });
    const c = period({ resource: { id: 'c' }, from: null });
    const d = period({ resource: { id: 'd' }, to: null });
    expect(splitAccess([a, b, c, d])).toEqual({ dated: [a, c, d], undated: [b] });
    expect(splitAccess([])).toEqual({ dated: [], undated: [] });
  });

  it('names the account of a period, falling back to its id', () => {
    const accounts = [{ id: 'p1', displayName: 'Ann work' }, { id: 'p2', displayName: 'Ann admin' }, { id: 'p3', displayName: null }];
    expect(accountName(accounts, 'p2')).toBe('Ann admin');
    expect(accountName(accounts, 'p3')).toBe('p3');
    expect(accountName(accounts, 'gone')).toBe('gone');
  });

  it('sums the access periods up in one sentence, with singular and plural', () => {
    expect(accessSummary({ current: 3, ended: 2, startKnown: 4 })).toBe('5 access periods: 3 held now, 2 ended. 4 have a start date from the source.');
    expect(accessSummary({ current: 1, ended: 0, startKnown: 1 })).toBe('1 access period: 1 held now, 0 ended. 1 has a start date from the source.');
    expect(accessSummary({ current: 0, ended: 1, startKnown: 0 })).toBe('1 access period: 0 held now, 1 ended. 0 have a start date from the source.');
    expect(accessSummary({ current: 0, ended: 0, startKnown: 0 })).toBe('No access is recorded for this person’s accounts.');
  });

  it('keys a period so two periods on one group differ', () => {
    expect(periodKey(period())).toBe('p1|r1|Direct|2026-12-02T12:00:00.000Z|2026-12-05T12:00:00.000Z');
    expect(periodKey(period({ from: null, to: null, assignmentType: 'Eligible' }))).toBe('p1|r1|Eligible||');
  });
});
