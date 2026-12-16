import { describe, it, expect, vi } from 'vitest';
import {
  normalizeTerm, matricesSql, valuesSql, shapeGroup, resultRow, searchReports, globalSearch,
  GROUPS, GROUP_LIMIT, VALUE_LIMIT, MAX_TERM_LENGTH,
} from './globalSearch.js';
import { searchExpression } from '../lib/entitySearch.js';

describe('normalizeTerm', () => {
  it('trims, and refuses a term under two characters', () => {
    expect(normalizeTerm('  fi  ')).toBe('fi');
    expect(normalizeTerm(' f ')).toBeNull();
    expect(normalizeTerm('')).toBeNull();
    expect(normalizeTerm(undefined)).toBeNull();
  });

  it('caps a very long term', () => {
    expect(normalizeTerm('x'.repeat(500))).toHaveLength(MAX_TERM_LENGTH);
  });
});

describe('matricesSql', () => {
  it('matches name or description with the escaped term, exact names first', () => {
    const { sql, params } = matricesSql('50%_off');
    expect(params).toEqual(['%50\\%\\_off%', '50%_off']);
    expect(sql).toContain(`f."name" ILIKE $1 ESCAPE '\\'`);
    expect(sql).toContain(`f.description ILIKE $1 ESCAPE '\\'`);
    expect(sql).toContain('(lower(f."name") = lower($2)) DESC');
    expect(sql).toContain(`LIMIT ${GROUP_LIMIT}`);
  });
});

describe('valuesSql', () => {
  it('asks every HR column of the people table and keeps the most common values', () => {
    const { sql, params } = valuesSql('Identities', 'identity', 'fin');
    expect(params).toEqual(['%fin%']);
    for (const col of ['department', 'jobTitle', 'companyName', 'officeLocation', 'city', 'country']) {
      expect(sql).toContain(`SELECT '${col}' AS field, "${col}" AS value`);
    }
    expect(sql).toContain('ORDER BY count DESC, value');
    expect(sql).toContain(`LIMIT ${VALUE_LIMIT}`);
    expect(sql).not.toContain('deletedAt');
  });

  it('leaves removed accounts out of the account values', () => {
    const { sql } = valuesSql('Principals', 'principal', 'fin');
    expect(sql).toContain('FROM "Principals"');
    expect(sql).toContain('AND "deletedAt" IS NULL');
    expect(sql).not.toContain("'city'");
  });
});

describe('shapeGroup', () => {
  it('takes the total from the window count and drops it from the rows', () => {
    expect(shapeGroup([{ id: 1, total: '12' }, { id: 2, total: '12' }])).toEqual({ total: 12, items: [{ id: 1 }, { id: 2 }] });
  });

  it('is empty without rows', () => {
    expect(shapeGroup([])).toEqual({ total: 0, items: [] });
  });
});

describe('resultRow', () => {
  it('returns only the group fields, plus which attributes matched (the name aside)', () => {
    const row = {
      id: 'p1', displayName: 'Finance Bot', email: 'bot@x', principalType: 'ServicePrincipal', systemName: 'Entra',
      department: 'Finance', extendedAttributes: { costCenter: 'FIN-01', secret: 'nope' },
    };
    expect(resultRow(GROUPS.accounts, 'fin')(row)).toEqual({
      id: 'p1', displayName: 'Finance Bot', email: 'bot@x', principalType: 'ServicePrincipal', systemName: 'Entra',
      matchedOn: ['department', 'costCenter'],
    });
  });

  it('adds no matchedOn for a group searched on its name only', () => {
    expect(resultRow(GROUPS.systems, 'en')({ id: 1, displayName: 'Entra', systemType: 'EntraID', extra: 1 }))
      .toEqual({ id: 1, displayName: 'Entra', systemType: 'EntraID' });
  });

  it('fills a missing field with null rather than leaving it out', () => {
    expect(resultRow(GROUPS.tags, 'x')({ id: 'c', displayName: 'x' })).toEqual({ id: 'c', displayName: 'x', targetType: null });
  });
});

describe('searchReports', () => {
  const list = async () => [
    { name: 'orphaned-accounts', displayName: 'Orphaned accounts', description: 'Accounts without a person' },
    { name: 'stale', displayName: 'Stale accounts', description: null },
    { name: 'empty-groups', displayName: 'Empty groups', description: 'Groups nobody is in' },
  ];

  it('matches name or description, case-insensitively, keyed by the report name', async () => {
    expect(await searchReports(list, 'PERSON')).toEqual({
      total: 1, items: [{ id: 'orphaned-accounts', displayName: 'Orphaned accounts', description: 'Accounts without a person' }],
    });
    expect((await searchReports(list, 'accounts')).items.map(r => r.id)).toEqual(['orphaned-accounts', 'stale']);
    expect((await searchReports(list, 'stale')).items[0].description).toBe('');
  });

  it('caps the list but counts every hit', async () => {
    const many = async () => Array.from({ length: 8 }, (_, i) => ({ name: `r${i}`, displayName: `Report ${i}` }));
    const found = await searchReports(many, 'report');
    expect(found.total).toBe(8);
    expect(found.items).toHaveLength(GROUP_LIMIT);
  });
});

describe('globalSearch', () => {
  // Routes each statement to rows by what it reads; records every call.
  function fakeQuery() {
    return vi.fn(async (sql) => {
      if (sql.includes('FROM "Identities" i')) return { rows: [{ id: 'i1', displayName: 'Ann Finance', department: 'Finance', total: 1 }] };
      if (sql.includes('"SavedMatrixFilters"')) return { rows: [{ id: 'm1', displayName: 'Finance matrix', filter: { a: 1 }, total: 1 }] };
      if (sql.includes(`SELECT 'department'`) && sql.includes('"Identities"')) return { rows: [{ field: 'department', value: 'Finance', count: 84 }] };
      return { rows: [] };
    });
  }

  it('answers every group, the values and the reports from one call', async () => {
    const query = fakeQuery();
    const result = await globalSearch(query, 'finance', { listReports: async () => [] });
    expect(Object.keys(result).sort()).toEqual([
      'accountValues', 'accounts', 'businessRoles', 'contexts', 'matrices', 'people', 'peopleValues',
      'reports', 'resources', 'systems', 'tags',
    ]);
    expect(result.people).toEqual({ total: 1, items: [{ id: 'i1', displayName: 'Ann Finance', jobTitle: null, department: 'Finance', email: null, matchedOn: ['department'] }] });
    expect(result.matrices.items[0]).toEqual({ id: 'm1', displayName: 'Finance matrix', filter: { a: 1 } });
    expect(result.peopleValues).toEqual([{ field: 'department', value: 'Finance', count: 84 }]);
    expect(result.reports).toEqual({ total: 0, items: [] });
  });

  it('searches people, accounts, resources and contexts through the trigram index expression', async () => {
    const query = fakeQuery();
    await globalSearch(query, 'finance', { listReports: async () => [] });
    const sqls = query.mock.calls.map(c => c[0]);
    for (const [entity, alias] of [['identity', 'i'], ['principal', 'p'], ['resource', 'r'], ['context', 'c']]) {
      expect(sqls.some(s => s.includes(searchExpression(entity, alias)))).toBe(true);
    }
  });

  it('keeps removed records, hidden resource types and tags in their own places', async () => {
    const query = fakeQuery();
    await globalSearch(query, 'finance', { listReports: async () => [] });
    const sqls = query.mock.calls.map(c => c[0]);
    const find = (needle) => sqls.find(s => s.includes(needle));
    expect(find('FROM "Principals" p')).toContain('p."deletedAt" IS NULL');
    const resources = sqls.filter(s => s.includes('FROM "Resources" r'));
    expect(resources).toHaveLength(2);
    expect(resources.find(s => s.includes(`"resourceType" = 'BusinessRole'`))).toBeTruthy();
    expect(resources.find(s => s.includes('NOT IN ('))).toContain('r."deletedAt" IS NULL');
    expect(sqls.find(s => s.includes(`c."contextType" <> 'Tag'`))).toBeTruthy();
    expect(sqls.find(s => s.includes(`c."contextType" = 'Tag'`))).toContain(`'tagRoot'`);
  });

  it('binds the term rather than writing it into the SQL', async () => {
    const query = fakeQuery();
    await globalSearch(query, `o'brien`, { listReports: async () => [] });
    for (const [sql, params] of query.mock.calls) {
      expect(sql).not.toContain(`o'brien`);
      expect(params.length).toBeGreaterThan(0);
    }
  });

  it('searches a short term on names only (no trigram index for two characters)', async () => {
    const query = fakeQuery();
    await globalSearch(query, 'ab', { listReports: async () => [] });
    const people = query.mock.calls.map(c => c[0]).find(s => s.includes('FROM "Identities" i'));
    expect(people).not.toContain('ia_search_text');
    expect(people).toContain(`i."displayName" ILIKE`);
  });
});
