// The assignment-events ingest entity (migration 133): its schema, and the rule
// that events are only ever added.

import { describe, it, expect } from 'vitest';
import {
  validateRecords, validateEnvelope, validateAppendOnly,
  ENTITY_TABLE_MAP, ENTITY_KEY_MAP, ENTITY_SCOPE_MAP, APPEND_ONLY_ENTITIES, ASSIGNMENT_EVENT_TYPES,
} from './validation.js';
import { normalizeRecords } from './normalization.js';

const ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const RES = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const ACC = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const COLUMNS = ['id', 'systemId', 'externalId', 'resourceId', 'resourceName', 'principalId', 'eventType',
  'assignmentType', 'occurredAt', 'actorId', 'actorName', 'extendedAttributes'];
const valid = { id: ID, resourceId: RES, principalId: ACC, eventType: 'Added', occurredAt: '2026-11-20T10:00:00Z' };

describe('assignment-events — schema', () => {
  it('is stored in AssignmentEvents, keyed on id, with no scope of its own', () => {
    expect(ENTITY_TABLE_MAP['assignment-events']).toBe('AssignmentEvents');
    expect(ENTITY_KEY_MAP['assignment-events']).toEqual(['id']);
    expect(ENTITY_SCOPE_MAP['assignment-events']).toBeUndefined();
  });

  it('knows exactly two kinds of event', () => {
    expect(ASSIGNMENT_EVENT_TYPES).toEqual(['Added', 'Removed']);
  });

  it('accepts an event with a resource, an account, a kind and a moment', () => {
    expect(validateRecords([valid], 'assignment-events', 'native', 'delta')).toMatchObject({ valid: true });
    expect(validateRecords([{ ...valid, eventType: 'Removed', assignmentType: 'Eligible', actorName: 'MS-PIM' }], 'assignment-events', 'native', 'delta'))
      .toMatchObject({ valid: true });
  });

  it.each(['resourceId', 'principalId', 'eventType', 'occurredAt'])('refuses an event without %s', (field) => {
    const { [field]: _gone, ...rest } = valid;
    const result = validateRecords([rest], 'assignment-events', 'native', 'full');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain(field);
  });

  it('refuses a kind of event it does not know, naming the two it does', () => {
    const result = validateRecords([{ ...valid, eventType: 'Changed' }], 'assignment-events', 'native', 'delta');
    expect(result.errors).toEqual(["Record 0: 'eventType' must be one of: Added, Removed"]);
  });

  it('refuses an assignment type outside the three', () => {
    const result = validateRecords([{ ...valid, assignmentType: 'Owner' }], 'assignment-events', 'native', 'delta');
    expect(result.errors).toEqual(["Record 0: 'assignmentType' must be one of: Direct, Indirect, Eligible"]);
  });

  it('refuses a resource or an account that is not an id', () => {
    expect(validateRecords([{ ...valid, resourceId: 'SG-Finance' }], 'assignment-events', 'native', 'delta').valid).toBe(false);
    expect(validateRecords([{ ...valid, principalId: 'ann@example.com' }], 'assignment-events', 'native', 'delta').valid).toBe(false);
  });
});

describe('assignment-events — only ever added', () => {
  const envelope = (over) => ({ systemId: 4, records: [valid], ...over });

  it('lists assignment-events as append-only, and nothing else', () => {
    expect([...APPEND_ONLY_ENTITIES]).toEqual(['assignment-events']);
  });

  it('takes a delta', () => {
    expect(validateAppendOnly({ syncMode: 'delta' }, 'assignment-events')).toEqual([]);
    expect(validateEnvelope(envelope({ syncMode: 'delta' }), 'assignment-events')).toEqual({ valid: true, errors: [] });
  });

  it('refuses a full sync, which would remove every event older than the log window', () => {
    expect(validateEnvelope(envelope({ syncMode: 'full' }), 'assignment-events'))
      .toEqual({ valid: false, errors: ['assignment-events are only ever added: send syncMode "delta"'] });
  });

  it('refuses a batch that does not say its mode: a session would read it as full', () => {
    expect(validateAppendOnly({}, 'assignment-events')).toEqual(['assignment-events are only ever added: send syncMode "delta"']);
  });

  it('leaves every other entity alone', () => {
    expect(validateAppendOnly({ syncMode: 'full' }, 'resource-assignments')).toEqual([]);
    expect(validateAppendOnly({}, 'employment-periods')).toEqual([]);
  });
});

describe('assignment-events — normalization', () => {
  it('keeps the columns and moves anything else to extendedAttributes', () => {
    const [row] = normalizeRecords([{ ...valid, externalId: 'Directory_1:acc', resourceName: 'SG-Finance', actorType: 'Application' }], COLUMNS, { systemId: 4 });
    expect(row).toMatchObject({ id: ID, resourceId: RES, principalId: ACC, eventType: 'Added', resourceName: 'SG-Finance', occurredAt: '2026-11-20T10:00:00Z' });
    expect(JSON.parse(row.extendedAttributes)).toEqual({ actorType: 'Application' });
  });
});
