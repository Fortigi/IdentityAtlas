// The employment-periods ingest entity (migration 131): its schema, the date
// type it introduced, and how its references resolve.

import { describe, it, expect } from 'vitest';
import { validateRecords, ENTITY_TABLE_MAP, ENTITY_KEY_MAP, ENTITY_SCOPE_MAP } from './validation.js';
import { validateDateValue, validateFieldValue } from './validation.helpers.js';
import { normalizeRecords, deterministicGuid } from './normalization.js';

const UUID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const COLUMNS = ['id', 'systemId', 'identityId', 'externalId', 'displayName', 'validFrom', 'validTo', 'department',
  'contextId', 'jobTitle', 'managerIdentityId', 'employeeType', 'companyName', 'extendedAttributes'];

describe('validateDateValue', () => {
  it('accepts a calendar date', () => {
    expect(validateDateValue('validFrom', '2024-02-29', 3)).toEqual([]);
  });

  it.each([
    ['a day that does not exist', '2023-02-29'],
    ['a month that does not exist', '2024-13-01'],
    ['a timestamp', '2024-03-01T00:00:00Z'],
    ['a date with a time', '2024-03-01 00:00'],
    ['another order', '01-03-2024'],
    ['a short year', '24-03-01'],
    ['an empty string', ''],
    ['a number', 20240301],
    ['a Date object', new Date('2024-03-01')],
  ])('refuses %s, naming the record and the field', (_what, value) => {
    expect(validateDateValue('validTo', value, 3)).toEqual(["Record 3: 'validTo' must be a date (YYYY-MM-DD)"]);
  });
});

describe('validateFieldValue — date', () => {
  it('checks a date field as a date', () => {
    expect(validateFieldValue('validFrom', { type: 'date' }, '2024-03-01', 0, { fields: {} }, 'provided')).toEqual([]);
    expect(validateFieldValue('validFrom', { type: 'date' }, 'yesterday', 0, { fields: {} }, 'provided'))
      .toEqual(["Record 0: 'validFrom' must be a date (YYYY-MM-DD)"]);
  });

  it('does not check a string field as a date', () => {
    expect(validateFieldValue('department', { type: 'string' }, 'yesterday', 0, { fields: {} }, 'provided')).toEqual([]);
  });
});

describe('employment-periods — schema', () => {
  const valid = { identityId: UUID, validFrom: '2021-06-01' };

  it('is stored in EmploymentPeriods, keyed on id, with no scope of its own', () => {
    expect(ENTITY_TABLE_MAP['employment-periods']).toBe('EmploymentPeriods');
    expect(ENTITY_KEY_MAP['employment-periods']).toEqual(['id']);
    expect(ENTITY_SCOPE_MAP['employment-periods']).toBeUndefined();
  });

  it('accepts a period with only a person and a start', () => {
    expect(validateRecords([{ id: UUID, ...valid }], 'employment-periods')).toMatchObject({ valid: true });
  });

  it('accepts the person by external id', () => {
    const rec = { externalId: 'version:7', identityExternalId: 'E0817', validFrom: '2021-06-01' };
    expect(validateRecords([rec], 'employment-periods', 'deterministic')).toMatchObject({ valid: true });
  });

  it('refuses a period without a person', () => {
    const result = validateRecords([{ id: UUID, validFrom: '2021-06-01' }], 'employment-periods');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/identityId/);
  });

  it('refuses a period without a start', () => {
    const result = validateRecords([{ id: UUID, identityId: UUID }], 'employment-periods');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/validFrom/);
  });

  it('refuses an end that is not a date, and accepts an open end', () => {
    expect(validateRecords([{ id: UUID, ...valid, validTo: '2026-12-10T00:00:00Z' }], 'employment-periods').errors)
      .toEqual(["Record 0: 'validTo' must be a date (YYYY-MM-DD)"]);
    expect(validateRecords([{ id: UUID, ...valid, validTo: null }], 'employment-periods').valid).toBe(true);
  });
});

describe('employment-periods — references', () => {
  const [rec] = normalizeRecords([{
    externalId: 'version:1490', identityExternalId: 'E0817', managerIdentityExternalId: 'E0064',
    contextExternalId: 'department:7', validFrom: '2021-06-01', validTo: '2026-12-10',
    department: 'Support', jobTitle: 'Support Engineer', changeReason: 'Promotion',
  }], COLUMNS, { idGeneration: 'deterministic', idPrefix: 'odoo-sys9-employment-periods', systemPrefix: 'odoo-sys9', systemId: 9 });

  it('derives its own id from its external id', () => {
    expect(rec.id).toBe(deterministicGuid('odoo-sys9-employment-periods', 'version:1490'));
    expect(rec.externalId).toBe('version:1490');
  });

  it('points at the person, the manager and the department the same source loaded', () => {
    expect(rec.identityId).toBe(deterministicGuid('odoo-sys9-identities', 'E0817'));
    expect(rec.managerIdentityId).toBe(deterministicGuid('odoo-sys9-identities', 'E0064'));
    expect(rec.contextId).toBe(deterministicGuid('odoo-sys9-contexts', 'department:7'));
  });

  it('is stamped with the sending system, and keeps what has no column as an extended attribute', () => {
    expect(rec.systemId).toBe(9);
    expect(rec.validTo).toBe('2026-12-10');
    expect(JSON.parse(rec.extendedAttributes)).toEqual({ changeReason: 'Promotion' });
  });
});
