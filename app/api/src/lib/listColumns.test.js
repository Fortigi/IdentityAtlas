import { describe, it, expect } from 'vitest';
import {
  parseColumnsParam, normaliseColumnKeys, columnExprFor, buildListColumns, attachListColumns, MAX_LIST_COLUMNS,
} from './listColumns.js';

const P = { table: 'principals', alias: 'u', colNames: new Set(['department', 'city']) };

describe('normaliseColumnKeys', () => {
  it('keeps unique non-empty string keys in order and treats a non-array as none', () => {
    expect(normaliseColumnKeys(['a', '', 3, 'a', 'b'])).toEqual(['a', 'b']);
    expect(normaliseColumnKeys('a')).toEqual([]);
  });
});

describe('parseColumnsParam', () => {
  it('reads a JSON array of keys in order, dropping duplicates', () => {
    expect(parseColumnsParam({ columns: '["city","ext.Cost Center","city"]' }))
      .toEqual(['city', 'ext.Cost Center']);
  });

  it('yields nothing for a missing, empty, non-JSON or non-array value', () => {
    expect(parseColumnsParam({})).toEqual([]);
    expect(parseColumnsParam(undefined)).toEqual([]);
    expect(parseColumnsParam({ columns: '' })).toEqual([]);
    expect(parseColumnsParam({ columns: 'city,department' })).toEqual([]);
    expect(parseColumnsParam({ columns: '{"city":1}' })).toEqual([]);
    expect(parseColumnsParam({ columns: ['["city"]'] })).toEqual([]); // repeated ?columns= arrives as an array
  });

  it('skips non-string, empty and over-long entries', () => {
    const long = 'x'.repeat(201);
    expect(parseColumnsParam({ columns: JSON.stringify([1, '', long, null, 'city']) })).toEqual(['city']);
  });

  it(`stops at ${MAX_LIST_COLUMNS} keys`, () => {
    const keys = Array.from({ length: MAX_LIST_COLUMNS + 5 }, (_, i) => `c${i}`);
    const got = parseColumnsParam({ columns: JSON.stringify(keys) });
    expect(got).toHaveLength(MAX_LIST_COLUMNS);
    expect(got.at(-1)).toBe(`c${MAX_LIST_COLUMNS - 1}`);
  });
});

describe('columnExprFor', () => {
  it('a real column is quoted on the alias', () => {
    expect(columnExprFor('city', P)).toBe('u."city"');
  });

  it('a name that is not a discovered column is refused', () => {
    expect(columnExprFor('password', P)).toBeNull();
    expect(columnExprFor('city', { ...P, colNames: undefined })).toBeNull();
  });

  it('an extended attribute reads the JSON key as text, spaces and all', () => {
    expect(columnExprFor('ext.Cost Center', P)).toBe(`u."extendedAttributes"->>'Cost Center'`);
  });

  it('an extended-attribute key with a quote is refused', () => {
    expect(columnExprFor(`ext.a'b`, P)).toBeNull();
    expect(columnExprFor('ext.a"b', P)).toBeNull();
  });

  it('__system is the system display name — only where the subject has a system', () => {
    expect(columnExprFor('__system', P)).toBe(
      '(SELECT _lcs."displayName" FROM "Systems" _lcs WHERE _lcs.id = u."systemId")');
    expect(columnExprFor('__system', { ...P, hasSystem: false })).toBeNull();
  });

  it('a reference field is the count from the same registry the filter uses', () => {
    const sql = columnExprFor('rel.owners', P);
    expect(sql).toContain('count(*)');
    // Cast, so pg returns a number rather than count(*)'s bigint-as-string.
    expect(sql.startsWith('((SELECT count(*)')).toBe(true);
    expect(sql.endsWith(')::int')).toBe(true);
    expect(sql).toContain('"PrincipalRelationships"');
    expect(sql).toContain(`pr."principalId" = u.id AND pr."relationshipType" = 'Owner'`);
    // The resources registry's `members` does not exist for principals.
    expect(columnExprFor('rel.members', P)).toBeNull();
    expect(columnExprFor('rel.members', { ...P, table: 'resources', alias: 'r' })).toContain('"ResourceAssignments"');
  });

  it('a reference field with a field after it is that field of the linked accounts', () => {
    const sql = columnExprFor('rel.owners.department', P);
    expect(sql).toMatch(/SELECT DISTINCT rp."department" AS v/);
    expect(sql).toContain(`pr."principalId" = u.id AND pr."relationshipType" = 'Owner'`);
    expect(columnExprFor('rel.owners.department', { ...P, table: 'resources', alias: 'r' }))
      .toContain(`rr."relationshipType" = 'HasOwnership'`);
    // A field off the linked-field list is not a column.
    expect(columnExprFor('rel.owners.photo', P)).toBeNull();
  });

  it('tag and last-sign-in keys are left to the page (it shows them already)', () => {
    expect(columnExprFor('__userTag', P)).toBeNull();
    expect(columnExprFor('__lastSignIn', P)).toBeNull();
  });

  it('an unsafe alias yields nothing', () => {
    expect(columnExprFor('city', { ...P, alias: 'u; drop' })).toBeNull();
    expect(columnExprFor('ext.x', { ...P, alias: 'U' })).toBeNull();
  });
});

describe('buildListColumns', () => {
  it('numbers the aliases by kept columns only, so a refused key leaves no gap', () => {
    const { selectSql, keys } = buildListColumns(['nope', 'department', 'ext.x'], P);
    expect(keys).toEqual(['department', 'ext.x']);
    expect(selectSql).toBe(`, u."department" AS "_lc0", u."extendedAttributes"->>'x' AS "_lc1"`);
  });

  it('emits nothing when nothing is asked or nothing is valid', () => {
    expect(buildListColumns([], P)).toEqual({ selectSql: '', keys: [] });
    expect(buildListColumns(undefined, P)).toEqual({ selectSql: '', keys: [] });
    expect(buildListColumns(['nope'], P)).toEqual({ selectSql: '', keys: [] });
  });
});

describe('attachListColumns', () => {
  it('moves the aliased values into row.columns under their keys', () => {
    const row = { id: '1', _lc0: 'Utrecht', _lc1: 0 };
    expect(attachListColumns(row, ['city', 'rel.owners'])).toEqual({
      id: '1', columns: { city: 'Utrecht', 'rel.owners': 0 },
    });
    expect(row._lc0).toBe('Utrecht'); // input not mutated
  });

  it('a missing value becomes null', () => {
    expect(attachListColumns({ id: '1' }, ['city']).columns).toEqual({ city: null });
  });

  it('returns the row as-is when no columns were asked', () => {
    const row = { id: '1' };
    expect(attachListColumns(row, [])).toBe(row);
    expect(attachListColumns(row, undefined)).toBe(row);
  });
});
