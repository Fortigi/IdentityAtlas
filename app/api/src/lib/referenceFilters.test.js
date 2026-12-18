import { describe, it, expect, vi } from 'vitest';
import {
  buildRelationshipWhere,
  extractRelFilters,
  storeForEntityType,
  relationCountSql,
  discoverReferenceFields,
  relationValuesSql,
  MULTI_OPTIONS,
  SINGLE_OPTIONS,
} from './referenceFilters.js';
import { LINKED_ACCOUNT_FIELDS } from './linkedFields.js';

// The attribute discovery is linkedFields' own (tested there). An account
// carries ext.costCenter, a person ext.hrGrade, so a test can tell them apart.
vi.mock('./linkedFields.js', async (orig) => {
  const real = await orig();
  const PERSON = ['displayName', 'email', 'department', 'jobTitle', 'companyName', 'employeeId'];
  return {
    ...real,
    linkedFieldList: vi.fn(async (target = 'account') => (target === 'person'
      ? [...real.LINKED_ACCOUNT_FIELDS.filter(f => PERSON.includes(f.field)), { field: 'ext.hrGrade', label: 'HR grade' }]
      : [...real.LINKED_ACCOUNT_FIELDS, { field: 'ext.costCenter', label: 'Cost center' }])),
  };
});

// Test helper: build the {field,value}[] shape extractRelFilters produces.
const R = (...pairs) => pairs.map(([field, value]) => ({ field, value }));

describe('extractRelFilters', () => {
  it('collects rel.* keys as {field,value} pairs, leaving the source intact', () => {
    const attr = { department: 'IT', 'rel.owners': 'None (0)', 'ext.userType': 'Member' };
    expect(extractRelFilters(attr)).toEqual([{ field: 'rel.owners', value: 'None (0)' }]);
    // Not mutated — buildFilterWhere ignores rel.* keys anyway.
    expect(attr).toEqual({ department: 'IT', 'rel.owners': 'None (0)', 'ext.userType': 'Member' });
  });

  it('returns [] when there are no rel keys', () => {
    expect(extractRelFilters({ department: 'IT' })).toEqual([]);
    expect(extractRelFilters(null)).toEqual([]);
  });

  it('does not use the user key as a property name (carries it as data)', () => {
    const rel = extractRelFilters({ 'rel.__proto__': 'None (0)' });
    expect(rel).toEqual([{ field: 'rel.__proto__', value: 'None (0)' }]);
    expect(({}).polluted).toBeUndefined();
  });
});

describe('buildRelationshipWhere — operator emission', () => {
  const cases = [
    ['None (0)', '= 0'],
    ['Any (1 or more)', '>= 1'],
    ['Exactly 1', '= 1'],
    ['2 or more', '>= 2'],
    ['3 or more', '>= 3'],
  ];
  for (const [value, expected] of cases) {
    it(`maps "${value}" to a count ${expected}`, () => {
      const sql = buildRelationshipWhere(R(['rel.owners', value]), 'principals', 'u');
      expect(sql).toContain('PrincipalRelationships');
      expect(sql.trim().endsWith(expected)).toBe(true);
    });
  }

  it('references the subject alias in the correlated subquery', () => {
    const sql = buildRelationshipWhere(R(['rel.members', 'Any (1 or more)']), 'resources', 'r');
    expect(sql).toContain('ResourceAssignments');
    expect(sql).toContain('r.id');
  });

  it('composes multiple rel filters', () => {
    const sql = buildRelationshipWhere(
      R(['rel.owners', 'None (0)'], ['rel.directReports', '2 or more']),
      'principals', 'u',
    );
    expect(sql).toContain('= 0');
    expect(sql).toContain('>= 2');
  });
});

describe('buildRelationshipWhere — fail closed', () => {
  it('unknown rel key → AND 1=0 (never widens results)', () => {
    expect(buildRelationshipWhere(R(['rel.bogus', 'None (0)']), 'principals', 'u')).toBe(' AND 1=0');
  });

  it('unrecognised value → AND 1=0', () => {
    expect(buildRelationshipWhere(R(['rel.owners', "'; DROP TABLE"]), 'principals', 'u')).toBe(' AND 1=0');
  });

  it('an inherited-property value (constructor) → AND 1=0, not a truthy match', () => {
    expect(buildRelationshipWhere(R(['rel.owners', 'constructor']), 'principals', 'u')).toBe(' AND 1=0');
  });

  it('count operator on a single-valued relation (manager) → AND 1=0', () => {
    expect(buildRelationshipWhere(R(['rel.manager', '2 or more']), 'principals', 'u')).toBe(' AND 1=0');
  });

  it('single-valued None/Any are allowed', () => {
    expect(buildRelationshipWhere(R(['rel.manager', 'None (0)']), 'principals', 'u')).toContain('= 0');
    expect(buildRelationshipWhere(R(['rel.manager', 'Any (1 or more)']), 'principals', 'u')).toContain('>= 1');
  });

  it('unknown table with rel filters → AND 1=0', () => {
    expect(buildRelationshipWhere(R(['rel.owners', 'None (0)']), 'widgets', 'w')).toBe(' AND 1=0');
  });

  it('unsafe alias with rel filters → AND 1=0', () => {
    expect(buildRelationshipWhere(R(['rel.owners', 'None (0)']), 'principals', 'u; --')).toBe(' AND 1=0');
  });

  it('empty rel filters → empty string (no clause)', () => {
    expect(buildRelationshipWhere([], 'principals', 'u')).toBe('');
    expect(buildRelationshipWhere(null, 'principals', 'u')).toBe('');
  });

  it('a field from the wrong table is rejected (rel.members on principals)', () => {
    expect(buildRelationshipWhere(R(['rel.members', 'Any (1 or more)']), 'principals', 'u')).toBe(' AND 1=0');
  });
});

describe('storeForEntityType', () => {
  it('maps user→principals, resource/group→resources, identity→identities', () => {
    expect(storeForEntityType('user')).toBe('principals');
    expect(storeForEntityType('resource')).toBe('resources');
    expect(storeForEntityType('group')).toBe('resources');
    expect(storeForEntityType('identity')).toBe('identities');
    expect(storeForEntityType('context')).toBe(null);
  });
});

// ─── The discovery probe ────────────────────────────────────────────
//
// "Does any row in this view have this relation?" used to be asked as
// EXISTS(… WHERE (correlated count) >= 1), and an aggregate stops the planner
// from flattening the subquery: it evaluated the count once per subject row.
// On 176 k principals with no index on managerId that was 8.1 s per filter-bar
// load, and unbounded when the relation was empty. These tests pin the shape
// that lets the planner use a semi-join instead.

describe('discoverReferenceFields — the probe the planner can flatten', () => {
  const conn = (row) => ({ query: vi.fn(async () => ({ rows: [row] })) });

  it('never asks for a count — a count is the fence that made this slow', async () => {
    const c = conn({});
    await discoverReferenceFields('principals', {}, c);
    const [sql] = c.query.mock.calls[0];
    expect(sql).not.toMatch(/count\(\*\)/i);
    expect(sql).not.toMatch(/>= 1/);
  });

  it('puts the subject table and the relation in ONE flat FROM per probe', async () => {
    const c = conn({});
    await discoverReferenceFields('principals', {}, c);
    const [sql] = c.query.mock.calls[0];
    // directReports: both Principals aliases in one FROM, joined by managerId.
    expect(sql).toContain('FROM "Principals" X, "Principals" m');
    expect(sql).toContain('m."managerId" = X.id');
    // owners: driven from the relationship table, not from Principals.
    expect(sql).toContain('FROM "Principals" X, "PrincipalRelationships" pr');
  });

  it('probes every principal relation in one round trip', async () => {
    const c = conn({});
    await discoverReferenceFields('principals', {}, c);
    expect(c.query).toHaveBeenCalledTimes(1);
    // owners, sponsors, manager, ownsAgents, directReports + the three context templates
    expect(c.query.mock.calls[0][0].match(/EXISTS\(/g)).toHaveLength(8);
  });

  it('single-valued relations probe the column directly, with no second table', async () => {
    const c = conn({});
    await discoverReferenceFields('principals', {}, c);
    const [sql] = c.query.mock.calls[0];
    expect(sql).toMatch(/FROM "Principals" X\s+WHERE X\."deletedAt" IS NULL AND X\."managerId" IS NOT NULL/);
  });

  it('binds the sub-tab scope and applies it to the SUBJECT row, not the related one', async () => {
    const c = conn({});
    await discoverReferenceFields('principals', { principalType: 'AIAgent' }, c);
    const [sql, params] = c.query.mock.calls[0];
    expect(params).toEqual(['AIAgent']);
    expect(sql).toContain('X."principalType" = $1');
    expect(sql).not.toContain("'AIAgent'");
  });

  it('offers only the relations the probe found, with their picklists', async () => {
    // c0 owners, c1 sponsors, c2 manager, c3 ownsAgents, c4 directReports
    const c = conn({ c0: false, c1: false, c2: true, c3: false, c4: true });
    const fields = await discoverReferenceFields('principals', {}, c);
    expect(fields.map(({ fields: _f, ...rest }) => rest)).toEqual([
      { column: 'rel.manager', label: 'Manager', values: SINGLE_OPTIONS },
      { column: 'rel.directReports', label: 'Direct reports', values: MULTI_OPTIONS },
    ]);
    // Each relation carries the linked account's fields as column keys.
    expect(fields[0].fields).toContainEqual({ key: 'rel.manager.department', label: 'Department' });
    // The account's own fields first, then one step further: the reports' managers.
    expect(fields[1].fields.map(f => f.key)).toEqual([
      ...LINKED_ACCOUNT_FIELDS.map(f => `rel.directReports.${f.field}`), 'rel.directReports.ext.costCenter',
      ...LINKED_ACCOUNT_FIELDS.map(f => `rel.directReports.manager.${f.field}`),
    ]);
    expect(fields[1].fields.find(f => f.key === 'rel.directReports.ext.costCenter').label).toBe('Cost center');
    expect(fields[1].fields.at(-1)).toEqual({
      key: 'rel.directReports.manager.accountEnabled', label: 'Enabled', via: 'Manager', viaKey: 'manager',
    });
  });

  it('drives the resource probes from the assignment side too', async () => {
    const c = conn({});
    await discoverReferenceFields('resources', {}, c);
    const [sql] = c.query.mock.calls[0];
    expect(sql).toContain('FROM "Resources" X, "ResourceAssignments" ra');
    expect(sql).toContain('FROM "Resources" X, "ResourceRelationships" rr');
    expect(sql).not.toMatch(/count\(\*\)/i);
  });

  it('returns [] for a table with no reference fields, without querying', async () => {
    const c = conn({});
    expect(await discoverReferenceFields('widgets', {}, c)).toEqual([]);
    expect(c.query).not.toHaveBeenCalled();
  });

  it('ignores a blank scope value rather than binding it', async () => {
    const c = conn({});
    await discoverReferenceFields('principals', { principalType: '  ' }, c);
    expect(c.query.mock.calls[0][1]).toEqual([]);
  });
});

// The count and the probe are generated from ONE relation declaration, so a
// change to a relation cannot update the filter and leave the discovery probe
// describing something else.
describe('the count and the probe stay in step', () => {
  const relations = [
    ['principals', 'owners',        'PrincipalRelationships'],
    ['principals', 'sponsors',      'PrincipalRelationships'],
    ['principals', 'ownsAgents',    'PrincipalRelationships'],
    ['principals', 'directReports', '"Principals" m'],
    ['resources',  'members',       'ResourceAssignments'],
    ['resources',  'owners',        'ResourceRelationships'],
  ];
  for (const [table, key, marker] of relations) {
    it(`${table}.${key} names ${marker} in both shapes`, async () => {
      const filterSql = buildRelationshipWhere(
        [{ field: `rel.${key}`, value: 'Any (1 or more)' }], table, 'u');
      const c = { query: vi.fn(async () => ({ rows: [{}] })) };
      await discoverReferenceFields(table, {}, c);
      expect(filterSql).toContain(marker);
      expect(c.query.mock.calls[0][0]).toContain(marker);
    });
  }

  // Each relation's predicate, pinned once. These are the copy-paste mistakes
  // the registry invites — the entries differ only in a literal or in which
  // end of the relationship table is the subject — and each of them is silent:
  // Sponsors would quietly list owners, "Owns agents" would answer the
  // question "who owns THIS agent", and a tombstoned report or assignment
  // would keep a row looking populated. Whether the rows come back right is
  // contract-tests/referenceFilters.contract.test.js's job; that the two
  // generated shapes say what we meant is this one's.
  const predicates = [
    ['principals', 'owners',        `pr."principalId" = u.id AND pr."relationshipType" = 'Owner'`],
    ['principals', 'sponsors',      `pr."principalId" = u.id AND pr."relationshipType" = 'Sponsor'`],
    ['principals', 'ownsAgents',    `pr."relatedPrincipalId" = u.id AND pr."relationshipType" = 'Owner'`],
    ['principals', 'directReports', `m."managerId" = u.id AND m."deletedAt" IS NULL`],
    ['resources',  'members',       `ra."resourceId" = u.id AND ra."deletedAt" IS NULL`],
    ['resources',  'owners',        `rr."parentResourceId" = u.id AND rr."relationshipType" = 'HasOwnership'`],
  ];
  for (const [table, key, predicate] of predicates) {
    it(`${table}.${key} correlates on exactly: ${predicate}`, () => {
      const sql = buildRelationshipWhere(
        [{ field: `rel.${key}`, value: 'Any (1 or more)' }], table, 'u');
      expect(sql).toContain(predicate);
    });
  }

  it('the counted rows exclude tombstoned ones on both sides of a two-hop relation', () => {
    const sql = buildRelationshipWhere(
      [{ field: 'rel.owners', value: 'Any (1 or more)' }], 'resources', 'u');
    // The owner's assignment must be live AND direct — an owner reached
    // through a soft-deleted assignment is not an owner any more.
    expect(sql).toContain(`ra."assignmentType" = 'Direct'`);
    expect(sql).toContain(`ra."deletedAt" IS NULL`);
  });

  it('the single-valued relation has no relation table in either shape', async () => {
    const filterSql = buildRelationshipWhere(
      [{ field: 'rel.manager', value: 'Any (1 or more)' }], 'principals', 'u');
    expect(filterSql).toContain('CASE WHEN u."managerId" IS NOT NULL');
    expect(filterSql).not.toContain('SELECT count');
  });

  it('a manager counts only while the manager principal is live, in both shapes', async () => {
    // A managerId left pointing at a tombstoned leaver must read as "no manager".
    const live = /EXISTS \(SELECT 1 FROM "Principals" mgr\s+WHERE mgr\.id = (\w+)\."managerId" AND mgr\."deletedAt" IS NULL\)/;
    const filterSql = buildRelationshipWhere(
      [{ field: 'rel.manager', value: 'None (0)' }], 'principals', 'u');
    expect(filterSql.match(live)?.[1]).toBe('u');
    const c = { query: vi.fn(async () => ({ rows: [{}] })) };
    await discoverReferenceFields('principals', {}, c);
    expect(c.query.mock.calls[0][0].match(live)?.[1]).toBe('X');
  });
});

describe('picklists', () => {
  it('single-valued relations only offer None/Any', () => {
    expect(SINGLE_OPTIONS).toEqual(['None (0)', 'Any (1 or more)']);
    expect(MULTI_OPTIONS).toContain('Exactly 1');
    expect(MULTI_OPTIONS).toContain('3 or more');
  });
});

describe('relationCountSql', () => {
  it('is the same count expression the rel.* filter compares', () => {
    const shown = relationCountSql('principals', 'rel.directReports', 'u');
    const filtered = buildRelationshipWhere(R(['rel.directReports', '2 or more']), 'principals', 'u');
    expect(filtered).toBe(` AND (${shown}) >= 2`);
  });

  it('a single-valued relation counts 0 or 1', () => {
    expect(relationCountSql('principals', 'rel.manager', 'u')).toMatch(/^\(CASE WHEN u\."managerId" IS NOT NULL/);
  });

  it('refuses an unknown field, a non-rel key, a wrong table or an unsafe alias', () => {
    expect(relationCountSql('principals', 'rel.members', 'u')).toBeNull();
    expect(relationCountSql('principals', 'owners', 'u')).toBeNull();
    expect(relationCountSql('principals', undefined, 'u')).toBeNull();
    expect(relationCountSql('identities', 'rel.owners', 'i')).toBeNull();
    expect(relationCountSql('principals', 'rel.owners', 'u.id')).toBeNull();
  });
});

describe('relationValuesSql — a field of the linked account(s)', () => {
  it('lists the distinct values of the owners of a resource, read through the account join', () => {
    const sql = relationValuesSql('resources', 'rel.owners.department', 'r');
    expect(sql).toContain('JOIN "Principals" rp ON rp.id = ra."principalId" AND rp."deletedAt" IS NULL');
    expect(sql).toContain(`rr."parentResourceId" = r.id AND rr."relationshipType" = 'HasOwnership'`);
    expect(sql).toMatch(/SELECT DISTINCT rp\."department" AS v/);
    expect(sql).toContain(`string_agg(_lv.v, '; ' ORDER BY _lv.v)`);
    expect(sql).toContain('LIMIT 25');
  });

  it('reads the manager through its own join, not the existence check the count uses', () => {
    const sql = relationValuesSql('principals', 'rel.manager.email', 'u');
    expect(sql).toContain('FROM "Principals" mgr');
    expect(sql).toContain('mgr.id = u."managerId" AND mgr."deletedAt" IS NULL');
    expect(sql).not.toContain('EXISTS');
  });

  it('joins the members to their accounts (the count does not need them)', () => {
    const sql = relationValuesSql('resources', 'rel.members.jobTitle', 'r');
    expect(sql).toMatch(/"ResourceAssignments" ra\s+JOIN "Principals" rp/);
    expect(sql).toContain('ra."resourceId" = r.id');
  });

  it('shows a yes/no field as Yes / No', () => {
    expect(relationValuesSql('principals', 'rel.owners.accountEnabled', 'u'))
      .toContain(`CASE rp."accountEnabled" WHEN true THEN 'Yes' WHEN false THEN 'No' END`);
  });

  it('refuses an unknown relation, field, table or alias, and a bare count key', () => {
    expect(relationValuesSql('resources', 'rel.nope.department', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.owners.password', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.owners."x"', 'r')).toBeNull();
    expect(relationValuesSql('widgets', 'rel.owners.department', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.owners.department', 'r; DROP')).toBeNull();
    expect(relationValuesSql('resources', 'rel.owners', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel..department', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'owners.department', 'r')).toBeNull();
    expect(relationValuesSql('resources', 42, 'r')).toBeNull();
  });
});

describe('relationValuesSql — an attribute of the linked account', () => {
  it('reads an ext key of the owners through the same join', () => {
    const sql = relationValuesSql('resources', 'rel.owners.ext.Cost Center', 'r');
    expect(sql).toContain(`SELECT DISTINCT (rp."extendedAttributes"->>'Cost Center') AS v`);
    expect(relationValuesSql('resources', "rel.owners.ext.a'b", 'r')).toBeNull();
  });
});

// ─── Identities: a person's accounts, manager and direct reports ───
describe('identity relations', () => {
  const conn = (row) => ({ query: vi.fn(async () => ({ rows: [row] })) });

  it('probes the person relations in one round trip, with no soft-delete or sub-tab scope', async () => {
    const c = conn({});
    await discoverReferenceFields('identities', { principalType: 'User' }, c);
    const [sql, params] = c.query.mock.calls[0];
    // accounts, manager, directReports + the three context templates
    expect(sql.match(/EXISTS\(/g)).toHaveLength(6);
    expect(params).toEqual([]);
    expect(sql).not.toContain('X."deletedAt"');
    expect(sql).toContain('FROM "Identities" X, "IdentityMembers" im');
    expect(sql).toContain('FROM "Identities" X, "Identities" dr');
  });

  it('offers account fields for Accounts and person fields for Manager and Direct reports', async () => {
    const c = conn({ c0: true, c1: true, c2: true });
    const fields = await discoverReferenceFields('identities', {}, c);
    expect(fields.map(f => [f.column, f.label, f.values])).toEqual([
      ['rel.accounts', 'Accounts', MULTI_OPTIONS],
      ['rel.manager', 'Manager', SINGLE_OPTIONS],
      ['rel.directReports', 'Direct reports', MULTI_OPTIONS],
    ]);
    const keys = (i) => fields[i].fields.map(f => f.key);
    expect(keys(0)).toContain('rel.accounts.principalType');
    expect(keys(0)).toContain('rel.accounts.ext.costCenter');
    const PERSON = ['displayName', 'email', 'department', 'jobTitle', 'companyName', 'employeeId'];
    expect(keys(1)).toEqual([
      ...PERSON.map(f => `rel.manager.${f}`), 'rel.manager.ext.hrGrade',
      // the manager's manager: core person fields only
      ...PERSON.map(f => `rel.manager.manager.${f}`),
    ]);
    expect(keys(2)).not.toContain('rel.directReports.accountEnabled');
  });

  it('counts a person\'s live accounts, and a manager only when that person still exists', () => {
    expect(relationCountSql('identities', 'rel.accounts', 'i')).toMatch(
      /FROM "IdentityMembers" im\s+JOIN "Principals" rp ON rp.id = im."principalId" AND rp."deletedAt" IS NULL\s+WHERE im."identityId" = i.id/);
    const mgr = relationCountSql('identities', 'rel.manager', 'i');
    expect(mgr).toMatch(/^\(CASE WHEN i."managerIdentityId" IS NOT NULL AND EXISTS \(SELECT 1 FROM "Identities" mi\s+WHERE mi.id = i."managerIdentityId"\) THEN 1 ELSE 0 END\)$/);
    expect(relationCountSql('identities', 'rel.directReports', 'i')).toContain('dr."managerIdentityId" = i.id');
  });

  it('filters persons on their relations, failing closed on a count a manager cannot have', () => {
    expect(buildRelationshipWhere(R(['rel.directReports', '2 or more']), 'identities', 'i'))
      .toMatch(/^ AND \(\(SELECT count\(\*\) FROM "Identities" dr\s+WHERE dr."managerIdentityId" = i.id\)\) >= 2$/);
    expect(buildRelationshipWhere(R(['rel.manager', '2 or more']), 'identities', 'i')).toBe(' AND 1=0');
  });

  it('reads the manager\'s and the reports\' fields from their Identities rows', () => {
    const mgr = relationValuesSql('identities', 'rel.manager.department', 'i');
    expect(mgr).toContain('SELECT DISTINCT mi."department" AS v FROM "Identities" mi');
    expect(mgr).toContain('WHERE mi.id = i."managerIdentityId" AND');
    expect(relationValuesSql('identities', 'rel.directReports.ext.hrGrade', 'i'))
      .toContain(`(dr."extendedAttributes"->>'hrGrade')`);
  });

  it('reads the accounts\' fields from their Principals rows', () => {
    const sql = relationValuesSql('identities', 'rel.accounts.displayName', 'i');
    expect(sql).toContain('SELECT DISTINCT rp."displayName" AS v FROM "IdentityMembers" im');
    expect(relationValuesSql('identities', 'rel.accounts.accountEnabled', 'i')).toContain('CASE rp."accountEnabled"');
  });

  it('refuses an account-only field on a person (Identities has no such column)', () => {
    expect(relationValuesSql('identities', 'rel.manager.accountEnabled', 'i')).toBeNull();
    expect(relationValuesSql('identities', 'rel.directReports.principalType', 'i')).toBeNull();
  });
});
