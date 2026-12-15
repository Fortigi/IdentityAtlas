// The employment-history entity: what a definition on it compiles to. The SQL
// runs against PostgreSQL in contract-tests/customReportsCatalog.contract.test.js
// (every field and relation of every entity) and employmentHistoryQuery.contract.test.js.
import { describe, it, expect } from 'vitest';
import { compileSpec } from './compile.js';
import { validateSpec } from './spec.js';
import { explainSpec } from './explain.js';
import { ENTITIES } from './catalog.js';
import { EMPLOYMENT_PERIOD } from './catalog.employment.js';
import { createRowScope } from './scope.js';
import { SEARCHABLE } from '../mcp/tools/identity.js';

const compile = (raw, opts) => {
  const { ok, spec, errors } = validateSpec(raw);
  if (!ok) throw new Error(errors.join('; '));
  return { spec, ...compileSpec(spec, undefined, opts) };
};

describe('employmentPeriod in the catalog', () => {
  it('is the catalog\'s entity, on its own table, with no page and no name search', () => {
    expect(ENTITIES.employmentPeriod).toBe(EMPLOYMENT_PERIOD);
    expect(EMPLOYMENT_PERIOD).toMatchObject({ table: 'EmploymentPeriods', detailKind: null, modelFacing: false });
    expect(SEARCHABLE).not.toContain('employmentPeriod');
    expect(SEARCHABLE).not.toContain('change');
    expect(SEARCHABLE).toEqual(expect.arrayContaining(['user', 'group', 'identity', 'account', 'resource', 'context']));
  });

  it('every entity of the catalog can be named in a definition, by its own name in any case', () => {
    // The validator resolves names through a hand-kept alias list (spec.js): an entity missing there cannot be queried.
    for (const name of Object.keys(ENTITIES)) {
      expect(validateSpec({ entity: name, conditions: [] }).ok, name).toBe(true);
      expect(validateSpec({ entity: name.toUpperCase(), conditions: [] }).spec?.entity, name).toBe(name);
    }
    expect(validateSpec({ entity: 'employment history', conditions: [] }).spec.entity).toBe('employmentPeriod');
    expect(validateSpec({ entity: 'employment', conditions: [] }).ok).toBe(false);
  });

  it('every relation points at an entity that exists, one row each', () => {
    expect(Object.fromEntries(Object.entries(EMPLOYMENT_PERIOD.relations).map(([n, r]) => [n, [r.target, r.cardinality]])))
      .toEqual({ person: ['identity', 'one'], manager: ['identity', 'one'], unit: ['context', 'one'] });
  });
});

describe('a definition on employmentPeriod', () => {
  it('"who used to be in Finance": the department as a bind, ended as the fixed rule on validTo', () => {
    const { text, params } = compile({
      entity: 'employmentPeriod',
      conditions: [{ field: 'department', op: 'eq', value: 'Finance' }, { field: 'ended', op: 'eq', value: true }],
      columns: ['person.displayName', 'validFrom', 'validTo'],
    });
    expect(text).toContain('FROM "EmploymentPeriods"');
    expect(text).toMatch(/"validTo" IS NOT NULL AND \w+\."validTo" <= CURRENT_DATE/);
    expect(text).toMatch(/"Identities" \w+/);
    expect(text).toMatch(/\w+\."id" = \w+\."identityId"/);
    expect(params).toContain('Finance');
    expect(text).not.toContain('Finance');
  });

  it('current is the period that covers today: started, and not yet ended', () => {
    const { text } = compile({ entity: 'employmentPeriod', conditions: [{ field: 'current', op: 'eq', value: true }] });
    expect(text).toMatch(/"validFrom" <= CURRENT_DATE AND \(\w+\."validTo" IS NULL OR \w+\."validTo" > CURRENT_DATE\)/);
  });

  it('"left in the last year" filters on the end date; the newest period comes first by default', () => {
    const { text, params, spec } = compile({ entity: 'employmentPeriod', conditions: [{ field: 'validTo', op: 'withinLastDays', value: 365 }] });
    expect(text).toMatch(/"validTo" >= now\(\) - make_interval/);
    expect(params).toContain(365);
    expect(text).toMatch(/ORDER BY[^]*"validFrom"[^]*DESC/);
    expect(spec.columns).toEqual(EMPLOYMENT_PERIOD.defaultColumns);
  });

  it('"who moved from Development to Marketing" is one definition: the period, and the one that starts the day it ends', () => {
    const { text, params } = compile({
      entity: 'employmentPeriod',
      conditions: [{ field: 'department', op: 'eq', value: 'Development' }, { field: 'nextDepartment', op: 'eq', value: 'Marketing' }],
    });
    // The neighbour is the same person's period in the same source, starting where this one ends.
    expect(text).toMatch(/ep_n\."identityId" = \w+\."identityId" AND ep_n\."systemId" = \w+\."systemId" AND ep_n\."validFrom" = \w+\."validTo"/);
    expect(params).toEqual(expect.arrayContaining(['Development', 'Marketing']));
  });

  it('previousDepartment looks the other way: the period that ends the day this one starts', () => {
    const { text } = compile({ entity: 'employmentPeriod', conditions: [{ field: 'previousDepartment', op: 'isNotEmpty' }] });
    expect(text).toMatch(/ep_n\."validTo" = \w+\."validFrom"/);
    expect(text).not.toMatch(/ep_n\."validFrom" = \w+\."validTo"/);
  });

  it('leftDepartment: ended, and what follows is another department or nothing — a new manager alone is not leaving', () => {
    const { text } = compile({ entity: 'employmentPeriod', conditions: [{ field: 'leftDepartment', op: 'eq', value: true }] });
    expect(text).toMatch(/"validTo" IS NOT NULL AND \w+\."validTo" <= CURRENT_DATE/);
    expect(text).toMatch(/SELECT ep_n\."department"[^]*IS DISTINCT FROM \w+\."department"/);
    expect(text).not.toContain('ep_n."managerIdentityId"');
    const manager = compile({ entity: 'employmentPeriod', conditions: [{ field: 'leftManager', op: 'eq', value: true }] }).text;
    expect(manager).toMatch(/SELECT ep_n\."managerIdentityId"[^]*IS DISTINCT FROM \w+\."managerIdentityId"/);
    expect(manager).not.toContain('ep_n."department"');
  });

  it('the manager and the department are reached by their own columns', () => {
    const { text } = compile({
      entity: 'employmentPeriod',
      conditions: [
        { relation: 'manager', quantifier: 'some', conditions: [{ field: 'displayName', op: 'eq', value: 'Mia Manager' }] },
        { relation: 'unit', quantifier: 'none', conditions: [] },
      ],
    });
    expect(text).toMatch(/\w+\."id" = \w+\."managerIdentityId"/);
    expect(text).toMatch(/"Contexts" \w+/);
    expect(text).toMatch(/\w+\."id" = \w+\."contextId"/);
  });

  it('a context owner sees only the periods of people they may open — the manager relation too', () => {
    const scope = createRowScope(['dddddddd-0000-4000-8000-000000000001']);
    const { text, params } = compile({
      entity: 'employmentPeriod',
      conditions: [{ relation: 'manager', quantifier: 'some', conditions: [] }],
    }, { scope });
    const unscoped = compile({ entity: 'employmentPeriod', conditions: [{ relation: 'manager', quantifier: 'some', conditions: [] }] });
    expect(text.length).toBeGreaterThan(unscoped.text.length);
    expect(params).toContainEqual(['dddddddd-0000-4000-8000-000000000001']);
    // The row's own person, and the related manager, are each restricted.
    expect(text.split('::uuid[]').length - 1).toBeGreaterThanOrEqual(2);
  });

  it('reads back in plain words', () => {
    const { spec } = compile({ entity: 'employmentPeriod', conditions: [{ field: 'ended', op: 'eq', value: true }] });
    expect(JSON.stringify(explainSpec(spec))).toMatch(/Ended/);
  });
});
