import { describe, it, expect, vi } from 'vitest';
import * as db from '../../db/connection.js';
import plugin, { _internal } from './ad-ou-from-dn.js';

vi.mock('../../db/connection.js');   // picks up src/db/__mocks__/connection.js

const { parseOuChain, resolveDnExpression } = _internal;

describe('parseOuChain', () => {
  it('returns [] for empty input', () => {
    expect(parseOuChain('')).toEqual([]);
    expect(parseOuChain(null)).toEqual([]);
  });

  it('returns OU components in innermost-first order', () => {
    expect(parseOuChain('CN=Alice,OU=Finance,OU=HQ,DC=example,DC=com'))
      .toEqual(['Finance', 'HQ']);
  });

  it('ignores CN and DC components', () => {
    expect(parseOuChain('CN=Alice,CN=Users,DC=example,DC=com'))
      .toEqual([]);
  });

  it('handles escaped commas in OU names', () => {
    expect(parseOuChain('CN=Bob,OU=Acme\\, Inc,OU=HQ,DC=example,DC=com'))
      .toEqual(['Acme, Inc', 'HQ']);
  });

  it('trims whitespace around components', () => {
    expect(parseOuChain('CN=Alice, OU = Finance , OU = HQ , DC=example'))
      .toEqual(['Finance', 'HQ']);
  });
});

describe('resolveDnExpression', () => {
  it('reads the AD/LDAP DN first, then the Entra on-premises DN, when empty', () => {
    const auto = `COALESCE(NULLIF(p."extendedAttributes"->>'distinguishedName', ''), NULLIF(p."extendedAttributes"->>'onPremisesDistinguishedName', ''))`;
    expect(resolveDnExpression('')).toBe(auto);
    expect(resolveDnExpression(undefined)).toBe(auto);
    expect(resolveDnExpression('   ')).toBe(auto);
  });
  it('reads a bare name as a column, else as an extendedAttributes key', () => {
    expect(resolveDnExpression('distinguishedName'))
      .toBe(`COALESCE(to_jsonb(p.*)->>'distinguishedName', p."extendedAttributes"->>'distinguishedName')`);
  });
  it('compiles an extendedAttributes.key path', () => {
    expect(resolveDnExpression('extendedAttributes.onPremisesDistinguishedName'))
      .toBe(`p."extendedAttributes"->>'onPremisesDistinguishedName'`);
  });
  it('rejects junk identifiers', () => {
    expect(() => resolveDnExpression('foo; DROP TABLE x;')).toThrow();
    expect(() => resolveDnExpression('extendedAttributes.key-with-dash')).toThrow();
    expect(() => resolveDnExpression('a.b.c')).toThrow();
  });
});

describe('ad-ou-from-dn plugin metadata', () => {
  it('targets Principal', () => {
    expect(plugin.targetType).toBe('Principal');
  });
  it('requires scopeSystemId', () => {
    expect(plugin.parametersSchema.required).toContain('scopeSystemId');
  });
  it('has no Entra-only default DN field, so the wizard leaves it empty', () => {
    expect(plugin.parametersSchema.properties.dnField.default).toBeUndefined();
    expect(plugin.parametersSchema.required).not.toContain('dnField');
  });
});

describe('ad-ou-from-dn — which DN it reads', () => {
  const log = vi.fn();
  const sqlOf = () => db.query.mock.calls.at(-1)[0];

  it('reads the DN automatically when dnField is not set, and names both keys when none is found', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });
    log.mockReset();
    await plugin.run({ scopeSystemId: 2 }, { log });
    expect(sqlOf()).toContain(`NULLIF(p."extendedAttributes"->>'distinguishedName', '')`);
    expect(sqlOf()).toContain(`NULLIF(p."extendedAttributes"->>'onPremisesDistinguishedName', '')`);
    expect(log).toHaveBeenCalledWith('No principals with DN (distinguishedName or onPremisesDistinguishedName) set in system 2.');
  });

  it('uses the dnField that is given, and names it when none is found', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });
    log.mockReset();
    await plugin.run({ scopeSystemId: 3, dnField: 'extendedAttributes.dn' }, { log });
    expect(sqlOf()).toContain(`p."extendedAttributes"->>'dn' AS dn`);
    expect(sqlOf()).not.toContain('onPremisesDistinguishedName');
    expect(log).toHaveBeenCalledWith('No principals with DN (extendedAttributes.dn) set in system 3.');
  });

  it('builds the OU tree from an Active Directory account and an Entra account alike', async () => {
    db.query.mockResolvedValueOnce({ rows: [
      { id: 'ad-1', displayName: 'Ann', dn: 'CN=Ann,OU=Staff,OU=HQ,DC=lab,DC=io' },
      { id: 'en-1', displayName: 'Bob', dn: 'CN=Bob,OU=Sales,OU=HQ,DC=lab,DC=io' },
      { id: 'no-ou', displayName: 'Krbtgt', dn: 'CN=krbtgt,CN=Users,DC=lab,DC=io' },
    ] });
    const out = await plugin.run({ scopeSystemId: 2, rootName: 'Lab OUs' }, { log: () => {} });
    expect(out.contexts).toEqual([
      { externalId: 'root', displayName: 'Lab OUs', contextType: 'OrganisationalUnit', parentExternalId: null },
      { externalId: 'HQ', displayName: 'HQ', contextType: 'OrganisationalUnit', parentExternalId: 'root' },
      { externalId: 'HQ/Staff', displayName: 'Staff', contextType: 'OrganisationalUnit', parentExternalId: 'HQ' },
      { externalId: 'HQ/Sales', displayName: 'Sales', contextType: 'OrganisationalUnit', parentExternalId: 'HQ' },
    ]);
    expect(out.members).toEqual([
      { contextExternalId: 'HQ/Staff', memberId: 'ad-1' },
      { contextExternalId: 'HQ/Sales', memberId: 'en-1' },
    ]);
  });

  it('refuses a non-integer scopeSystemId', async () => {
    await expect(plugin.run({ scopeSystemId: 'x' }, {})).rejects.toThrow(/scopeSystemId/);
  });
});

describe('ad-ou-from-dn — soft-deleted principals', () => {
  it('walks live principals only', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });
    await plugin.run({ scopeSystemId: 2 }, { log: () => {} });
    expect(db.query.mock.calls.at(-1)[0]).toMatch(/WHERE p\."systemId" = \$1\s+AND p\."deletedAt" IS NULL/);
  });
});
