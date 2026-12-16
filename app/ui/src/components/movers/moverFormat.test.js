import { describe, it, expect } from 'vitest';
import { formatDateOnly, formatUtcDay } from '@ui/utils/formatters';
import { delayText, measuredNote, moveDay, moversSummary, placeText, shownExceptions } from './moverFormat';

const LOG = '2026-12-09T10:39:23.102Z';
const answer = (over = {}) => ({
  joiners: { total: 42, measured: 9 }, leavers: { total: 14, measured: 4 }, window: { days: 90, since: 365, logSince: LOG }, other: null, ...over,
});

describe('moverFormat', () => {
  it('says how many joined and left, in singular and plural, and over what period', () => {
    expect(moversSummary(answer())).toBe('42 people joined and 14 people left in the last 365 days, according to the HR source.');
    expect(moversSummary(answer({ joiners: { total: 1 }, leavers: { total: 0 }, window: { since: 30 } })))
      .toBe('1 person joined and 0 people left in the last 30 days, according to the HR source.');
    expect(moversSummary(answer({ joiners: { total: 0 }, leavers: { total: 1 } }))).toMatch(/^0 people joined and 1 person left /);
  });

  it('names the counterpart, and says so when nobody moved', () => {
    const other = { id: 'c', displayName: 'Platform' };
    expect(moversSummary(answer({ other }))).toBe('42 people joined and 14 people left from or to Platform in the last 365 days, according to the HR source.');
    expect(moversSummary(answer({ joiners: { total: 0 }, leavers: { total: 0 } }))).toBe('Nobody joined or left in the last 365 days, according to the HR source.');
    expect(moversSummary(answer({ joiners: { total: 0 }, leavers: { total: 0 }, other }))).toBe('Nobody joined or left from or to Platform in the last 365 days, according to the HR source.');
  });

  it('says how many moves the log reaches, and from when', () => {
    expect(measuredNote(answer())).toBe(`The log of access changes starts on ${formatDateOnly(LOG)}: 13 of the 56 moves are recent enough to measure. Changes within 90 days after a move are counted.`);
    expect(measuredNote(answer({ joiners: { total: 3, measured: 3 }, leavers: { total: 2, measured: 2 }, window: { days: 30, logSince: LOG } })))
      .toBe(`The log of access changes starts on ${formatDateOnly(LOG)}; changes within 30 days after a move are counted.`);
  });

  it('admits there is nothing to measure without a log', () => {
    expect(measuredNote(answer({ window: { days: 90, since: 365, logSince: null } })))
      .toBe('No source has delivered a log of access changes yet, so what they gained and lost is not known.');
  });

  it('names where a person came from or went: the department, else the manager\'s team, else the fallback', () => {
    expect(placeText({ department: 'Sales', managerName: 'Bo' }, 'new')).toBe('Sales');
    expect(placeText({ department: null, managerName: 'Bo Boss' }, 'new')).toBe('Team of Bo Boss');
    expect(placeText({ department: null, managerName: null }, 'new')).toBe('Elsewhere');
    expect(placeText(null, 'outside (new)')).toBe('outside (new)');
  });

  it('words the typical delay', () => {
    expect(delayText(37)).toBe('After 37 days');
    expect(delayText(1)).toBe('After 1 day');
    expect(delayText(6.5)).toBe('After 7 days');
    expect(delayText(0)).toBe('The same day');
    expect(delayText(null)).toBe('—');
    expect(delayText(undefined)).toBe('—');
  });

  it('names the first five exceptions and counts the rest from the total', () => {
    const ex = n => Array.from({ length: n }, (_, i) => ({ identityId: `p${i}`, displayName: `P${i}` }));
    expect(shownExceptions({ exceptions: ex(3), exceptionsTotal: 3 })).toEqual({ names: ex(3), more: 0 });
    const many = shownExceptions({ exceptions: ex(50), exceptionsTotal: 73 });
    expect(many.names.map(p => p.identityId)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    expect(many.more).toBe(68);
    expect(shownExceptions({ exceptions: ex(4), exceptionsTotal: 4 }, 2)).toMatchObject({ more: 2 });
  });

  it('shows the day of a move as the calendar day the source states', () => {
    expect(moveDay({ date: '2026-11-02' })).toBe(formatUtcDay('2026-11-02'));
  });
});
