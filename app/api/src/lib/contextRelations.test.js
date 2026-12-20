// The context relations of the list pages (lib/referenceFilters.js) and the
// columns one step further (lib/linkedHops.js): the applications a resource is
// part of, their Accountable's name.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../db/columnCache.js', () => ({ discoverExtendedAttrKeys: vi.fn(async () => ['costCenter']) }));
vi.mock('./attributeLabels.js', async (orig) => ({ ...(await orig()), getAttributeLabels: vi.fn(async () => ({})) }));
import {
  CONTEXT_RELATIONS, relationCountSql, relationValuesSql, buildRelationshipWhere, discoverReferenceFields, MULTI_OPTIONS,
} from './referenceFilters.js';
import { ROLE_BEARING_CATEGORIES } from './contextCategories.js';
import { LINKED_CONTEXT_FIELDS, LINKED_PERSON_FIELDS } from './linkedFields.js';

describe('CONTEXT_RELATIONS guard', () => {
  it('names a relation for every template that has people answering for it', () => {
    for (const category of ROLE_BEARING_CATEGORIES) {
      expect(CONTEXT_RELATIONS[category], `lib/referenceFilters.js CONTEXT_RELATIONS lacks ${category}`).toBeDefined();
    }
  });

  it('labels each relation with the name the app uses for the template (a catalog is a role portfolio)', () => {
    expect(Object.fromEntries(Object.entries(CONTEXT_RELATIONS).map(([c, r]) => [c, r.label]))).toEqual({
      OrganizationalUnit: 'Organisation units',
      LogicalApplication: 'Applications',
      Catalog: 'Role portfolios',
    });
  });

  it('gives each template its own key', () => {
    const keys = Object.values(CONTEXT_RELATIONS).map(r => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('context relations — count and filter', () => {
  it('counts a row\'s units of one template, joined on that table\'s member type', () => {
    const res = relationCountSql('resources', 'rel.applications', 'r');
    expect(res).toContain(`cx."contextCategory" = 'LogicalApplication'`);
    expect(res).toContain(`cm."memberId" = r.id AND cm."memberType" = 'Resource'`);
    const acc = relationCountSql('principals', 'rel.orgUnits', 'u');
    expect(acc).toContain(`cx."contextCategory" = 'OrganizationalUnit'`);
    expect(acc).toContain(`cm."memberType" = 'Principal'`);
    expect(relationCountSql('identities', 'rel.catalogs', 'i')).toContain(`cm."memberType" = 'Identity'`);
    expect(relationCountSql('identities', 'rel.catalogs', 'i')).toContain(`= 'Catalog'`);
  });

  it('filters on it like any other relation', () => {
    expect(buildRelationshipWhere([{ field: 'rel.applications', value: 'None (0)' }], 'resources', 'r'))
      .toMatch(/^ AND \(\(SELECT count\(\*\) FROM "ContextMembers" cm[\s\S]+'Resource'\)\) = 0$/);
  });
});

describe('context relations — discovery', () => {
  const conn = (row) => ({ query: vi.fn(async () => ({ rows: [row] })) });

  it('probes each template from the membership side, scoped to the sub-tab', async () => {
    const c = conn({});
    await discoverReferenceFields('resources', { resourceType: 'Group' }, c);
    const [sql, params] = c.query.mock.calls[0];
    expect(sql.match(/FROM "Resources" X, "ContextMembers" cm/g)).toHaveLength(3);
    expect(sql).toContain(`cm."memberId" = X.id AND cm."memberType" = 'Resource'`);
    expect(params).toEqual(['Group']);
  });

  it('offers the context\'s fields, then each role holder\'s person fields one level deeper', async () => {
    // resources: c0 members, c1 owners, then the three templates in ROLE_BEARING_CATEGORIES order
    const order = [...ROLE_BEARING_CATEGORIES];
    const row = { c0: false, c1: false };
    order.forEach((cat, i) => { row[`c${i + 2}`] = cat === 'LogicalApplication'; });
    const fields = await discoverReferenceFields('resources', {}, conn(row));
    expect(fields.map(({ fields: _f, ...rest }) => rest)).toEqual([
      { column: 'rel.applications', label: 'Applications', values: MULTI_OPTIONS },
    ]);
    const keys = fields[0].fields.map(f => f.key);
    expect(keys).toEqual([
      ...LINKED_CONTEXT_FIELDS.map(f => `rel.applications.${f.field}`),
      ...LINKED_PERSON_FIELDS.map(f => `rel.applications.accountable.${f.field}`),
      ...LINKED_PERSON_FIELDS.map(f => `rel.applications.responsible.${f.field}`),
    ]);
    // A context has no discovered attributes, even though accounts do (costCenter).
    expect(keys.some(k => k.includes('ext.'))).toBe(false);
    expect(fields[0].fields[0]).toEqual({ key: 'rel.applications.displayName', label: 'Name' });
    expect(fields[0].fields.find(f => f.key === 'rel.applications.accountable.email'))
      .toEqual({ key: 'rel.applications.accountable.email', label: 'Email', via: 'Accountable', viaKey: 'accountable' });
  });
});

describe('context relations — values one step further', () => {
  it('reads the context\'s own field through the membership join', () => {
    const sql = relationValuesSql('resources', 'rel.applications.contextType', 'r');
    expect(sql).toContain('SELECT DISTINCT cx."contextType" AS v FROM "ContextMembers" cm');
    expect(sql).not.toContain('ContextRoles');
  });

  it('reads the Accountable\'s name through the role join on the context alias', () => {
    const sql = relationValuesSql('resources', 'rel.applications.accountable.displayName', 'r');
    expect(sql).toContain('SELECT DISTINCT hop."displayName" AS v FROM "ContextMembers" cm');
    expect(sql).toContain(`JOIN "ContextRoles" hopr ON hopr.role = 'Accountable'`);
    expect(sql).toContain('hopr."contextId" = cx.id');
    expect(sql).toContain(`WHERE cm."memberId" = r.id AND cm."memberType" = 'Resource' AND hop."displayName" IS NOT NULL`);
    expect(relationValuesSql('principals', 'rel.orgUnits.responsible.email', 'u'))
      .toContain(`hopr.role = 'Responsible'`);
  });

  it('reads an owner\'s manager through the owner\'s account row', () => {
    const sql = relationValuesSql('resources', 'rel.owners.manager.jobTitle', 'r');
    expect(sql).toContain('SELECT DISTINCT hop."jobTitle" AS v FROM "ResourceRelationships" rr');
    expect(sql).toContain('JOIN "Principals" hop ON hop.id = rp."managerId"');
  });

  it('reads a person\'s manager\'s manager from Identities, the account\'s from Principals', () => {
    expect(relationValuesSql('identities', 'rel.manager.manager.displayName', 'i'))
      .toContain('JOIN "Identities" hop ON hop.id = mi."managerIdentityId"');
    expect(relationValuesSql('principals', 'rel.manager.manager.displayName', 'u'))
      .toContain('JOIN "Principals" hop ON hop.id = mgr."managerId"');
  });

  it('refuses a hop without a field, a field a holder lacks, a hop the target has not, and context attributes', () => {
    expect(relationValuesSql('resources', 'rel.applications.accountable', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.applications.accountable.accountEnabled', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.applications.accountable.ext.costCenter', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.applications.ext.costCenter', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.applications.manager.displayName', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.owners.accountable.displayName', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.owners.manager', 'r')).toBeNull();
    expect(relationValuesSql('resources', 'rel.applications.accountable.displayName', 'r"')).toBeNull();
  });
});
