import { describe, it, expect } from 'vitest';
import { activityRowKey, stampActivityId, DEFAULT_OUTCOME } from './activityKeys.js';
import { normalizeRecords, deterministicGuid } from './normalization.js';

const OBSERVATION_COLUMNS = ['id', 'systemId', 'principalId', 'actorRef', 'resourceId', 'activityType', 'activityDetail', 'outcome',
  'observationKind', 'periodStart', 'periodEnd', 'firstObservedAt', 'lastObservedAt', 'eventCount', 'measuredAt'];
const COVERAGE_COLUMNS = ['id', 'systemId', 'resourceId', 'activityType', 'observationKind', 'coveredFrom', 'coveredTo', 'actorsKnown', 'note'];
const P1 = '11111111-1111-1111-1111-111111111111';
const R1 = '22222222-2222-2222-2222-222222222222';

const observation = (over = {}) => ({
  systemId: 7, principalId: P1, resourceId: R1, activityType: 'Write', outcome: 'Success',
  observationKind: 'Events', periodStart: '2026-12-16T00:00:00.000Z', ...over,
});
const keyOf = (row, columns = OBSERVATION_COLUMNS) => activityRowKey(row, new Set(columns)).key;

describe('activityRowKey', () => {
  it('is the source, actor, target, type, outcome, kind and period, in that order', () => {
    expect(activityRowKey(observation({ actorRef: 'S-1-5-21-9' }), new Set(OBSERVATION_COLUMNS))).toEqual({
      namespace: 'activity-observations',
      key: `7|${P1}|S-1-5-21-9|${R1}|Write|Success|Events|2026-12-16T00:00:00.000Z`,
    });
  });

  it('gives a different key for every part that differs', () => {
    const base = keyOf(observation());
    const variants = [
      { systemId: 8 }, { principalId: R1 }, { actorRef: 'x' }, { resourceId: P1 }, { activityType: 'Read' },
      { outcome: 'Failure' }, { observationKind: 'Summary' }, { periodStart: '2026-12-17T00:00:00.000Z' },
    ];
    const keys = variants.map(v => keyOf(observation(v)));
    expect(new Set([base, ...keys]).size).toBe(variants.length + 1);
  });

  it('ignores what is not part of the key: counts, moments, detail', () => {
    expect(keyOf(observation({ eventCount: 5, lastObservedAt: '2026-12-16T09:00:00Z', periodEnd: 'x', activityDetail: '{}' })))
      .toBe(keyOf(observation()));
  });

  it('reads one period spelled two ways as one period', () => {
    expect(keyOf(observation({ periodStart: '2026-12-16' }))).toBe(keyOf(observation({ periodStart: '2026-12-16T00:00:00Z' })));
    expect(keyOf(observation({ periodStart: '2026-12-16T01:00:00+01:00' }))).toBe(keyOf(observation()));
  });

  it('keeps a period that is no date as it was sent, and an absent part empty', () => {
    expect(keyOf(observation({ periodStart: 'last week' }))).toContain('|Events|last week');
    expect(keyOf({ systemId: 7, resourceId: R1, activityType: 'Write', outcome: 'Success', observationKind: 'LastKnown', periodStart: null, actorRef: '' }))
      .toBe(`7|||${R1}|Write|Success|LastKnown|`);
  });

  it('keys coverage on the source, resource, type and kind only', () => {
    const row = { systemId: 7, resourceId: R1, activityType: 'Read', observationKind: 'Events', coveredFrom: 'a', coveredTo: 'b', note: 'n' };
    expect(activityRowKey(row, new Set(COVERAGE_COLUMNS))).toEqual({ namespace: 'activity-coverage', key: `7|${R1}|Read|Events` });
    expect(keyOf({ ...row, resourceId: undefined }, COVERAGE_COLUMNS)).toBe('7||Read|Events');
  });

  it('is null for a table that holds no activity', () => {
    expect(activityRowKey(observation(), new Set(['id', 'systemId', 'displayName']))).toBeNull();
  });
});

describe('stampActivityId', () => {
  const toGuid = (namespace, key) => `${namespace}#${key}`;

  it('sets the id from the key and never keeps one that was sent', () => {
    const row = observation({ id: 'sent-by-the-crawler' });
    stampActivityId(row, new Set(OBSERVATION_COLUMNS), toGuid);
    expect(row.id).toBe(`activity-observations#${keyOf(observation())}`);
  });

  it('fills in the default outcome before the id is made, for undefined and for null', () => {
    for (const outcome of [undefined, null]) {
      const row = observation({ outcome });
      stampActivityId(row, new Set(OBSERVATION_COLUMNS), toGuid);
      expect(row.outcome).toBe(DEFAULT_OUTCOME);
      expect(row.id).toBe(`activity-observations#${keyOf(observation({ outcome: 'Success' }))}`);
    }
  });

  it('keeps a failure a failure', () => {
    const row = observation({ outcome: 'Failure' });
    stampActivityId(row, new Set(OBSERVATION_COLUMNS), toGuid);
    expect(row.outcome).toBe('Failure');
  });

  it('gives coverage an id and no outcome', () => {
    const row = { systemId: 7, activityType: 'Read', observationKind: 'Events' };
    stampActivityId(row, new Set(COVERAGE_COLUMNS), toGuid);
    expect(row).toEqual({ systemId: 7, activityType: 'Read', observationKind: 'Events', id: 'activity-coverage#7||Read|Events' });
  });

  it('leaves every other table alone', () => {
    const row = { id: 'kept', systemId: 7 };
    stampActivityId(row, new Set(['id', 'systemId', 'outcome']), toGuid);
    expect(row).toEqual({ id: 'kept', systemId: 7 });
  });
});

describe('normalizeRecords on activity tables', () => {
  const sent = { principalExternalId: 'tessa', resourceExternalId: 'lib-invoices', activityType: 'Write', observationKind: 'Events',
    periodStart: '2026-12-16', periodEnd: '2026-12-17', lastObservedAt: '2026-12-16T09:30:00Z', measuredAt: '2026-12-16T12:00:00Z',
    eventCount: 3, activityDetail: { FileModified: 3 } };
  const options = { idGeneration: 'deterministic', idPrefix: 'spo-activity-observations', systemPrefix: 'spo', systemId: 7 };

  it('derives the id after the system and the references are filled in', () => {
    const [row] = normalizeRecords([sent], OBSERVATION_COLUMNS, options);
    const principalId = deterministicGuid('spo-principals', 'tessa');
    const resourceId = deterministicGuid('spo-resources', 'lib-invoices');
    expect(row).toMatchObject({ systemId: 7, principalId, resourceId, outcome: 'Success', activityDetail: '{"FileModified":3}' });
    expect(row.id).toBe(deterministicGuid('activity-observations', `7|${principalId}||${resourceId}|Write|Success|Events|2026-12-16T00:00:00.000Z`));
  });

  it('lands the same observation on the same row, whatever the count, and another day on another', () => {
    const [first] = normalizeRecords([sent], OBSERVATION_COLUMNS, options);
    const [again] = normalizeRecords([{ ...sent, eventCount: 9, id: '33333333-3333-3333-3333-333333333333' }], OBSERVATION_COLUMNS, options);
    const [nextDay] = normalizeRecords([{ ...sent, periodStart: '2026-12-17' }], OBSERVATION_COLUMNS, options);
    expect(again.id).toBe(first.id);
    expect(nextDay.id).not.toBe(first.id);
  });

  it('keeps two systems that saw the same thing apart', () => {
    const [a] = normalizeRecords([sent], OBSERVATION_COLUMNS, options);
    const [b] = normalizeRecords([sent], OBSERVATION_COLUMNS, { ...options, systemId: 8 });
    expect(a.id).not.toBe(b.id);
  });

  it('gives no id to a record of another table', () => {
    const [row] = normalizeRecords([{ displayName: 'x' }], ['id', 'systemId', 'displayName'], { systemId: 7 });
    expect(row.id).toBeUndefined();
  });
});
