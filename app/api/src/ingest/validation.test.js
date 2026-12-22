/**
 * Unit tests for ingest/validation.js
 *
 * Run: npm test (from app/api/)
 */

import { describe, it, expect } from 'vitest';
import {
  validateEnvelope, validateRecords, ASSIGNMENT_ORIGINS, ENTITY_KEY_MAP, ENTITY_SCOPE_MAP,
  ASSIGNMENT_TYPES, sqlStringLiteral, vocabularySqlList, assignmentTypeSqlList,
} from './validation.js';

// ── SQL value lists (#1887 D15) ───────────────────────────────────────────────

describe('vocabulary SQL lists', () => {
  it('quotes a value and doubles a quote inside it', () => {
    expect(sqlStringLiteral('Direct')).toBe("'Direct'");
    expect(sqlStringLiteral("O'Brien")).toBe("'O''Brien'");
    expect(sqlStringLiteral("'; DROP TABLE x; --")).toBe("'''; DROP TABLE x; --'");
  });

  it('renders every assignment type, in vocabulary order, by default', () => {
    expect(assignmentTypeSqlList()).toBe(ASSIGNMENT_TYPES.map(v => `'${v}'`).join(', '));
  });

  it('renders a chosen subset of the vocabulary', () => {
    expect(assignmentTypeSqlList(['Direct', 'Eligible'])).toBe("'Direct', 'Eligible'");
  });

  it('refuses a value the vocabulary does not list, naming it', () => {
    expect(() => assignmentTypeSqlList(['Direct', "x') OR 1=1 --"])).toThrow(/is not a "assignment-types" value/);
    expect(() => vocabularySqlList('assignment-types', ['Owner'])).toThrow(/"Owner"/);
  });
});

// ── validateEnvelope ──────────────────────────────────────────────────────────

describe('validateEnvelope', () => {
  const validBase = {
    systemId: '11111111-1111-1111-1111-111111111111',
    records: [{ displayName: 'Test' }],
  };

  it('accepts a minimal valid envelope', () => {
    const result = validateEnvelope(validBase, 'principals');
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects null body', () => {
    const result = validateEnvelope(null, 'principals');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/JSON object/);
  });

  it('rejects non-object body', () => {
    const result = validateEnvelope('a string', 'principals');
    expect(result.valid).toBe(false);
  });

  it('requires systemId for non-systems entity types', () => {
    const { systemId: _, ...noId } = validBase;
    const result = validateEnvelope(noId, 'principals');
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('systemId is required');
  });

  it('does not require systemId for systems entity type', () => {
    const body = { records: [{ displayName: 'S', systemType: 'EntraID' }] };
    const result = validateEnvelope(body, 'systems');
    expect(result.valid).toBe(true);
  });

  it('rejects missing records field', () => {
    const result = validateEnvelope({ systemId: validBase.systemId }, 'principals');
    expect(result.valid).toBe(false);
    // validateEnvelope treats undefined/null `records` as an empty array
    // (PowerShell's ConvertTo-Json serialises @() as null, so we have to
    // be lenient there). A body with no records AND no deletedIds still
    // fails, but with "cannot be empty" rather than "must be an array".
    expect(result.errors.some(e => /records.*cannot be empty|records must be an array/.test(e))).toBe(true);
  });

  it('rejects empty records array', () => {
    const result = validateEnvelope({ ...validBase, records: [] }, 'principals');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /cannot be empty/.test(e))).toBe(true);
  });

  it('rejects records array exceeding 50 000', () => {
    const big = { ...validBase, records: new Array(50001).fill({ displayName: 'x' }) };
    const result = validateEnvelope(big, 'principals');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /50,000/.test(e))).toBe(true);
  });

  it('accepts syncMode "full"', () => {
    const result = validateEnvelope({ ...validBase, syncMode: 'full' }, 'principals');
    expect(result.valid).toBe(true);
  });

  it('accepts syncMode "delta"', () => {
    const result = validateEnvelope({ ...validBase, syncMode: 'delta' }, 'principals');
    expect(result.valid).toBe(true);
  });

  it('rejects invalid syncMode', () => {
    const result = validateEnvelope({ ...validBase, syncMode: 'partial' }, 'principals');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /syncMode/.test(e))).toBe(true);
  });

  it('accepts idGeneration "native"', () => {
    const result = validateEnvelope({ ...validBase, idGeneration: 'native' }, 'principals');
    expect(result.valid).toBe(true);
  });

  it('accepts idGeneration "deterministic" with idPrefix', () => {
    const result = validateEnvelope(
      { ...validBase, idGeneration: 'deterministic', idPrefix: 'sys1' },
      'principals'
    );
    expect(result.valid).toBe(true);
  });

  it('rejects idGeneration "deterministic" without idPrefix', () => {
    const result = validateEnvelope(
      { ...validBase, idGeneration: 'deterministic' },
      'principals'
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /idPrefix/.test(e))).toBe(true);
  });

  it('rejects unknown idGeneration value', () => {
    const result = validateEnvelope({ ...validBase, idGeneration: 'random' }, 'principals');
    expect(result.valid).toBe(false);
  });
});

// ── validateRecords — principals ──────────────────────────────────────────────

describe('validateRecords — principals', () => {
  const validPrincipal = {
    id: '22222222-2222-2222-2222-222222222222',
    displayName: 'Alice Johnson',
    principalType: 'User',
  };

  it('accepts a valid principal record', () => {
    const result = validateRecords([validPrincipal], 'principals');
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('requires displayName', () => {
    const { displayName: _, ...noName } = validPrincipal;
    const result = validateRecords([noName], 'principals');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /displayName/.test(e))).toBe(true);
  });

  it('rejects empty displayName', () => {
    const result = validateRecords([{ ...validPrincipal, displayName: '' }], 'principals');
    expect(result.valid).toBe(false);
  });

  it('rejects invalid UUID in id field', () => {
    const result = validateRecords([{ ...validPrincipal, id: 'not-a-uuid' }], 'principals');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /UUID/.test(e))).toBe(true);
  });

  it('allows missing id when idGeneration is deterministic', () => {
    const { id: _, ...noId } = validPrincipal;
    const result = validateRecords([noId], 'principals', 'deterministic');
    expect(result.valid).toBe(true);
  });

  it('allows non-UUID id when idGeneration is deterministic', () => {
    const result = validateRecords(
      [{ ...validPrincipal, id: 'EMPLOYEE-001' }],
      'principals',
      'deterministic'
    );
    expect(result.valid).toBe(true);
  });

  it('rejects invalid principalType enum value', () => {
    const result = validateRecords(
      [{ ...validPrincipal, principalType: 'Robot' }],
      'principals'
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /principalType/.test(e))).toBe(true);
  });

  it('accepts all valid principalType values', () => {
    const types = ['User', 'ServicePrincipal', 'ManagedIdentity', 'WorkloadIdentity', 'AIAgent', 'ExternalUser', 'SharedMailbox', 'MachineAccount'];
    for (const t of types) {
      const result = validateRecords([{ ...validPrincipal, principalType: t }], 'principals');
      expect(result.valid, `Expected valid for principalType=${t}`).toBe(true);
    }
  });

  it('accepts MachineAccount and still rejects the other spellings of a computer account', () => {
    // A computer account has ONE accepted spelling. The near-misses a source
    // might reach for (`Computer`, `Device`, `machine`) are the drift this type
    // exists to prevent, so they have to keep failing — the pair is what makes
    // the accepted value mean something.
    expect(validateRecords([{ ...validPrincipal, principalType: 'MachineAccount' }], 'principals').valid).toBe(true);
    for (const wrong of ['Computer', 'Device', 'machine', 'machineaccount']) {
      const result = validateRecords([{ ...validPrincipal, principalType: wrong }], 'principals');
      expect(result.valid, `Expected invalid for principalType=${wrong}`).toBe(false);
      expect(result.errors.some(e => /principalType/.test(e))).toBe(true);
    }
  });

  it('rejects displayName exceeding 500 chars', () => {
    const result = validateRecords(
      [{ ...validPrincipal, displayName: 'A'.repeat(501) }],
      'principals'
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /max length/.test(e))).toBe(true);
  });

  it('rejects non-string displayName', () => {
    const result = validateRecords([{ ...validPrincipal, displayName: 123 }], 'principals');
    expect(result.valid).toBe(false);
  });

  it('rejects invalid UUID in managerId', () => {
    const result = validateRecords(
      [{ ...validPrincipal, managerId: 'not-a-uuid' }],
      'principals'
    );
    expect(result.valid).toBe(false);
  });

  it('accepts valid UUID in managerId', () => {
    const result = validateRecords(
      [{ ...validPrincipal, managerId: '33333333-3333-3333-3333-333333333333' }],
      'principals'
    );
    expect(result.valid).toBe(true);
  });

  it('accepts a managerExternalId that is NOT a UUID — a source id rarely is', () => {
    // The whole point of the field: IdentityIQ hands out ids like '0a00016e…'
    // and an HR export hands out employee numbers. Validating this as a UUID
    // would reject every source the field exists for.
    const result = validateRecords([{ ...validPrincipal, managerExternalId: '8a8a01…managerkey' }], 'principals');
    expect(result.valid).toBe(true);
  });

  it('rejects a managerExternalId past the column length', () => {
    const result = validateRecords([{ ...validPrincipal, managerExternalId: 'x'.repeat(501) }], 'principals');
    expect(result.valid).toBe(false);
  });
});

// ── validateRecords — resource-assignments ────────────────────────────────────

describe('validateRecords — resource-assignments', () => {
  const validAssignment = {
    resourceId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    principalId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    assignmentType: 'Direct',
  };

  it('accepts a valid assignment record', () => {
    const result = validateRecords([validAssignment], 'resource-assignments');
    expect(result.valid).toBe(true);
  });

  it('requires resourceId', () => {
    const { resourceId: _, ...noRes } = validAssignment;
    const result = validateRecords([noRes], 'resource-assignments');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /resourceId/.test(e))).toBe(true);
  });

  it('requires principalId', () => {
    const { principalId: _, ...noPrinc } = validAssignment;
    const result = validateRecords([noPrinc], 'resource-assignments');
    expect(result.valid).toBe(false);
  });

  it('requires assignmentType', () => {
    const { assignmentType: _, ...noType } = validAssignment;
    const result = validateRecords([noType], 'resource-assignments');
    expect(result.valid).toBe(false);
  });

  it('rejects invalid assignmentType', () => {
    const result = validateRecords(
      [{ ...validAssignment, assignmentType: 'Temporary' }],
      'resource-assignments'
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /assignmentType/.test(e))).toBe(true);
  });

  it('accepts all valid assignmentType values', () => {
    // The assignment-model redesign narrowed assignmentType to the three
    // universal "how" values (see ASSIGNMENT_TYPES in validation.js + the hard
    // rule in assignmentTypes.guard.test.js).
    const allTypes = ['Direct', 'Indirect', 'Eligible'];
    for (const t of allTypes) {
      const result = validateRecords([{ ...validAssignment, assignmentType: t }], 'resource-assignments');
      expect(result.valid, `Expected valid for assignmentType=${t}`).toBe(true);
    }
  });
});

// ── validateRecords — assignment origin ───────────────────────────────────────

describe.each([
  ['resource-assignments', { principalId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' }],
  ['resource-assignments-identity', { identityId: 'cccccccc-cccc-cccc-cccc-cccccccccccc' }],
])('validateRecords — origin on %s', (entityType, holder) => {
  const base = { resourceId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', assignmentType: 'Direct', ...holder };

  it('is exactly the three universal origins', () => {
    expect(ASSIGNMENT_ORIGINS).toEqual(['Automatic', 'Requested', 'Discovered']);
  });

  it.each(ASSIGNMENT_ORIGINS)('accepts origin %s', (origin) => {
    expect(validateRecords([{ ...base, origin, originDetail: 'LCM' }], entityType).valid).toBe(true);
  });

  it('accepts a record with no origin at all, and an explicit null', () => {
    expect(validateRecords([base], entityType).valid).toBe(true);
    expect(validateRecords([{ ...base, origin: null, originDetail: null }], entityType).valid).toBe(true);
  });

  // A source's own word is not an origin: it belongs in originDetail. And the
  // list is case-sensitive, like assignmentType.
  it.each(['Rule', 'Aggregation', 'automatic', ''])('rejects origin %j and names the field', (origin) => {
    const result = validateRecords([{ ...base, origin }], entityType);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/'origin' must be one of: Automatic, Requested, Discovered/);
  });

  it('bounds originDetail at 100 characters', () => {
    expect(validateRecords([{ ...base, originDetail: 'x'.repeat(100) }], entityType).valid).toBe(true);
    const result = validateRecords([{ ...base, originDetail: 'x'.repeat(101) }], entityType);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/originDetail/);
  });

  // The property that keeps every existing connector working: origin describes
  // a grant, it does not identify one, so it can change without creating a
  // second row and without splitting a reconcile scope.
  it('is not part of the row key or the reconcile scope', () => {
    for (const field of ['origin', 'originDetail']) {
      expect(ENTITY_KEY_MAP[entityType]).not.toContain(field);
      expect(ENTITY_SCOPE_MAP[entityType]).not.toContain(field);
    }
  });
});

// ── validateRecords — resource-relationships ──────────────────────────────────

describe('validateRecords — resource-relationships', () => {
  const validRel = {
    parentResourceId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    childResourceId:  'dddddddd-dddd-dddd-dddd-dddddddddddd',
    relationshipType: 'Contains',
  };

  it('accepts a valid relationship record', () => {
    const result = validateRecords([validRel], 'resource-relationships');
    expect(result.valid).toBe(true);
  });

  it('rejects invalid relationshipType', () => {
    const result = validateRecords(
      [{ ...validRel, relationshipType: 'Owns' }],
      'resource-relationships'
    );
    expect(result.valid).toBe(false);
  });

  it('accepts all valid relationshipType values', () => {
    // Keep this in sync with RELATIONSHIP_TYPES in validation.js.
    const allTypes = ['Contains', 'GrantsAccessTo', 'DelegatesScope', 'HasAppRole', 'HasOwnership', 'HasAppOwnership'];
    for (const t of allTypes) {
      const result = validateRecords([{ ...validRel, relationshipType: t }], 'resource-relationships');
      expect(result.valid, `Expected valid for relationshipType=${t}`).toBe(true);
    }
  });
});

// ── validateRecords — principal-relationships ─────────────────────────────────

describe('validateRecords — principal-relationships', () => {
  const validPR = {
    principalId:        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    relatedPrincipalId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    relationshipType:   'Owner',
  };

  it('accepts a valid Owner record', () => {
    expect(validateRecords([validPR], 'principal-relationships').valid).toBe(true);
  });

  it('accepts a valid Sponsor record', () => {
    expect(validateRecords([{ ...validPR, relationshipType: 'Sponsor' }], 'principal-relationships').valid).toBe(true);
  });

  it('accepts a SyncedFrom record: a source may state that one account is a synced copy of another', () => {
    expect(validateRecords([{ ...validPR, relationshipType: 'SyncedFrom' }], 'principal-relationships').valid).toBe(true);
  });

  it('rejects an unknown relationshipType', () => {
    expect(validateRecords([{ ...validPR, relationshipType: 'Manager' }], 'principal-relationships').valid).toBe(false);
  });

  it('rejects a record missing both principalId and its external alias', () => {
    const r = validateRecords([{ relatedPrincipalId: validPR.relatedPrincipalId, relationshipType: 'Owner' }], 'principal-relationships');
    expect(r.valid).toBe(false);
  });

  it('accepts external-id aliases in place of the UUIDs', () => {
    const r = validateRecords(
      [{ principalExternalId: 'agent-1', relatedPrincipalExternalId: 'owner-1', relationshipType: 'Owner' }],
      'principal-relationships',
    );
    expect(r.valid).toBe(true);
  });
});

// ── validateRecords — resources governanceResource ──────────────────────────

describe('validateRecords — resources governanceResource', () => {
  it('accepts a boolean governanceResource on a governance resource', () => {
    const r = validateRecords(
      [{ displayName: 'Marketing role', resourceType: 'BusinessRole', governanceResource: true }],
      'resources',
    );
    expect(r.valid).toBe(true);
  });
});

// ── validateRecords — resource-assignments XOR check (T7.3) ──────────────────

describe('validateRecords — resource-assignments XOR check', () => {
  const validAssignment = {
    resourceId:    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    principalId:   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    assignmentType: 'Direct',
  };

  it('rejects a record that carries identityId on the principal endpoint', () => {
    const result = validateRecords([{
      ...validAssignment,
      identityId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    }], 'resource-assignments');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /resource-assignments-identity/.test(e))).toBe(true);
  });

  it('rejects a record that carries identityExternalId on the principal endpoint', () => {
    const result = validateRecords([{
      ...validAssignment,
      identityExternalId: 'alice',
    }], 'resource-assignments');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /resource-assignments-identity/.test(e))).toBe(true);
  });

  it('accepts a clean principal-only record (no identity side-fields)', () => {
    const result = validateRecords([validAssignment], 'resource-assignments');
    expect(result.valid).toBe(true);
  });
});

// ── validateRecords — resource-assignments-identity (T7.1) ───────────────────

describe('validateRecords — resource-assignments-identity', () => {
  const validIdentityAssignment = {
    resourceId:    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    identityId:    'cccccccc-cccc-cccc-cccc-cccccccccccc',
    assignmentType: 'Direct',
  };

  it('accepts a valid identity assignment with explicit identityId (T7.1)', () => {
    const result = validateRecords([validIdentityAssignment], 'resource-assignments-identity');
    expect(result.valid).toBe(true);
  });

  it('accepts a record using identityExternalId in place of identityId', () => {
    const { identityId: _, ...withExternal } = validIdentityAssignment;
    const result = validateRecords([{ ...withExternal, identityExternalId: 'alice' }], 'resource-assignments-identity');
    expect(result.valid).toBe(true);
  });

  it('accepts a record using resourceExternalId in place of resourceId', () => {
    const { resourceId: _, ...withExternal } = validIdentityAssignment;
    const result = validateRecords([{ ...withExternal, resourceExternalId: 'role-123' }], 'resource-assignments-identity');
    expect(result.valid).toBe(true);
  });

  it('requires assignmentType', () => {
    const { assignmentType: _, ...noType } = validIdentityAssignment;
    const result = validateRecords([noType], 'resource-assignments-identity');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /assignmentType/.test(e))).toBe(true);
  });

  it('requires one of resourceId / resourceExternalId', () => {
    const { resourceId: _, ...noRes } = validIdentityAssignment;
    const result = validateRecords([noRes], 'resource-assignments-identity');
    expect(result.valid).toBe(false);
  });

  it('requires one of identityId / identityExternalId', () => {
    const { identityId: _, ...noId } = validIdentityAssignment;
    const result = validateRecords([noId], 'resource-assignments-identity');
    expect(result.valid).toBe(false);
  });

  it('rejects an invalid assignmentType value', () => {
    const result = validateRecords([{ ...validIdentityAssignment, assignmentType: 'NotAType' }], 'resource-assignments-identity');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /assignmentType/.test(e))).toBe(true);
  });

  it('rejects a malformed identityId UUID', () => {
    const result = validateRecords([{ ...validIdentityAssignment, identityId: 'not-a-uuid' }], 'resource-assignments-identity');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /UUID/.test(e))).toBe(true);
  });
});

// ── ENTITY_KEY_MAP — resource-assignments-identity key columns (T7.11) ────────

describe('ENTITY_KEY_MAP — resource-assignments-identity', () => {
  it('uses identityId as key column, not principalId', async () => {
    const { ENTITY_KEY_MAP } = await import('./validation.js');
    expect(ENTITY_KEY_MAP['resource-assignments-identity'])
      .toEqual(['resourceId', 'identityId', 'assignmentType', 'governed']);
  });

  it('principal endpoint still uses principalId as key column (T7.2)', async () => {
    const { ENTITY_KEY_MAP } = await import('./validation.js');
    expect(ENTITY_KEY_MAP['resource-assignments'])
      .toEqual(['resourceId', 'principalId', 'assignmentType', 'governed']);
  });
});

// ── ENTITY_SCOPE_MAP — assignment reconcile partition ────────────────────────
// Assignment-model redesign, phase 1: the full-sync reconcile delete may
// partition on the resource axis. Both assignment scopes accept resourceType in
// addition to assignmentType. assignmentType must remain first/present so a
// crawler that sends only it keeps the exact same delete scope as before.

describe('ENTITY_SCOPE_MAP — assignment scopes', () => {
  it('both assignment scopes accept assignmentType and resourceType', async () => {
    const { ENTITY_SCOPE_MAP } = await import('./validation.js');
    for (const entity of ['resource-assignments', 'resource-assignments-identity']) {
      expect(ENTITY_SCOPE_MAP[entity]).toContain('assignmentType');
      expect(ENTITY_SCOPE_MAP[entity]).toContain('resourceType');
    }
  });
});

// The Entra crawler uploads one access-review round per full sync; the reconcile
// delete must stay inside that round, or every upload would wipe the decisions of
// all the finished rounds it deliberately did not re-read.
describe('ENTITY_SCOPE_MAP — certification scope', () => {
  it('narrows a certifications full sync to one campaign, and only that', async () => {
    const { ENTITY_SCOPE_MAP } = await import('./validation.js');
    const { buildScope } = await import('../routes/ingest/helpers.js');
    const scope = buildScope(
      { certificationCampaignId: 'camp-7', reviewInstanceId: 'inst-7', decision: 'Approve' },
      ENTITY_SCOPE_MAP['governance/certifications'],
    );
    expect(scope).toEqual({ certificationCampaignId: 'camp-7' });
  });

  it('no longer takes the round a decision used to repeat', async () => {
    const { SCHEMAS } = await import('./validation.js');
    const fields = Object.keys(SCHEMAS['governance/certifications'].fields);
    for (const gone of ['reviewDefinitionId', 'reviewInstanceId', 'reviewInstanceStatus', 'reviewInstanceStartDateTime', 'reviewInstanceEndDateTime']) {
      expect(fields).not.toContain(gone);
    }
    expect(fields).toContain('certificationCampaignId');
  });
});

// ── validateRecords — unknown entity type ─────────────────────────────────────

describe('validateRecords — unknown entity type', () => {
  it('returns invalid for unknown entity type', () => {
    const result = validateRecords([{ displayName: 'x' }], 'widgets');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/Unknown entity type/);
  });
});

// ── validateRecords — error cap ───────────────────────────────────────────────

describe('validateRecords — error cap', () => {
  it('stops reporting after 10 errors', () => {
    // 20 records all missing required displayName
    const bad = new Array(20).fill({ principalType: 'User' });
    const result = validateRecords(bad, 'principals');
    expect(result.valid).toBe(false);
    // Should have exactly 11 messages: 10 real + 1 "and more errors" message
    expect(result.errors).toHaveLength(11);
    expect(result.errors[10]).toMatch(/stopped after/);
  });
});

// ── validateRecords — principal-activity ─────────────────────────────────────

describe('validateRecords — principal-activity', () => {
  const valid = {
    principalId:  '22222222-2222-2222-2222-222222222222',
    resourceId:   '00000000-0000-0000-0000-000000000000', // aggregate sentinel
    activityType: 'SignIn',
    lastSignInDateTime: '2026-04-18T12:34:56Z',
  };

  it('accepts an aggregate (resourceId = sentinel) SignIn record', () => {
    const result = validateRecords([valid], 'principal-activity');
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('accepts a per-(principal,app) SignInPerApp record', () => {
    const r = {
      principalId:  '22222222-2222-2222-2222-222222222222',
      resourceId:   '33333333-3333-3333-3333-333333333333',
      activityType: 'SignInPerApp',
      lastSignInDateTime: '2026-04-18T12:34:56Z',
      lastSuccessfulSignInDateTime: '2026-04-18T12:34:56Z',
      signInCount: 5,
    };
    expect(validateRecords([r], 'principal-activity').valid).toBe(true);
  });

  it('requires principalId', () => {
    const { principalId: _, ...noPid } = valid;
    const result = validateRecords([noPid], 'principal-activity');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /principalId/.test(e))).toBe(true);
  });

  it('requires activityType', () => {
    const { activityType: _, ...noType } = valid;
    const result = validateRecords([noType], 'principal-activity');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /activityType/.test(e))).toBe(true);
  });

  it('rejects a malformed UUID in principalId', () => {
    const result = validateRecords([{ ...valid, principalId: 'nope' }], 'principal-activity');
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /UUID/.test(e))).toBe(true);
  });

  it('rejects a malformed UUID in resourceId', () => {
    const result = validateRecords([{ ...valid, resourceId: 'nope' }], 'principal-activity');
    expect(result.valid).toBe(false);
  });

  it('exports AGG_RESOURCE_ID matching the migration DEFAULT', async () => {
    // The sentinel is cross-boundary: the migration DEFAULT, the ingest
    // validator, the crawler PS1 and the risk-engine all hardcode it. If
    // they ever diverge, aggregate rows won't match their own unique key
    // and silently duplicate. The migration value is authoritative.
    const { AGG_RESOURCE_ID } = await import('./validation.js');
    expect(AGG_RESOURCE_ID).toBe('00000000-0000-0000-0000-000000000000');
  });
});

// A schema field is a promise that the value is stored in a column. These were
// promises nothing kept: the per-entity contextId columns went in migration 018
// (membership is ContextMembers), and a context never had manager columns. The
// ontology check (npm run ontology:check) holds the general rule; these name
// the ones that were removed so they do not come back by copy-paste.
describe('SCHEMAS — fields that had no column', () => {
  it.each(['principals', 'resources', 'identities'])('%s no longer takes a contextId', async (entity) => {
    const { SCHEMAS } = await import('./validation.js');
    expect(Object.keys(SCHEMAS[entity].fields)).not.toContain('contextId');
  });

  it('a context no longer takes a manager', async () => {
    const { SCHEMAS } = await import('./validation.js');
    const fields = Object.keys(SCHEMAS.contexts.fields);
    expect(fields).not.toContain('managerExternalId');
    expect(fields).not.toContain('managerIdentityExternalId');
    // Its parent and its source id are still there.
    expect(fields).toEqual(expect.arrayContaining(['parentContextId', 'parentExternalId', 'externalId']));
  });

  it('a context membership still names its context', async () => {
    const { SCHEMAS } = await import('./validation.js');
    expect(SCHEMAS['context-members'].fields.contextId).toEqual({ type: 'uuid' });
  });

  it('an account and a person still take their manager by source id', async () => {
    const { SCHEMAS } = await import('./validation.js');
    expect(SCHEMAS.principals.fields.managerExternalId).toEqual({ type: 'string', maxLength: 500 });
    expect(SCHEMAS.identities.fields.managerIdentityExternalId).toEqual({ type: 'string', maxLength: 500 });
  });
});

// ResourceAssignments.policyId is a uuid column. Validated as free text, a
// policy id that is not one passed validation and failed the whole batch at
// insert, with a database error instead of a message naming the record.
describe('validateRecords — an assignment\'s policyId', () => {
  const POLICY = '11111111-2222-3333-4444-555555555555';
  const principalLevel = { resourceId: POLICY, principalId: POLICY, assignmentType: 'Direct' };
  const personLevel = { resourceId: POLICY, identityId: POLICY, assignmentType: 'Direct' };

  it.each([
    ['resource-assignments', principalLevel],
    ['resource-assignments-identity', personLevel],
  ])('%s takes a uuid and names the record that sends anything else', (entity, record) => {
    expect(validateRecords([{ ...record, policyId: POLICY }], entity)).toEqual({ valid: true, errors: [] });
    const r = validateRecords([{ ...record, policyId: POLICY }, { ...record, policyId: 'policy-7' }], entity);
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(["Record 1: 'policyId' must be a valid UUID"]);
  });

  it('stays optional', () => {
    expect(validateRecords([principalLevel], 'resource-assignments').valid).toBe(true);
    expect(validateRecords([{ ...principalLevel, policyId: null }], 'resource-assignments').valid).toBe(true);
  });
});

// IdentityMembers has no extendedAttributes column: the field was accepted and
// then silently dropped. It is no longer part of the identity-members schema,
// and the fields the table does have are all still there.
describe('the identity-members schema', () => {
  it('offers no extendedAttributes and keeps the link\'s own columns', async () => {
    const { SCHEMAS } = await import('./validation.js');
    const fields = Object.keys(SCHEMAS['identity-members'].fields);
    expect(fields).not.toContain('extendedAttributes');
    expect(fields).toEqual(expect.arrayContaining(['identityId', 'principalId', 'displayName', 'accountType', 'isPrimary', 'accountEnabled']));
  });
});

// ContextMembers.memberId is a uuid and Systems.id an integer, so a system can
// never be a member; migration 139 took 'System' out of the CHECKs as well.
describe('validateRecords — the kind of a context and its members', () => {
  const CTX = '11111111-2222-3333-4444-555555555555';
  const member = (memberType) => ({ contextId: CTX, memberId: CTX, memberType });
  const context = (targetType) => ({ displayName: 'Sales', variant: 'synced', targetType, contextType: 'Department' });

  it.each(['Identity', 'Resource', 'Principal'])('accepts a %s member and context', (kind) => {
    expect(validateRecords([member(kind)], 'context-members')).toEqual({ valid: true, errors: [] });
    expect(validateRecords([context(kind)], 'contexts')).toEqual({ valid: true, errors: [] });
  });

  it('refuses a System member and a System context, naming the record', () => {
    const m = validateRecords([member('Resource'), member('System')], 'context-members');
    expect(m.valid).toBe(false);
    expect(m.errors).toHaveLength(1);
    expect(m.errors[0]).toMatch(/^Record 1: 'memberType'/);
    const c = validateRecords([context('System')], 'contexts');
    expect(c.valid).toBe(false);
    expect(c.errors[0]).toMatch(/^Record 0: 'targetType'/);
  });
});

// ── access-review campaigns and reviewers (migration 134) ────────────────────

describe('validateRecords — certification campaigns', () => {
  const campaigns = (recs, idGen, mode) => validateRecords(recs, 'governance/certification-campaigns', idGen, mode);

  it('accepts a campaign keyed by the source id', () => {
    const r = campaigns([{ externalId: 'cg-1', displayName: 'Q4 manager review', campaignType: 'Manager',
      campaignStatus: 'Active', startDateTime: '2026-10-01T00:00:00Z', endDateTime: '2026-10-31T00:00:00Z',
      seriesId: 'def-9', seriesDisplayName: 'Quarterly manager review' }], 'deterministic');
    expect(r).toEqual({ valid: true, errors: [] });
  });

  it('needs a name on a full sync, but not on a delta that only moves the status', () => {
    expect(campaigns([{ externalId: 'cg-1', campaignStatus: 'Completed' }], 'deterministic').errors)
      .toEqual(["Record 0: missing required field 'displayName'"]);
    expect(campaigns([{ externalId: 'cg-1', campaignStatus: 'Completed' }], 'deterministic', 'delta').valid).toBe(true);
  });

  it('refuses an id that is not a UUID unless ids are derived', () => {
    expect(campaigns([{ id: 'cg-1', displayName: 'x' }], 'native').valid).toBe(false);
    expect(campaigns([{ id: '11111111-2222-3333-4444-555555555555', displayName: 'x' }], 'native').valid).toBe(true);
  });
});

describe('validateRecords — certification reviewers', () => {
  const reviewers = (recs) => validateRecords(recs, 'governance/certification-reviewers', 'deterministic');

  it('accepts a reviewer by source ids, with and without a redirect', () => {
    expect(reviewers([
      { certificationCampaignExternalId: 'cg-1', principalExternalId: 'alice' },
      { certificationCampaignExternalId: 'cg-1', principalExternalId: 'bob', actingPrincipalExternalId: 'carol', redirectReason: 'Forwarded' },
    ])).toEqual({ valid: true, errors: [] });
  });

  it('needs both the campaign and the person asked', () => {
    expect(reviewers([{ principalExternalId: 'alice' }]).errors)
      .toEqual(['Record 0: one of [certificationCampaignId, certificationCampaignExternalId] is required']);
    expect(reviewers([{ certificationCampaignExternalId: 'cg-1', actingPrincipalExternalId: 'carol' }]).errors)
      .toEqual(['Record 0: one of [principalId, principalExternalId] is required']);
  });

  it('accepts every redirect reason on the list and nothing else', async () => {
    const { CERTIFICATION_REDIRECT_REASONS } = await import('./validation.js');
    expect(CERTIFICATION_REDIRECT_REASONS).toEqual(['Delegated', 'Forwarded', 'Reassigned', 'Escalated']);
    for (const redirectReason of CERTIFICATION_REDIRECT_REASONS) {
      expect(reviewers([{ certificationCampaignExternalId: 'cg-1', principalExternalId: 'bob', redirectReason }]).valid).toBe(true);
    }
    expect(reviewers([{ certificationCampaignExternalId: 'cg-1', principalExternalId: 'bob', redirectReason: 'forwarded' }]).errors)
      .toEqual(["Record 0: 'redirectReason' must be one of: Delegated, Forwarded, Reassigned, Escalated"]);
  });
});

describe('certification entities — tables, keys and scopes', () => {
  it('writes campaigns and reviewers to their own tables, keyed like the migration', async () => {
    const { ENTITY_TABLE_MAP, ENTITY_KEY_MAP } = await import('./validation.js');
    expect(ENTITY_TABLE_MAP['governance/certification-campaigns']).toBe('CertificationCampaigns');
    expect(ENTITY_TABLE_MAP['governance/certification-reviewers']).toBe('CertificationReviewers');
    expect(ENTITY_KEY_MAP['governance/certification-campaigns']).toEqual(['id']);
    expect(ENTITY_KEY_MAP['governance/certification-reviewers']).toEqual(['certificationCampaignId', 'principalId']);
  });

  it('reconciles reviewers and decisions per campaign, and campaigns per system only', async () => {
    const { ENTITY_SCOPE_MAP } = await import('./validation.js');
    const { buildScope } = await import('../routes/ingest/helpers.js');
    expect(buildScope({ certificationCampaignId: 'c-1', principalId: 'p-1' }, ENTITY_SCOPE_MAP['governance/certification-reviewers']))
      .toEqual({ certificationCampaignId: 'c-1' });
    expect(buildScope({ certificationCampaignId: 'c-1', decision: 'Approve' }, ENTITY_SCOPE_MAP['governance/certifications']))
      .toEqual({ certificationCampaignId: 'c-1' });
    expect(ENTITY_SCOPE_MAP['governance/certification-campaigns']).toBeUndefined();
  });

  it('accepts a decision that names its campaign, the reviewed account and who decided by source id', () => {
    const r = validateRecords([{ externalId: 'item-1', resourceExternalId: 'ent-1', principalExternalId: 'alice',
      certificationCampaignExternalId: 'cg-1', reviewedByExternalId: 'boss', decision: 'Approve' }], 'governance/certifications', 'deterministic');
    expect(r).toEqual({ valid: true, errors: [] });
    expect(validateRecords([{ certificationCampaignId: 'cg-1' }], 'governance/certifications', 'native').errors)
      .toEqual(["Record 0: 'certificationCampaignId' must be a valid UUID"]);
  });

  it('accepts only the outcomes of the vocabulary as a decision, with the source\'s word beside it', async () => {
    const { CERTIFICATION_DECISION_OUTCOMES } = await import('./validation.js');
    expect(CERTIFICATION_DECISION_OUTCOMES).toEqual(['Approve', 'Deny', 'DontKnow', 'NotReviewed']);
    for (const decision of CERTIFICATION_DECISION_OUTCOMES) {
      expect(validateRecords([{ id: '11111111-2222-3333-4444-555555555555', decision, decisionDetail: 'accept' }], 'governance/certifications', 'native').valid).toBe(true);
    }
    // A source's own word is not a decision: the crawler translates it.
    for (const decision of ['Certify', 'Approved', 'approve', 'NotNotified']) {
      const r = validateRecords([{ id: '11111111-2222-3333-4444-555555555555', decision }], 'governance/certifications', 'native');
      expect(r.valid).toBe(false);
      expect(r.errors[0]).toContain("'decision'");
    }
    // No decision at all is allowed: the source may not say.
    expect(validateRecords([{ id: '11111111-2222-3333-4444-555555555555', decisionDetail: 'Remediated' }], 'governance/certifications', 'native').valid).toBe(true);
  });

  it('takes who decided under the column\'s name and under its old one, both as an id', () => {
    const id = '11111111-2222-3333-4444-555555555555';
    expect(validateRecords([{ id, reviewedByPrincipalId: id }, { id, reviewedBy: id }], 'governance/certifications', 'native').valid).toBe(true);
    expect(validateRecords([{ id, reviewedByPrincipalId: 'bob' }], 'governance/certifications', 'native').errors)
      .toEqual(["Record 0: 'reviewedByPrincipalId' must be a valid UUID"]);
    expect(validateRecords([{ id, reviewedBy: 'bob' }], 'governance/certifications', 'native').errors)
      .toEqual(["Record 0: 'reviewedBy' must be a valid UUID"]);
  });
});
