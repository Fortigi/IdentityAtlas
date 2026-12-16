import { describe, it, expect } from 'vitest';
import { USAGE_LABELS, USAGE_ORDER, usageKey, usageLine, usageText } from './holdingUsage';
import { formatDateOnly } from '@ui/utils/formatters';

const LAST = '2026-12-14T10:15:00.000Z';
const SINCE = '2026-11-12T00:00:00.000Z';
const base = { lastSeen: null, events: null, usedTypes: [], idleTypes: [], since: null, unmeasuredTypes: [] };

describe('usageKey', () => {
  it('is the status, or null for a holding without an answer', () => {
    expect(usageKey({ usage: { status: 'notUsed' } })).toBe('notUsed');
    expect(usageKey({})).toBeNull();
  });

  it('has a label for every status the filter offers', () => {
    expect(Object.keys(USAGE_LABELS)).toEqual(USAGE_ORDER);
  });
});

describe('usageLine', () => {
  it('joins the verdict, its detail and what else was not seen into one line', () => {
    const u = { ...base, status: 'used', lastSeen: LAST, events: 2, usedTypes: ['Read'], idleTypes: ['Delete'], since: SINCE };
    expect(usageLine(u)).toBe(`Last seen ${formatDateOnly(LAST)}; read · 2 times; Nothing seen of delete, measured since ${formatDateOnly(SINCE)}`);
  });

  it('is the verdict alone when there is nothing to add, and empty without an answer', () => {
    expect(usageLine({ ...base, status: 'notMeasured' })).toBe('Not measured');
    expect(usageLine(undefined)).toBe('');
  });
});

describe('usageText', () => {
  it('is nothing without an answer', () => {
    expect(usageText(undefined)).toBeNull();
    expect(usageText(null)).toBeNull();
  });

  it('says what a used permission was used for, when last, and how often where counted', () => {
    expect(usageText({ ...base, status: 'used', lastSeen: LAST, events: 7, usedTypes: ['Read', 'Write'] })).toEqual({
      key: 'used', main: `Last seen ${formatDateOnly(LAST)}`, detail: 'read, change · 7 times', also: '',
    });
  });

  it('says once for one, and gives no count when the source did not count', () => {
    expect(usageText({ ...base, status: 'used', lastSeen: LAST, events: 1, usedTypes: ['Read'] }).detail).toBe('read · once');
    expect(usageText({ ...base, status: 'used', lastSeen: LAST, events: null, usedTypes: ['Write'] }).detail).toBe('change');
    expect(usageText({ ...base, status: 'used', lastSeen: LAST, events: 0, usedTypes: ['Write'] }).detail).toBe('change · 0 times');
  });

  it('names what a used permission allows on top and was not seen, with the day measuring started', () => {
    const t = usageText({ ...base, status: 'used', lastSeen: LAST, events: 2, usedTypes: ['Read'], idleTypes: ['Write', 'Delete'], since: SINCE });
    expect(t.also).toBe(`Nothing seen of change, delete, measured since ${formatDateOnly(SINCE)}`);
  });

  it('says nothing was seen, never "not used", and always since when it is measured', () => {
    expect(usageText({ ...base, status: 'notUsed', idleTypes: ['Read'], since: SINCE })).toEqual({
      key: 'notUsed', main: 'Nothing seen', detail: `Measured since ${formatDateOnly(SINCE)}`, also: '',
    });
  });

  it('names what could not be measured on an unused permission, as not measured', () => {
    const t = usageText({ ...base, status: 'notUsed', idleTypes: ['Write'], since: SINCE, unmeasuredTypes: ['Read', 'Administer'] });
    expect(t.detail).toBe(`Measured since ${formatDateOnly(SINCE)}; not measured: read, manage access`);
  });

  it('says not measured, and nothing else, when nothing could be seen', () => {
    expect(usageText({ ...base, status: 'notMeasured', unmeasuredTypes: ['Read'] })).toEqual({ key: 'notMeasured', main: 'Not measured', detail: '', also: '' });
  });

  it('reads an answer with missing lists without failing', () => {
    expect(usageText({ status: 'notUsed', since: SINCE }).detail).toBe(`Measured since ${formatDateOnly(SINCE)}`);
    expect(usageText({ status: 'used', lastSeen: LAST, usedTypes: ['Read'] }).also).toBe('');
  });
});
