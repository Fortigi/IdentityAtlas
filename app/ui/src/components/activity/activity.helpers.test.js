import { describe, it, expect } from 'vitest';
import {
  ACTIVITY_LABELS, ACTIVITY_VERBS, activityVerbs, activityLabel, countText, actorOf, rowKey, coverageText, emptyResourceText,
} from './activity.helpers';
import { formatDateOnly } from '@ui/utils/formatters';
import activityTypes from '../../../../../tools/crawlers/shared/vocabularies/activity-types.json';

const SINCE = '2026-11-12T00:00:00.000Z';

describe('activityLabel', () => {
  it('has wording for every activity type of the model, and for nothing else', () => {
    const types = activityTypes.values.map(v => v.value).sort();
    expect(Object.keys(ACTIVITY_LABELS).sort()).toEqual(types);
  });

  it('has a verb for every activity type of the model, and for nothing else', () => {
    expect(Object.keys(ACTIVITY_VERBS).sort()).toEqual(activityTypes.values.map(v => v.value).sort());
  });

  it('lists what a permission allows as verbs', () => {
    expect(activityVerbs(['Read', 'Write', 'Administer'])).toBe('read, change, manage access');
    expect(activityVerbs(['Teleport'])).toBe('teleport');
    expect(activityVerbs(undefined)).toBe('');
  });

  it('reads a known type as its wording and an unknown one as itself', () => {
    expect(activityLabel('Write')).toBe('Changed');
    expect(activityLabel('Administer')).toBe('Managed access');
    expect(activityLabel('Teleport')).toBe('Teleport');
    expect(activityLabel(null)).toBe('');
  });
});

describe('countText', () => {
  it('is null when the source did not count, so "0" is never invented', () => {
    expect(countText(null, SINCE)).toBeNull();
    expect(countText(undefined, SINCE)).toBeNull();
  });

  it('keeps a counted zero apart from "not counted"', () => {
    expect(countText(0, null)).toBe('0 times');
  });

  it('says once for one, also when the driver hands the count over as text', () => {
    expect(countText(1, null)).toBe('once');
    expect(countText('1', null)).toBe('once');
    expect(countText('12', null)).toBe('12 times');
  });

  it('names the day the counting started', () => {
    expect(countText(7, SINCE)).toBe(`7 times since ${formatDateOnly(SINCE)}`);
  });
});

describe('actorOf', () => {
  it('prefers the matched account over the logged name', () => {
    expect(actorOf({ principalId: 'p1', displayName: 'Tessa', actorRef: 'LAB\\tessa' }))
      .toEqual({ kind: 'account', label: 'Tessa' });
  });

  it('falls back to the id for an account without a name', () => {
    expect(actorOf({ principalId: 'p1', displayName: null })).toEqual({ kind: 'account', label: 'p1' });
  });

  it('shows the logged name when no account matched', () => {
    expect(actorOf({ principalId: null, actorRef: 'LAB\\ghost' })).toEqual({ kind: 'unmatched', label: 'LAB\\ghost' });
  });

  it('says unknown when the source does not say who', () => {
    expect(actorOf({ principalId: null, actorRef: null })).toEqual({ kind: 'unknown', label: 'Unknown account' });
  });
});

describe('rowKey', () => {
  it('differs for two activity types of one account, and for two unmatched names', () => {
    expect(rowKey({ principalId: 'p1', activityType: 'Read' })).not.toBe(rowKey({ principalId: 'p1', activityType: 'Write' }));
    expect(rowKey({ actorRef: 'a', activityType: 'Read' })).not.toBe(rowKey({ actorRef: 'b', activityType: 'Read' }));
  });
});

describe('coverageText', () => {
  const base = { activityType: 'Read', observationKind: 'Events', coveredFrom: SINCE, actorsKnown: true, scope: 'resource' };

  it('says what is measured, since when and how', () => {
    expect(coverageText(base)).toBe(`Read: measured since ${formatDateOnly(SINCE)}, counted per day`);
  });

  it('says so when only the latest moment is kept and nobody is named', () => {
    expect(coverageText({ ...base, activityType: 'Write', observationKind: 'LastKnown', actorsKnown: false }))
      .toBe(`Changed: measured since ${formatDateOnly(SINCE)}, latest moment only, without who did it`);
  });

  it('names the resource above that the declaration comes from', () => {
    expect(coverageText({ ...base, scope: 'above', declaredOnName: 'Finance share' }))
      .toBe(`Read: measured since ${formatDateOnly(SINCE)}, counted per day, as part of Finance share`);
  });

  it('does not name a resource above when it has no name', () => {
    expect(coverageText({ ...base, scope: 'above', declaredOnName: null })).not.toContain('as part of');
  });

  it('marks a declaration for the whole system, and skips an unknown kind', () => {
    expect(coverageText({ ...base, observationKind: 'Other', scope: 'system' }))
      .toBe(`Read: measured since ${formatDateOnly(SINCE)}, for the whole system`);
  });
});

describe('emptyResourceText', () => {
  it('refuses to call an unmeasured resource unused', () => {
    expect(emptyResourceText([])).toMatch(/not measured/);
    expect(emptyResourceText(undefined)).toMatch(/not measured/);
  });

  it('counts from the earliest day anything was measured', () => {
    const text = emptyResourceText([{ coveredFrom: '2026-12-01T00:00:00.000Z' }, { coveredFrom: SINCE }]);
    expect(text).toBe(`No activity seen since ${formatDateOnly(SINCE)}, when measuring started.`);
  });

  it('gives no date when the declarations carry none', () => {
    expect(emptyResourceText([{ coveredFrom: null }])).toBe('No activity seen.');
  });
});
