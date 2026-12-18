// What the ingest accepts as an activity observation and as coverage
// (docs/architecture/usage-evidence.md). The id rules are in activityKeys.test.js.
import { describe, it, expect } from 'vitest';
import { validateRecords, ENTITY_KEY_MAP, ENTITY_SCOPE_MAP, ENTITY_TABLE_MAP, ACTIVITY_TYPES, ACTIVITY_OUTCOMES, OBSERVATION_KINDS } from './validation.js';

const P1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const R1 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const observation = (over = {}) => ({
  principalId: P1, resourceId: R1, activityType: 'Write', observationKind: 'Events',
  periodStart: '2026-12-16', periodEnd: '2026-12-17', lastObservedAt: '2026-12-16T09:30:00Z',
  measuredAt: '2026-12-16T12:00:00Z', eventCount: 3, ...over,
});
const without = (record, ...fields) => Object.fromEntries(Object.entries(record).filter(([k]) => !fields.includes(k)));
const check = (record, mode = 'full') => validateRecords([record], 'activity-observations', undefined, mode);

describe('validateRecords: activity-observations', () => {
  it('accepts an account on a resource, counted for a period', () => {
    expect(check(observation())).toEqual({ valid: true, errors: [] });
  });

  it('accepts every activity type, outcome and kind of the closed lists, and nothing else', () => {
    for (const activityType of ACTIVITY_TYPES) expect(check(observation({ activityType })).valid).toBe(true);
    for (const outcome of ACTIVITY_OUTCOMES) expect(check(observation({ outcome })).valid).toBe(true);
    for (const observationKind of OBSERVATION_KINDS) expect(check(observation({ observationKind })).valid).toBe(true);
    // The source's own words are detail, not a type.
    expect(check(observation({ activityType: 'FileModified' })).errors.join()).toMatch(/activityType/);
    expect(check(observation({ activityType: 'Create' })).valid).toBe(false);
    expect(check(observation({ outcome: 'Denied' })).errors.join()).toMatch(/outcome/);
    expect(check(observation({ observationKind: 'Audit' })).errors.join()).toMatch(/observationKind/);
  });

  it('accepts the three shapes: an actor alone, a target alone, both', () => {
    expect(check(without(observation(), 'resourceId')).valid).toBe(true);
    expect(check(without(observation(), 'principalId')).valid).toBe(true);
    expect(check(without(observation({ actorRef: 'S-1-5-21-1-2-3-1104' }), 'principalId', 'resourceId')).valid).toBe(true);
    expect(check(without(observation({ principalExternalId: 'tessa', resourceExternalId: 'lib' }), 'principalId', 'resourceId')).valid).toBe(true);
  });

  it('refuses an observation of nobody on nothing', () => {
    const r = check(without(observation(), 'principalId', 'resourceId'));
    expect(r.valid).toBe(false);
    expect(r.errors.join()).toMatch(/principalId, principalExternalId, actorRef, resourceId, resourceExternalId/);
  });

  it.each(['activityType', 'observationKind', 'lastObservedAt', 'measuredAt'])('requires %s, in delta mode too: the id is made of the key', (field) => {
    for (const mode of ['full', 'delta']) {
      const r = check(without(observation(), field), mode);
      expect(r.valid).toBe(false);
      expect(r.errors.join()).toContain(field);
    }
  });

  it('takes the source\'s own words with their counts as detail, and a count as a number only', () => {
    expect(check(observation({ activityDetail: { FileModified: 2, FileUploaded: 1 } })).valid).toBe(true);
    expect(check(observation({ eventCount: 'three' })).valid).toBe(false);
  });

  it('refuses an account or resource reference that is no uuid', () => {
    expect(check(observation({ principalId: 'tessa.jacobs' })).valid).toBe(false);
    expect(check(observation({ resourceId: 'Invoices' })).valid).toBe(false);
  });
});

describe('validateRecords: activity-coverage', () => {
  const coverage = (over = {}) => ({
    resourceId: R1, activityType: 'Read', observationKind: 'Events',
    coveredFrom: '2026-12-16T00:00:00Z', coveredTo: '2026-12-16T12:00:00Z', actorsKnown: true, ...over,
  });
  const checkCoverage = (record, mode = 'full') => validateRecords([record], 'activity-coverage', undefined, mode);

  it('accepts coverage of one resource, and of the whole system', () => {
    expect(checkCoverage(coverage())).toEqual({ valid: true, errors: [] });
    expect(checkCoverage(without(coverage({ note: 'audit log keeps 180 days' }), 'resourceId')).valid).toBe(true);
  });

  it.each(['activityType', 'observationKind', 'coveredFrom', 'coveredTo'])('requires %s', (field) => {
    expect(checkCoverage(without(coverage(), field), 'delta').errors.join()).toContain(field);
  });

  it('shares the closed lists with the observations', () => {
    expect(checkCoverage(coverage({ activityType: 'PageViewed' })).valid).toBe(false);
    expect(checkCoverage(coverage({ observationKind: 'Guess' })).valid).toBe(false);
  });
});

describe('activity entities in the ingest maps', () => {
  it('write their own tables, keyed on the derived id', () => {
    expect(ENTITY_TABLE_MAP['activity-observations']).toBe('ActivityObservations');
    expect(ENTITY_TABLE_MAP['activity-coverage']).toBe('ActivityCoverage');
    expect(ENTITY_KEY_MAP['activity-observations']).toEqual(['id']);
    expect(ENTITY_KEY_MAP['activity-coverage']).toEqual(['id']);
  });

  it('let a full sync replace one kind and one period, not everything the source ever sent', () => {
    expect(ENTITY_SCOPE_MAP['activity-observations']).toEqual(['observationKind', 'periodStart', 'activityType']);
    expect(ENTITY_SCOPE_MAP['activity-coverage']).toEqual(['observationKind']);
  });
});

describe('enabledActivities on a resource', () => {
  const check = (enabledActivities) => validateRecords([{ displayName: 'Invoices: Modify', resourceType: 'NtfsPermission', enabledActivities }], 'resources', 'deterministic', 'full');

  it('accepts activity types, in any order, and an empty list', () => {
    expect(check(['Write', 'Read', 'Delete'])).toEqual({ valid: true, errors: [] });
    expect(check([]).valid).toBe(true);
  });

  it('accepts every activity type at once: Full Control', () => {
    expect(check([...ACTIVITY_TYPES]).valid).toBe(true);
  });

  it.each([
    ['a value outside the list', ['Read', 'Browse'], 'must be one of'],
    ['the right word in the wrong case', ['read'], 'must be one of'],
    ['a value twice', ['Read', 'Read'], 'holds a value twice'],
    ['a string instead of a list', 'Read', 'must be a list of strings'],
  ])('refuses %s', (_name, value, message) => {
    const result = check(value);
    expect(result.valid).toBe(false);
    expect(result.errors.join()).toContain(message);
  });
});
