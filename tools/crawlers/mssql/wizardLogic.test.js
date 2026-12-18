/**
 * Unit tests for the SQL wizard's extracted pure logic — slot defaults, the
 * per-target slot fields, the Queries-step gate, and the saved-config builder.
 * These are the branches a render smoke test can't reach (no handlers fire) and
 * where a silent regression would let an unrunnable query set through to save
 * or drop a slot constant the crawler reconciles on. Runs under the UI's vitest.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import {
  TARGET_IDS, newQuerySlot, toSlotState, appendPresetSlots, slotFieldsFor, seedWizardState,
  validateQueries, canSubmitQueries, parsePort, isValidPort, buildQuerySlot, buildSqlConfigPayload,
  CONTRACT_COLUMNS, contractColumnsFor, contractColumnOptions, CONTEXT_TARGET_TYPES,
  newColumnMapRow, columnMapToRows, rowsToColumnMap, validateColumnMap,
} from './wizardLogic.js';
import { IDENTITYIQ_PRESET, IDENTITYIQ_ORG_PRESET, PRESETS, CATALOG_RECORD, APPLICATION_KEY } from './sqlPresets.js';

const slot = (over = {}) => ({ ...newQuerySlot(), name: 'Q', sql: 'SELECT 1', ...over });

describe('newQuerySlot', () => {
  it('defaults to an enabled identities slot with every slot constant bound', () => {
    expect(newQuerySlot()).toEqual({
      name: '', target: 'identities', sql: '', enabled: true, columnMap: [],
      resourceType: '', ownership: false, assignmentType: 'Direct', governed: false, relationshipType: 'Contains', principalType: 'User',
      systemType: '', contextType: '', targetType: 'Resource', memberType: 'Resource', rootDisplayName: '',
      watermarkColumn: '', sweep: false,
    });
  });

  it('takes the target it is given', () => {
    expect(newQuerySlot('assignments').target).toBe('assignments');
  });
});

describe('slotFieldsFor', () => {
  it('lists exactly the crawler.json slot constants each target uses', () => {
    expect(slotFieldsFor('systems')).toEqual(['systemType']);
    expect(slotFieldsFor('identities')).toEqual(['principalType', 'watermarkColumn']);
    expect(slotFieldsFor('principals')).toEqual(['principalType', 'watermarkColumn']);
    expect(slotFieldsFor('identity-members')).toEqual(['watermarkColumn']);
    expect(slotFieldsFor('resources')).toEqual(['resourceType', 'ownership', 'watermarkColumn']);
    expect(slotFieldsFor('assignments')).toEqual(['resourceType', 'assignmentType', 'governed', 'watermarkColumn', 'sweep']);
    expect(slotFieldsFor('relationships')).toEqual(['relationshipType', 'watermarkColumn']);
    expect(slotFieldsFor('contexts')).toEqual(['contextType', 'targetType', 'rootDisplayName']);
    expect(slotFieldsFor('context-members')).toEqual(['memberType']);
  });

  it('covers every target and returns nothing for an unknown one', () => {
    for (const t of TARGET_IDS) expect(Array.isArray(slotFieldsFor(t))).toBe(true);
    expect(slotFieldsFor('groups')).toEqual([]);
    expect(slotFieldsFor(undefined)).toEqual([]);
  });
});

describe('toSlotState', () => {
  it('fills the fields a stored slot does not carry with defaults', () => {
    const s = toSlotState({ name: 'Roles', target: 'resources', sql: 'SELECT 1', resourceType: 'BusinessRole' });
    expect(s).toMatchObject({ name: 'Roles', target: 'resources', resourceType: 'BusinessRole', enabled: true, assignmentType: 'Direct', governed: false, relationshipType: 'Contains', principalType: 'User' });
  });

  it('keeps a stored enabled=false and governed=true', () => {
    const s = toSlotState({ name: 'X', target: 'assignments', sql: 's', enabled: false, governed: true });
    expect(s.enabled).toBe(false);
    expect(s.governed).toBe(true);
  });

  it('drops keys the editor does not know and treats null as unset', () => {
    const s = toSlotState({ name: 'X', target: 'identities', sql: 's', foo: 1, principalType: null });
    expect(s).not.toHaveProperty('foo');
    expect(s.principalType).toBe('User');
  });

  it('survives a missing input', () => {
    expect(toSlotState(undefined)).toEqual(newQuerySlot());
  });
});

describe('appendPresetSlots', () => {
  it('loads the preset into an empty list', () => {
    const out = appendPresetSlots([], 'identityiq');
    expect(out).toHaveLength(IDENTITYIQ_PRESET.length);
    // The systems query comes first: everything after it routes to what it creates.
    expect(out[0]).toMatchObject({ name: 'Technical applications', target: 'systems', enabled: true });
    expect(out[1]).toMatchObject({ name: 'Identities', target: 'principals', enabled: true, resourceType: '' });
    expect(out[6]).toMatchObject({ name: 'Role assignments', target: 'assignments', resourceType: 'BusinessRole', governed: true });
  });

  it('appends after existing slots without touching them', () => {
    const existing = [slot({ name: 'Mine' })];
    const out = appendPresetSlots(existing, 'identityiq');
    expect(out).toHaveLength(1 + IDENTITYIQ_PRESET.length);
    expect(out[0]).toBe(existing[0]);
    expect(existing).toHaveLength(1);
  });

  it('adds nothing for an unknown preset', () => {
    expect(appendPresetSlots([slot()], 'nope')).toHaveLength(1);
    expect(appendPresetSlots(undefined, 'nope')).toEqual([]);
  });

  it('every preset slot passes validation as loaded', () => {
    for (const p of PRESETS) expect(validateQueries(appendPresetSlots([], p.id)), p.id).toEqual([]);
  });

  it('splits entitlement grants into Direct and Indirect by granted_by_role, in both presets', () => {
    for (const preset of [IDENTITYIQ_PRESET, IDENTITYIQ_ORG_PRESET]) {
      const grants = preset.filter(q => q.target === 'assignments' && q.resourceType === 'Entitlement');
      expect(grants.map(q => q.assignmentType)).toEqual(['Direct', 'Indirect']);
      expect(grants[0].sql).toContain('ie.granted_by_role = 0 OR ie.granted_by_role IS NULL');
      expect(grants[1].sql).toMatch(/AND ie\.granted_by_role = 1$/);
      for (const g of grants) expect(g.sql).toContain('AND ma.attribute   = ie.name');
    }
  });

  // A list position is renumbered whenever an earlier entry goes, so stored on
  // the assignment it reports a change nobody made.
  it('reads role assignments by their two keys only, without the list position', () => {
    for (const preset of [IDENTITYIQ_PRESET, IDENTITYIQ_ORG_PRESET]) {
      const roles = preset.filter(q => q.name === 'Role assignments');
      expect(roles).toHaveLength(1);
      expect(roles[0].sql).toContain('bundle      AS resourceId\nFROM spt_identity_assigned_roles');
      expect(roles[0].sql).not.toMatch(/\bidx\b/);
    }
  });

  it('loads identities as principals, never through the identities target', () => {
    for (const p of PRESETS) expect(p.queries.map(q => q.target)).not.toContain('identities');
  });

  it('the organisation preset reads logical applications from the catalogue record and the entitlement XML', () => {
    const byTarget = t => IDENTITYIQ_ORG_PRESET.find(q => q.target === t);
    expect(byTarget('contexts').sql).toContain(`FROM (SELECT TOP 1 attributes FROM spt_custom WHERE name = '${CATALOG_RECORD}') c`);
    expect(byTarget('contexts')).toMatchObject({ contextType: 'LogicalApplication', targetType: 'Resource' });
    expect(byTarget('context-members').sql).toContain(`@key="${APPLICATION_KEY}"`);
    expect(byTarget('context-members').sql).toMatch(/AS memberId[\s\S]*AS contextName/);
    for (const q of IDENTITYIQ_ORG_PRESET) expect(q.sql).not.toContain('${');
  });
});

describe('seedWizardState', () => {
  it('add mode starts from the crawler.json defaults with no queries or schedules', () => {
    expect(seedWizardState(null)).toEqual({
      displayName: 'SQL Database', server: '', port: '', database: '', systemName: '',
      connection: { encrypt: true, trustServerCertificate: false },
      advanced: { connectTimeoutSeconds: 30, commandTimeoutSeconds: 600, batchSize: 5000, pageSize: 10000 },
      queries: [], schedules: [],
    });
    expect(seedWizardState(undefined)).toEqual(seedWizardState({}));
  });

  it('edit mode seeds every non-secret field from the stored config', () => {
    const schedules = [{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0 }];
    const seed = seedWizardState({
      id: 7, displayName: 'IIQ prod', server: 'sql01', port: 1533, database: 'iiq', systemName: 'IdentityIQ',
      encrypt: false, trustServerCertificate: true,
      connectTimeoutSeconds: 45, commandTimeoutSeconds: 0, batchSize: 250, pageSize: 500,
      username: 'ia_reader', password: 'never-here',
      queries: [{ name: 'R', target: 'resources', sql: 's', resourceType: 'Entitlement' }],
      schedules,
    });
    expect(seed).toEqual({
      displayName: 'IIQ prod', server: 'sql01', port: '1533', database: 'iiq', systemName: 'IdentityIQ',
      connection: { encrypt: false, trustServerCertificate: true },
      advanced: { connectTimeoutSeconds: 45, commandTimeoutSeconds: 0, batchSize: 250, pageSize: 500 },
      queries: [{ ...newQuerySlot('resources'), name: 'R', sql: 's', resourceType: 'Entitlement' }],
      schedules,
    });
    expect(seed).not.toHaveProperty('password');
    expect(seed).not.toHaveProperty('username');
  });

  it('keeps a stored 0 command timeout rather than replacing it with the default', () => {
    expect(seedWizardState({ commandTimeoutSeconds: 0 }).advanced.commandTimeoutSeconds).toBe(0);
  });

  it('treats a missing encrypt as on and a missing trustServerCertificate as off', () => {
    expect(seedWizardState({ server: 'h' }).connection).toEqual({ encrypt: true, trustServerCertificate: false });
  });
});

describe('validateQueries / canSubmitQueries', () => {
  it('accepts one enabled slot with name, target and SQL', () => {
    expect(validateQueries([slot()])).toEqual([]);
    expect(canSubmitQueries([slot()])).toBe(true);
  });

  it('rejects an empty or missing list', () => {
    expect(validateQueries([])).toEqual(['At least one enabled query is required']);
    expect(canSubmitQueries(undefined)).toBe(false);
  });

  it('rejects a list whose only slots are disabled', () => {
    expect(canSubmitQueries([slot({ enabled: false }), slot({ enabled: false })])).toBe(false);
    expect(canSubmitQueries([slot({ enabled: false }), slot()])).toBe(true);
  });

  it('names the slot that is missing a name, SQL or target', () => {
    expect(validateQueries([slot({ name: '  ' })])).toEqual(['Query 1: name is required']);
    expect(validateQueries([slot({ name: 'Users', sql: ' ' })])).toEqual(['Users: SQL is required']);
    expect(validateQueries([slot({ name: 'Users', target: 'groups' })])).toEqual(['Users: unknown target "groups"']);
    expect(validateQueries([slot({ name: 'Users', target: undefined })])).toEqual(['Users: unknown target ""']);
  });

  it('requires a resource type on resources and assignments slots only', () => {
    expect(validateQueries([slot({ name: 'R', target: 'resources' })])).toEqual(['R: resource type is required for resources']);
    expect(validateQueries([slot({ name: 'A', target: 'assignments', resourceType: '  ' })])).toEqual(['A: resource type is required for assignments']);
    expect(validateQueries([slot({ target: 'resources', resourceType: 'Entitlement' })])).toEqual([]);
    expect(validateQueries([slot({ target: 'relationships' })])).toEqual([]);
    expect(validateQueries([slot({ target: 'identity-members' })])).toEqual([]);
  });

  it('accepts a systems slot, which needs nothing but a name and a statement', () => {
    expect(TARGET_IDS).toContain('systems');
    expect(validateQueries([slot({ target: 'systems' })])).toEqual([]);
    // Several are fine: they merge into one catalogue, unlike contexts, whose
    // full sync means a second query would delete the first one's rows.
    expect(validateQueries([slot({ name: 'A', target: 'systems' }), slot({ name: 'B', target: 'systems' })])).toEqual([]);
  });

  it('still validates a disabled slot, because it is saved and the schema requires its fields', () => {
    expect(validateQueries([slot(), slot({ name: '', enabled: false })])).toEqual(['Query 2: name is required']);
  });

  it('collects every error across slots, in slot order', () => {
    const errors = validateQueries([slot({ name: '', sql: '' }), slot({ name: 'B', target: 'resources' })]);
    expect(errors).toEqual(['Query 1: name is required', 'Query 1: SQL is required', 'B: resource type is required for resources']);
  });
});

describe('parsePort / isValidPort', () => {
  it('parses a numeric string and a number', () => {
    expect(parsePort('1433')).toBe(1433);
    expect(parsePort(1533)).toBe(1533);
  });

  it('rejects out-of-range, non-numeric and blank values', () => {
    expect(parsePort('0')).toBeNull();
    expect(parsePort('65536')).toBeNull();
    expect(parsePort('70000')).toBeNull();
    expect(parsePort('abc')).toBeNull();
    expect(parsePort('')).toBeNull();
    expect(parsePort(undefined)).toBeNull();
  });

  it('treats blank as valid (default port) but a bad value as invalid', () => {
    expect(isValidPort('')).toBe(true);
    expect(isValidPort('  ')).toBe(true);
    expect(isValidPort(undefined)).toBe(true);
    expect(isValidPort('1433')).toBe(true);
    expect(isValidPort('70000')).toBe(false);
    expect(isValidPort('x')).toBe(false);
  });
});

describe('buildQuerySlot', () => {
  it('trims name and SQL and keeps enabled as a boolean', () => {
    expect(buildQuerySlot(slot({ name: ' Users ', sql: '\nSELECT 1\n' }))).toMatchObject({ name: 'Users', sql: 'SELECT 1', enabled: true });
    expect(buildQuerySlot(slot({ enabled: false })).enabled).toBe(false);
    expect(buildQuerySlot({ name: 'x', target: 'identities', sql: 's' }).enabled).toBe(true);
  });

  it('an assignments slot carries resourceType, assignmentType and governed — and no relationshipType or principalType', () => {
    const out = buildQuerySlot(slot({ target: 'assignments', resourceType: ' BusinessRole ', assignmentType: 'Indirect', governed: true }));
    expect(out).toEqual({ name: 'Q', target: 'assignments', sql: 'SELECT 1', enabled: true, resourceType: 'BusinessRole', assignmentType: 'Indirect', governed: true, watermarkColumn: '', sweep: false });
  });

  it('a relationships slot carries only relationshipType', () => {
    const out = buildQuerySlot(slot({ target: 'relationships', relationshipType: 'GrantsAccessTo', resourceType: 'X', governed: true }));
    expect(out).toEqual({ name: 'Q', target: 'relationships', sql: 'SELECT 1', enabled: true, relationshipType: 'GrantsAccessTo', watermarkColumn: '' });
  });

  it('an identities / principals slot carries only principalType; identity-members carries nothing extra', () => {
    expect(buildQuerySlot(slot({ principalType: 'ServicePrincipal' }))).toEqual({ name: 'Q', target: 'identities', sql: 'SELECT 1', enabled: true, principalType: 'ServicePrincipal', watermarkColumn: '' });
    expect(buildQuerySlot(slot({ target: 'principals' })).principalType).toBe('User');
    expect(buildQuerySlot(slot({ target: 'identity-members' }))).toEqual({ name: 'Q', target: 'identity-members', sql: 'SELECT 1', enabled: true, watermarkColumn: '' });
  });

  it('a resources slot carries resourceType and the ownership flag, which defaults to off', () => {
    expect(buildQuerySlot(slot({ target: 'resources', resourceType: 'Entitlement' }))).toEqual({ name: 'Q', target: 'resources', sql: 'SELECT 1', enabled: true, resourceType: 'Entitlement', ownership: false, watermarkColumn: '' });
    expect(buildQuerySlot(slot({ target: 'resources', resourceType: 'Entitlement', ownership: true })).ownership).toBe(true);
    // Anything other than a real true is off: owner links cost three rows per
    // owned resource, so a stray truthy value must not turn them on.
    expect(buildQuerySlot(slot({ target: 'resources', resourceType: 'Entitlement', ownership: 'yes' })).ownership).toBe(false);
    // …and it is a resources-slot field only.
    expect(buildQuerySlot(slot({ target: 'assignments', resourceType: 'X', ownership: true })).ownership).toBeUndefined();
  });

  it('a systems slot carries only systemType, trimmed, and blank means the crawler own type', () => {
    expect(buildQuerySlot(slot({ target: 'systems', systemType: ' IdentityIQ ', resourceType: 'X', governed: true })))
      .toEqual({ name: 'Q', target: 'systems', sql: 'SELECT 1', enabled: true, systemType: 'IdentityIQ' });
    expect(buildQuerySlot(slot({ target: 'systems' })).systemType).toBe('');
  });

  it('falls back to the crawler.json defaults for a blank enum and writes governed as a strict boolean', () => {
    const out = buildQuerySlot({ name: 'A', target: 'assignments', sql: 's', resourceType: 'E', assignmentType: '', governed: 'yes' });
    expect(out.assignmentType).toBe('Direct');
    expect(out.governed).toBe(false);
    expect(buildQuerySlot({ name: 'R', target: 'relationships', sql: 's' }).relationshipType).toBe('Contains');
  });
});

describe('buildSqlConfigPayload', () => {
  const base = {
    server: ' sql01.corp.local ', port: '', database: ' identityiq ',
    encrypt: true, trustServerCertificate: false,
    connectTimeoutSeconds: '30', commandTimeoutSeconds: '600', batchSize: '5000', pageSize: '10000',
    systemName: '', queries: [slot({ name: 'Users' })], schedules: [],
  };

  it('produces the crawler.json shape with trimmed strings and typed numbers', () => {
    expect(buildSqlConfigPayload(base)).toEqual({
      server: 'sql01.corp.local', database: 'identityiq', encrypt: true, trustServerCertificate: false,
      connectTimeoutSeconds: 30, commandTimeoutSeconds: 600, batchSize: 5000, pageSize: 10000,
      queries: [{ name: 'Users', target: 'identities', sql: 'SELECT 1', enabled: true, principalType: 'User', watermarkColumn: '' }],
    });
  });

  it("omits port when blank and writes '1433' as the integer 1433", () => {
    expect(buildSqlConfigPayload(base)).not.toHaveProperty('port');
    expect(buildSqlConfigPayload({ ...base, port: '1433' }).port).toBe(1433);
    expect(buildSqlConfigPayload({ ...base, port: 1533 }).port).toBe(1533);
  });

  it('writes both connection flags as strict booleans (an unset encrypt means on)', () => {
    const on = buildSqlConfigPayload({ ...base, encrypt: undefined, trustServerCertificate: 'yes' });
    expect(on.encrypt).toBe(true);
    expect(on.trustServerCertificate).toBe(false);
    const off = buildSqlConfigPayload({ ...base, encrypt: false, trustServerCertificate: true });
    expect(off.encrypt).toBe(false);
    expect(off.trustServerCertificate).toBe(true);
  });

  it('falls back to the schema defaults for a blank or non-numeric number, but keeps an explicit 0 command timeout', () => {
    const out = buildSqlConfigPayload({ ...base, connectTimeoutSeconds: '', commandTimeoutSeconds: '0', batchSize: 'abc', pageSize: undefined });
    expect(out).toMatchObject({ connectTimeoutSeconds: 30, commandTimeoutSeconds: 0, batchSize: 5000, pageSize: 10000 });
    expect(buildSqlConfigPayload({ ...base, connectTimeoutSeconds: '45', batchSize: 250 })).toMatchObject({ connectTimeoutSeconds: 45, batchSize: 250 });
  });

  // System name is an optional override. Baking a default in would be
  // indistinguishable from a deliberate choice, so a blank field omits the key.
  it('keeps an explicit system name, trimmed, and omits a blank one', () => {
    expect(buildSqlConfigPayload({ ...base, systemName: ' IdentityIQ ' }).systemName).toBe('IdentityIQ');
    expect(buildSqlConfigPayload({ ...base, systemName: '   ' })).not.toHaveProperty('systemName');
    expect(buildSqlConfigPayload({ ...base, systemName: undefined })).not.toHaveProperty('systemName');
  });

  it('omits schedules when empty and includes them when set', () => {
    expect(buildSqlConfigPayload(base)).not.toHaveProperty('schedules');
    const schedules = [{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0 }];
    expect(buildSqlConfigPayload({ ...base, schedules }).schedules).toEqual(schedules);
  });

  it('maps every slot through buildQuerySlot, so an assignments slot has no relationshipType', () => {
    const out = buildSqlConfigPayload({ ...base, queries: [slot({ name: 'A', target: 'assignments', resourceType: 'Entitlement' }), slot({ name: 'R', target: 'relationships' })] });
    expect(out.queries[0]).toEqual({ name: 'A', target: 'assignments', sql: 'SELECT 1', enabled: true, resourceType: 'Entitlement', assignmentType: 'Direct', governed: false, watermarkColumn: '', sweep: false });
    expect(out.queries[0]).not.toHaveProperty('relationshipType');
    expect(out.queries[1]).toEqual({ name: 'R', target: 'relationships', sql: 'SELECT 1', enabled: true, relationshipType: 'Contains', watermarkColumn: '' });
  });

  it('never emits a credential field — those come from buildCredentialFields', () => {
    const out = buildSqlConfigPayload({ ...base, username: 'u', password: 'p' });
    expect(out).not.toHaveProperty('username');
    expect(out).not.toHaveProperty('password');
  });

  it('tolerates a missing queries list', () => {
    expect(buildSqlConfigPayload({ ...base, queries: undefined }).queries).toEqual([]);
  });
});

// ─── Column mapping ──────────────────────────────────────────────────────────
//
// A slot may rename the columns its SELECT returns onto the column contract
// (CLAUDE.md → "Column contract"). The editor holds the mapping as ordered
// rows; crawler.json stores it as an object, so the conversion either way and
// the per-target contract are what these cover.

describe('CONTRACT_COLUMNS / contractColumnsFor / contractColumnOptions', () => {
  it('mirrors the column-contract table per target, required columns first', () => {
    expect(CONTRACT_COLUMNS.identities.required).toEqual(['id', 'displayName']);
    expect(CONTRACT_COLUMNS.resources.required).toEqual(['id', 'displayName']);
    expect(contractColumnOptions('resources')).toEqual(['id', 'displayName', 'name', 'description', 'enabled', 'ownerId', 'systemId', 'systemName']);
    expect(contractColumnOptions('identity-members')).toEqual(['identityId', 'principalId', 'isPrimary', 'accountType']);
    expect(contractColumnOptions('assignments')).toEqual(['resourceId', 'principalId', 'identityId', 'systemId', 'systemName']);
    expect(contractColumnsFor('relationships')).toEqual({ required: ['parentId', 'childId'], optional: ['systemId', 'systemName'] });
    expect(contractColumnsFor('systems').required).toEqual(['displayName']);
  });

  it('offers the routing columns only where a row can carry a system of its own', () => {
    // Identities and identity members are cross-system tables with no systemId
    // column at all, so offering one would promise something the model cannot keep.
    for (const target of ['principals', 'resources', 'assignments', 'relationships']) {
      expect(contractColumnOptions(target)).toContain('systemId');
      expect(contractColumnOptions(target)).toContain('systemName');
    }
    for (const target of ['identities', 'identity-members', 'contexts', 'context-members']) {
      expect(contractColumnOptions(target)).not.toContain('systemId');
      expect(contractColumnOptions(target)).not.toContain('systemName');
    }
  });

  it('offers the person attributes on identities and principals, with identityId only on principals', () => {
    for (const column of ['name', 'userId', 'email', 'givenName', 'surname', 'department', 'jobTitle', 'companyName', 'employeeId', 'principalType', 'enabled', 'active', 'inactive', 'disabled']) {
      expect(contractColumnOptions('identities')).toContain(column);
      expect(contractColumnOptions('principals')).toContain(column);
    }
    // An identities row IS the identity, so there is nothing to point identityId at.
    expect(contractColumnOptions('identities')).not.toContain('identityId');
    expect(contractColumnOptions('principals')).toContain('identityId');
  });

  it('does not offer a resource or relationship column on a person target, or the other way round', () => {
    expect(contractColumnOptions('identities')).not.toContain('parentId');
    expect(contractColumnOptions('identities')).not.toContain('resourceId');
    expect(contractColumnOptions('relationships')).not.toContain('displayName');
    expect(contractColumnOptions('resources')).not.toContain('department');
  });

  it('lists every column once, and nothing at all for an unknown target', () => {
    for (const target of TARGET_IDS) {
      const columns = contractColumnOptions(target);
      expect(columns.length).toBeGreaterThan(1);
      expect(new Set(columns).size).toBe(columns.length);
    }
    expect(contractColumnOptions('groups')).toEqual([]);
    expect(contractColumnsFor(undefined)).toEqual({ required: [], optional: [] });
    // An inherited property name is not a target, so it maps to nothing either.
    expect(contractColumnsFor('constructor')).toEqual({ required: [], optional: [] });
    expect(contractColumnOptions('toString')).toEqual([]);
    expect(validateColumnMap([{ from: 'X', to: 'id' }], 'constructor')).toEqual(['"id" is not a constructor column']);
  });
});

describe('newColumnMapRow', () => {
  it('is a blank row, and a fresh one each time', () => {
    expect(newColumnMapRow()).toEqual({ from: '', to: '' });
    expect(newColumnMapRow()).not.toBe(newColumnMapRow());
  });
});

describe('columnMapToRows / rowsToColumnMap', () => {
  const stored = { EntitlementID: 'id', TechnicalApplication: 'displayName' };

  it('round-trips a stored mapping, keeping its order', () => {
    const rows = columnMapToRows(stored);
    expect(rows).toEqual([{ from: 'EntitlementID', to: 'id' }, { from: 'TechnicalApplication', to: 'displayName' }]);
    expect(rowsToColumnMap(rows)).toEqual(stored);
  });

  it('reads no rows from a missing, empty or non-object mapping', () => {
    expect(columnMapToRows(undefined)).toEqual([]);
    expect(columnMapToRows(null)).toEqual([]);
    expect(columnMapToRows({})).toEqual([]);
    expect(columnMapToRows('id')).toEqual([]);
    expect(columnMapToRows([{ from: 'EntitlementID', to: 'id' }])).toEqual([]);
  });

  it('shows a non-string stored value as text instead of dropping the row', () => {
    expect(columnMapToRows({ Flag: 1 })).toEqual([{ from: 'Flag', to: '1' }]);
    expect(columnMapToRows({ Flag: null })).toEqual([{ from: 'Flag', to: '' }]);
  });

  it('trims both sides and drops blank and half-filled rows', () => {
    expect(rowsToColumnMap([
      { from: '  EntitlementID  ', to: '  id  ' },
      { from: '', to: '' },
      { from: '   ', to: '   ' },
      { from: 'Orphan', to: '' },
      { from: '', to: 'displayName' },
    ])).toEqual({ EntitlementID: 'id' });
  });

  it('keeps the last row when one source column is mapped twice', () => {
    expect(rowsToColumnMap([{ from: 'EntitlementID', to: 'id' }, { from: 'EntitlementID', to: 'displayName' }]))
      .toEqual({ EntitlementID: 'displayName' });
    // Different casings are different object keys, so both survive the conversion.
    expect(rowsToColumnMap([{ from: 'ID', to: 'id' }, { from: 'id', to: 'displayName' }]))
      .toEqual({ ID: 'id', id: 'displayName' });
  });

  it('survives a missing or malformed row list', () => {
    expect(rowsToColumnMap(undefined)).toEqual({});
    expect(rowsToColumnMap('x')).toEqual({});
    expect(rowsToColumnMap([undefined, null, {}])).toEqual({});
  });
});

describe('validateColumnMap', () => {
  it('accepts rows that point at a contract column of their own target', () => {
    expect(validateColumnMap([{ from: 'EntitlementID', to: 'id' }, { from: 'TechnicalApplication', to: 'displayName' }], 'resources')).toEqual([]);
    expect(validateColumnMap([{ from: 'RoleID', to: 'resourceId' }, { from: 'IdentityID', to: 'principalId' }], 'assignments')).toEqual([]);
    expect(validateColumnMap([{ from: 'SupRole', to: 'parentId' }, { from: 'SubRole', to: 'childId' }], 'relationships')).toEqual([]);
    expect(validateColumnMap([{ from: 'EMP_NR', to: 'employeeId' }], 'identities')).toEqual([]);
  });

  it('rejects a contract column that belongs to a different target', () => {
    expect(validateColumnMap([{ from: 'SupRole', to: 'parentId' }], 'identities')).toEqual(['"parentId" is not a identities column']);
    expect(validateColumnMap([{ from: 'Dept', to: 'department' }], 'relationships')).toEqual(['"department" is not a relationships column']);
    // identityId is an accepted alias on an assignments row, but not a column of an identities row.
    expect(validateColumnMap([{ from: 'IdentityID', to: 'identityId' }], 'assignments')).toEqual([]);
    expect(validateColumnMap([{ from: 'IdentityID', to: 'identityId' }], 'identities')).toEqual(['"identityId" is not a identities column']);
  });

  it('rejects a target column that is not a contract column at all', () => {
    expect(validateColumnMap([{ from: 'X', to: 'ID' }], 'identities')).toEqual(['"ID" is not a identities column']);
    expect(validateColumnMap([{ from: 'X', to: 'id' }], 'groups')).toEqual(['"id" is not a groups column']);
  });

  it('rejects a half-filled row and ignores a wholly blank one', () => {
    expect(validateColumnMap([{ from: 'EntitlementID', to: '  ' }], 'resources')).toEqual(['source column "EntitlementID" is not mapped to anything']);
    expect(validateColumnMap([{ from: '  ', to: 'id' }], 'resources')).toEqual(['map to "id" is missing the source column name']);
    expect(validateColumnMap([newColumnMapRow(), { from: '', to: '' }], 'resources')).toEqual([]);
  });

  it('reports a repeated source column once, case-insensitively', () => {
    expect(validateColumnMap([{ from: 'ID', to: 'id' }, { from: 'id', to: 'displayName' }], 'resources')).toEqual(['source column "id" is mapped twice']);
    expect(validateColumnMap([{ from: 'A', to: 'id' }, { from: 'B', to: 'displayName' }], 'resources')).toEqual([]);
  });

  it('reports every bad row, in row order', () => {
    expect(validateColumnMap([
      { from: 'SupRole', to: 'parentId' },
      { from: 'EMP', to: 'employeeId' },
      { from: 'emp', to: 'department' },
    ], 'identities')).toEqual(['"parentId" is not a identities column', 'source column "emp" is mapped twice']);
  });

  it('has nothing to report without rows', () => {
    expect(validateColumnMap(undefined, 'identities')).toEqual([]);
    expect(validateColumnMap([], 'identities')).toEqual([]);
  });
});

describe('validateQueries — column mapping', () => {
  it('reports a column-map error under the slot name, alongside the slot other errors', () => {
    expect(validateQueries([slot({ name: 'Users', columnMap: [{ from: 'SupRole', to: 'parentId' }] })]))
      .toEqual(['Users: "parentId" is not a identities column']);
    expect(validateQueries([slot({ name: '', sql: '', columnMap: [{ from: '', to: 'id' }] })]))
      .toEqual(['Query 1: name is required', 'Query 1: SQL is required', 'Query 1: map to "id" is missing the source column name']);
  });

  it('passes a slot whose mapping is valid and blocks the step on one that is not', () => {
    expect(validateQueries([slot({ columnMap: [{ from: 'EMP_NR', to: 'employeeId' }] })])).toEqual([]);
    expect(canSubmitQueries([slot({ columnMap: [{ from: 'EMP_NR', to: 'employeeId' }] })])).toBe(true);
    expect(canSubmitQueries([slot({ columnMap: [{ from: 'EMP_NR', to: 'parentId' }] })])).toBe(false);
  });
});

// Mirrors Get-SqlWatermarkColumn in SqlCrawler.Functions.ps1. Both halves are
// needed or the delta is a lie in one direction or the other, and the wizard is
// where an operator finds that out rather than in a job log.
describe('validateQueries — watermarks and the key sweep', () => {
  const windowed = 'SELECT id, modified FROM t WHERE modified >= @Since';

  it('accepts a statement that binds @Since and names the column it advances on', () => {
    expect(validateQueries([slot({ sql: windowed, watermarkColumn: 'modified' })])).toEqual([]);
  });

  it('refuses a watermark column with no @Since — it would promise a delta the run never does', () => {
    expect(validateQueries([slot({ name: 'Users', sql: 'SELECT id FROM t', watermarkColumn: 'modified' })]))
      .toEqual(['Users: watermark column needs the SQL to bind @Since (e.g. AND modified >= @Since)']);
  });

  it('refuses @Since with no watermark column — it would read the same window for ever', () => {
    expect(validateQueries([slot({ name: 'Users', sql: windowed })]))
      .toEqual(['Users: the SQL binds @Since but names no watermark column, so its watermark could never move']);
  });

  it('refuses a sweep on a statement read in full: the reconcile already removes what is gone', () => {
    expect(validateQueries([slot({ name: 'Grants', target: 'assignments', resourceType: 'Entitlement', sql: 'SELECT 1', sweep: true })]))
      .toEqual(['Grants: a key sweep only makes sense for a query that reads a window — bind @Since, or turn the sweep off']);
  });

  it('accepts a windowed assignments statement with the sweep on — the shape the preset ships', () => {
    expect(validateQueries([slot({ target: 'assignments', resourceType: 'Entitlement', sql: windowed, watermarkColumn: 'modified', sweep: true })])).toEqual([]);
  });
});

describe('toSlotState / seedWizardState — column mapping', () => {
  const storedSlot = {
    name: 'Entitlements', target: 'resources', sql: 'SELECT 1', resourceType: 'Entitlement',
    columnMap: { EntitlementID: 'id', TechnicalApplication: 'displayName' },
  };

  it('seeds a stored mapping object as editable rows', () => {
    const rows = seedWizardState({ server: 'h', queries: [storedSlot] }).queries[0].columnMap;
    expect(rows).toEqual([{ from: 'EntitlementID', to: 'id' }, { from: 'TechnicalApplication', to: 'displayName' }]);
  });

  it('seeds no rows for a slot without a mapping', () => {
    expect(toSlotState({ name: 'X', target: 'identities', sql: 's' }).columnMap).toEqual([]);
    expect(seedWizardState({ queries: [{ name: 'X', target: 'identities', sql: 's' }] }).queries[0].columnMap).toEqual([]);
  });

  it('re-seeding an editor slot keeps its rows, trimmed, rather than emptying them', () => {
    expect(toSlotState({ name: 'X', target: 'identities', sql: 's', columnMap: [{ from: ' EMP_NR ', to: ' employeeId ' }] }).columnMap)
      .toEqual([{ from: 'EMP_NR', to: 'employeeId' }]);
  });

  it('a seeded slot saves back to the stored shape unchanged', () => {
    const seeded = seedWizardState({ server: 'h', queries: [storedSlot] }).queries[0];
    expect(buildQuerySlot(seeded).columnMap).toEqual(storedSlot.columnMap);
  });
});

describe('buildQuerySlot / buildSqlConfigPayload — column mapping', () => {
  const base = {
    server: 'sql01', port: '', database: 'iiq', encrypt: true, trustServerCertificate: false,
    connectTimeoutSeconds: 30, commandTimeoutSeconds: 600, batchSize: 5000, pageSize: 10000,
    systemName: '', schedules: [],
  };

  it('omits columnMap entirely when no row is usable', () => {
    expect(buildQuerySlot(slot())).not.toHaveProperty('columnMap');
    expect(buildQuerySlot(slot({ columnMap: [] }))).not.toHaveProperty('columnMap');
    expect(buildQuerySlot(slot({ columnMap: [newColumnMapRow(), { from: 'Orphan', to: '' }] }))).not.toHaveProperty('columnMap');
    expect(buildSqlConfigPayload({ ...base, queries: [slot()] }).queries[0]).not.toHaveProperty('columnMap');
  });

  it('saves the filled rows as the object crawler.json takes, trimmed', () => {
    const out = buildQuerySlot(slot({
      target: 'resources', resourceType: 'Entitlement',
      columnMap: [{ from: ' EntitlementID ', to: 'id' }, { from: 'TechnicalApplication', to: 'displayName' }, newColumnMapRow()],
    }));
    expect(out.columnMap).toEqual({ EntitlementID: 'id', TechnicalApplication: 'displayName' });
    expect(out).toMatchObject({ name: 'Q', target: 'resources', sql: 'SELECT 1', enabled: true, resourceType: 'Entitlement' });
  });

  it('carries each slot mapping through the saved payload', () => {
    const out = buildSqlConfigPayload({
      ...base,
      queries: [
        slot({ name: 'Users', columnMap: [{ from: 'IdentityID', to: 'id' }] }),
        slot({ name: 'Links', target: 'identity-members' }),
      ],
    });
    expect(out.queries[0].columnMap).toEqual({ IdentityID: 'id' });
    expect(out.queries[1]).not.toHaveProperty('columnMap');
  });
});

describe('contexts and context-members slots', () => {
  const catalogue = (over = {}) => slot({ name: 'Apps', target: 'contexts', contextType: 'Application', ...over });
  const members = (over = {}) => slot({ name: 'Members', target: 'context-members', ...over });

  it('requires a context type on a contexts slot, and only there', () => {
    expect(validateQueries([catalogue({ contextType: '  ' })])).toEqual(['Apps: context type is required for contexts']);
    expect(validateQueries([catalogue()])).toEqual([]);
    expect(validateQueries([slot({ target: 'identities', contextType: '' })])).toEqual([]);
  });

  it('allows one enabled catalogue and one enabled membership query, and memberships only with a catalogue', () => {
    expect(validateQueries([catalogue(), members()])).toEqual([]);
    expect(validateQueries([catalogue(), catalogue({ name: 'Apps 2' })])).toEqual(['Only one enabled contexts query is supported']);
    expect(validateQueries([catalogue(), members(), members({ name: 'M2' })])).toEqual(['Only one enabled context-members query is supported']);
    expect(validateQueries([members()])).toEqual(['A context-members query needs an enabled contexts query']);
    // A disabled duplicate is saved but never runs, so it is no conflict.
    expect(validateQueries([catalogue(), catalogue({ name: 'Old', enabled: false }), members()])).toEqual([]);
    expect(validateQueries([catalogue({ enabled: false }), members()])).toEqual(['A context-members query needs an enabled contexts query']);
  });

  it('saves only the slot constants each target uses, trimmed and defaulted', () => {
    expect(buildQuerySlot(catalogue({ contextType: ' Application ', targetType: '', memberType: 'Identity' })))
      .toEqual({ name: 'Apps', target: 'contexts', sql: 'SELECT 1', enabled: true, contextType: 'Application', targetType: 'Resource', rootDisplayName: '' });
    // A root name survives the round-trip, trimmed: without it the preset's
    // "Logical Applications" would be silently dropped the first time anybody
    // opened the wizard and saved.
    expect(buildQuerySlot(catalogue({ contextType: 'Application', rootDisplayName: '  Logical Applications ' })).rootDisplayName)
      .toBe('Logical Applications');
    expect(buildQuerySlot(members({ memberType: '', contextType: 'X' })))
      .toEqual({ name: 'Members', target: 'context-members', sql: 'SELECT 1', enabled: true, memberType: 'Resource' });
  });

  it('offers the contract columns as mapping targets, and rejects a column from another target', () => {
    expect(contractColumnOptions('contexts')).toEqual(['displayName', 'id', 'name', 'description', 'ownerUserId']);
    expect(contractColumnOptions('context-members')).toEqual(['memberId', 'contextId', 'contextName']);
    expect(validateColumnMap([{ from: 'LogicalApplication', to: 'contextName' }], 'context-members')).toEqual([]);
    expect(validateColumnMap([{ from: 'X', to: 'resourceId' }], 'context-members')).toHaveLength(1);
  });
});

// The IdentityIQ presets, checked against what a production discovery showed.
describe('IdentityIQ presets match the real schema', () => {
  const statements = PRESETS.flatMap(p => p.queries.map(q => ({ preset: p.id, ...q })));

  it('never filters managed attributes on type: most entitlements are type group, not Entitlement', () => {
    // WHERE ma.type = 'Entitlement' loaded 454 of 805,497 entitlements in production.
    for (const q of statements) expect(q.sql, `${q.preset} / ${q.name}`).not.toMatch(/\bma\.type\s*=/i);
  });

  it('still reports the managed-attribute type as a column', () => {
    for (const q of statements.filter(s => s.name === 'Entitlements')) expect(q.sql).toMatch(/ma\.type\s+AS entitlementType/);
  });

  it('selects the owner as ownerId on every statement that could carry one', () => {
    // `ownership` reads the ownerId contract column, so an owner the SQL
    // aliases anything else is invisible however the flag is set.
    for (const q of statements.filter(s => ['Entitlements', 'Business roles'].includes(s.name))) {
      expect(q.sql, `${q.preset} / ${q.name}`).toMatch(/\bowner\s+AS ownerId/);
    }
  });

  it('turns owner links on for business roles and leaves them off for entitlements', () => {
    // Deliberate and measured, not an oversight: the fixture carries an owner on
    // 60% of entitlements, so at the production catalogue size (805,497) the
    // entitlement statement alone would add ~1.45M rows across three tables.
    // Roles are three orders of magnitude smaller. docs/sync/mssql.md →
    // "Owners".
    for (const q of statements.filter(s => s.name === 'Business roles')) expect(q.ownership).toBe(true);
    for (const q of statements.filter(s => s.name === 'Entitlements')) expect(q.ownership).toBeFalsy();
    // Nothing else claims ownership — it is a resources-slot flag.
    for (const q of statements.filter(s => s.target !== 'resources')) expect(q.ownership).toBeUndefined();
  });

  // The owner becomes the logical application's Accountable in Identity Atlas.
  // Some deployments leave "owner" empty and fill the application owner key
  // instead (all keys lower case in spt_custom); the order is the point: "owner"
  // wins whenever it is set, a blank one does not.
  it('takes a logical application\'s owner from "owner", falling back to the application owner key', () => {
    const apps = statements.filter(s => s.name === 'Logical applications');
    expect(apps.length).toBeGreaterThan(0);
    for (const q of apps) {
      const sql = q.sql.replace(/--[^\n]*/g, '');
      expect(sql.match(/AS ownerUserId/g)).toHaveLength(1);
      const m = sql.match(/COALESCE\(\s*NULLIF\(LTRIM\(RTRIM\((.*?)\)\), ''\),\s*NULLIF\(LTRIM\(RTRIM\((.*?)\)\), ''\)\s*\) AS ownerUserId/s);
      expect(m, `${q.preset} / ${q.name}`).not.toBeNull();
      expect(m[1]).toContain('entry[@key="owner"]/@value');
      expect(m[1]).not.toMatch(/applicationowner/i);
      expect(m[2]).toContain('@key="applicationowner"');
      // The attribute keeps the catalogue's own value next to it.
      expect(sql).toMatch(/AS applicationOwner,/);
    }
  });

  // The grant statements are the only ones large enough for a full read to be an
  // event rather than an operation, so they are the only ones that read a window
  // — and therefore the only ones that need a sweep to see a removal at all.
  it('reads the grant statements as a window, and only those', () => {
    const windowed = statements.filter(q => /@Since\b/.test(q.sql));
    expect(windowed.map(q => q.name)).toEqual(
      PRESETS.flatMap(() => ['Entitlement grants', 'Entitlement grants via a role']));
    for (const q of windowed) {
      expect(q.watermarkColumn, `${q.preset} / ${q.name}`).toBe('modified');
      expect(q.sweep, `${q.preset} / ${q.name}`).toBe(true);
      // NULL on a row never updated, so the mark and the filter both COALESCE —
      // and they must agree, or the rows read are not the rows measured.
      expect(q.sql).toMatch(/COALESCE\(ie\.modified, ie\.created\) AS modified/);
      expect(q.sql).toMatch(/COALESCE\(ie\.modified, ie\.created\) >= @Since/);
    }
  });

  it('leaves every other statement reading in full, so its scope stays reconcilable', () => {
    for (const q of statements.filter(s => !/@Since\b/.test(s.sql))) {
      expect(q.watermarkColumn ?? '', `${q.preset} / ${q.name}`).toBe('');
      expect(q.sweep ?? false, `${q.preset} / ${q.name}`).toBe(false);
    }
  });

  it('resolves role composition to entitlement ids by application + attribute + value, keeping unmatched rows', () => {
    const rc = statements.filter(s => s.name === 'Role composition');
    expect(rc.length).toBe(PRESETS.length);
    for (const q of rc) {
      expect(q.sql).toMatch(/ma\.id\s+AS childId/);
      expect(q.sql).toMatch(/LEFT JOIN spt_managed_attribute ma\s+ON\s+ma\.application = bpr\.source_application\s+AND ma\.attribute\s+= bpr\.attribute\s+AND ma\.value\s+= bpr\.value/);
      expect(q.sql).not.toMatch(/source_profile_id\s+AS childId/);
    }
  });

  // Every slot's source count is measured as SELECT COUNT_BIG(*) FROM (<sql>) q
  // — see Get-SqlSourceCountSql in SqlCrawler.Verify.ps1. A statement that is a
  // multi-statement BATCH cannot be wrapped, so the slot silently loses its
  // count check and reports "not verified: Incorrect syntax near the keyword
  // 'DECLARE'". It degrades instead of failing, which is right, and which is
  // also why nothing else would notice.
  describe('every preset statement can be wrapped in the verifier\'s count', () => {
    // Comments are fine inside the wrapper (it puts a newline before the close
    // paren), so strip them before looking for batch syntax — otherwise a
    // comment that MENTIONS the trap reads as the trap.
    const code = (sql) => sql.replace(/--[^\n]*/g, '');

    it.each([['DECLARE', /(^|\n)\s*DECLARE\b/i], ['SET', /(^|\n)\s*SET\b/i], ['WITH…INSERT', /(^|\n)\s*(INSERT|UPDATE|DELETE|EXEC)\b/i]])(
      'starts no %s statement of its own', (_label, pattern) => {
        for (const q of statements) expect(code(q.sql), `${q.preset} / ${q.name}`).not.toMatch(pattern);
      });

    it('contains no statement separator', () => {
      for (const q of statements) expect(code(q.sql), `${q.preset} / ${q.name}`).not.toContain(';');
    });
  });

  // The catalogue read is the one statement where the WRAPPABLE form and the
  // FAST form pulled in opposite directions: a deployment measured 7,212s with
  // the filter written as a plain WHERE beside the XML shred and 0.2s with it
  // forced first, and the obvious way to force it — DECLARE @doc xml — is a
  // batch. The derived table does both. On the fixture (2,001 spt_custom rows,
  // 343 MB of XML) all three forms return the same 150 rows in ~4 ms, so this
  // costs nothing measurable and removes the optimizer's choice.
  it('reads the logical-application catalogue through a TOP 1 derived table, not a bare WHERE', () => {
    const catalogue = PRESETS.flatMap(p => p.queries).filter(q => q.target === 'contexts');
    expect(catalogue.length).toBeGreaterThan(0);
    for (const q of catalogue) {
      expect(q.sql).toMatch(/FROM \(SELECT TOP 1 attributes FROM spt_custom WHERE name = '[^']+'\) c/);
      // The filter must not ALSO survive outside the derived table: written
      // there it is exactly the form whose plan shredded every row first.
      expect(q.sql.replace(/--[^\n]*/g, '')).not.toMatch(/\n\s*WHERE c\.name/);
    }
  });
});

// The wizard (this file's module) and the crawler (SqlCrawler.Functions.ps1)
// each keep their own copy of the kinds a context may group, because neither
// can read the shared vocabulary at run time. Both must hold exactly its values:
// a kind the ingest refuses would only fail at the first upload, and a kind it
// accepts but the copies lack cannot be chosen. Order is free — the wizard puts
// its default first.
describe('the context kinds match tools/crawlers/shared/vocabularies/context-target-types.json', () => {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const vocabulary = JSON.parse(read('../shared/vocabularies/context-target-types.json')).values.map(v => v.value).sort();

  it('in the wizard', () => {
    expect([...CONTEXT_TARGET_TYPES].sort()).toEqual(vocabulary);
  });

  it('in the crawler', () => {
    const line = read('./SqlCrawler.Functions.ps1').match(/^\$script:SqlContextTargetTypes = @\((.*)\)$/m);
    expect(line).not.toBeNull();
    expect(line[1].split(',').map(v => v.trim().replace(/'/g, '')).sort()).toEqual(vocabulary);
  });
});
