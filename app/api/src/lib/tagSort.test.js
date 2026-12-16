import { describe, it, expect } from 'vitest';
import { TAG_SORT_KEY, TAG_SORT_ORDER, tagNamesSql, tagStringSql, hasTags, tagSortSelect, withoutTagSort } from './tagSort.js';

describe('tagNamesSql', () => {
  it('lists the tag names of the row, A–Z, by its member type and id', () => {
    const sql = tagNamesSql('u.id', 'Principal');
    expect(sql).toContain(`string_agg(tg."name", ', ' ORDER BY tg."name")`);
    expect(sql).toContain('JOIN "GraphTags" tg ON tg.id = tcm."contextId"');
    expect(sql).toContain(`tcm."memberType" = 'Principal' AND tcm."memberId" = u.id`);
  });

  it.each(['Resource', 'Identity'])('takes %s rows', (type) => {
    expect(tagNamesSql('r.id', type)).toContain(`'${type}'`);
  });

  it('refuses an unknown member type or an id that is not <alias>.id', () => {
    expect(() => tagNamesSql('u.id', 'System')).toThrow(/member type/);
    expect(() => tagNamesSql('u.id; DROP', 'Principal')).toThrow(/id expression/);
    expect(() => tagNamesSql('id', 'Principal')).toThrow(/id expression/);
  });
});

describe('tagSortSelect', () => {
  it('selects the tag names under their alias only when sorting on tags', () => {
    expect(tagSortSelect(TAG_SORT_KEY, 'i.id', 'Identity')).toMatch(/^, \(SELECT string_agg[\s\S]*tcm\."memberId" = i\.id\) AS "_tagSort"$/);
    expect(tagSortSelect('displayName', 'i.id', 'Identity')).toBe('');
    expect(tagSortSelect(undefined, 'i.id', 'Identity')).toBe('');
  });

  it('orders by that alias, untagged last, ties by id', () => {
    expect(TAG_SORT_ORDER).toBe('"_tagSort" {dir} NULLS LAST, "id" ASC');
  });
});

describe('withoutTagSort', () => {
  it('drops the sort column and leaves the rest', () => {
    const row = { id: 'a', _tagSort: 'Finance', tagString: 'x' };
    expect(withoutTagSort(row)).toEqual({ id: 'a', tagString: 'x' });
    expect(row).toHaveProperty('_tagSort'); // not changed in place
  });

  it('answers a row without it as it is', () => {
    const row = { id: 'a' };
    expect(withoutTagSort(row)).toBe(row);
  });
});

describe('tagStringSql', () => {
  it('reads the row tags as id:name:color, joined by |, A–Z', () => {
    const sql = tagStringSql('m.id', 'Identity');
    expect(sql).toContain(`string_agg(tg.id::text || ':' || tg."name" || ':' || tg."color", '|' ORDER BY tg."name")`);
    expect(sql).toContain(`tcm."memberType" = 'Identity' AND tcm."memberId" = m.id`);
  });
  it('guards its inputs like tagNamesSql', () => {
    expect(() => tagStringSql('m.id', 'System')).toThrow(/member type/);
    expect(() => tagStringSql('m.id OR 1=1', 'Identity')).toThrow(/id expression/);
  });
});

describe('hasTags', () => {
  it('is true for accounts, resources and persons only', () => {
    expect(['Principal', 'Resource', 'Identity', 'System', undefined].map(hasTags)).toEqual([true, true, true, false, false]);
  });
});
