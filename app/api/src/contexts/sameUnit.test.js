import { describe, it, expect, vi } from 'vitest';
import { withSameUnit, SAME_UNIT_SQL } from './sameUnit.js';

describe('withSameUnit', () => {
  it('gives each row the contexts linked to it, either way, in one query', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [
      { of: 'a', id: 'b', targetType: 'Resource', displayName: 'X', totalMemberCount: 3 },
      { of: 'a', id: 'c', targetType: 'Principal', displayName: 'X', totalMemberCount: 4 },
      { of: 'b', id: 'a', targetType: 'Identity', displayName: 'X', totalMemberCount: 2 },
    ] }) };
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'z' }];
    expect(await withSameUnit(db, rows)).toBe(rows);
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(db.query).toHaveBeenCalledWith(SAME_UNIT_SQL, [['a', 'b', 'z']]);
    expect(rows.map(r => r.sameUnitAs.map(o => o.id))).toEqual([['b', 'c'], ['a'], []]);
    expect(rows[0].sameUnitAs[0]).toEqual({ id: 'b', targetType: 'Resource', displayName: 'X', totalMemberCount: 3 });
  });

  it('does not query for no rows', async () => {
    const db = { query: vi.fn() };
    expect(await withSameUnit(db, [])).toEqual([]);
    expect(await withSameUnit(db, undefined)).toBe(undefined);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('reads only SameUnitAs links, both directions', () => {
    expect(SAME_UNIT_SQL.match(/'SameUnitAs'/g)).toHaveLength(2);
    expect(SAME_UNIT_SQL).toMatch(/"contextId" = ANY\(\$1::uuid\[\]\)/);
    expect(SAME_UNIT_SQL).toMatch(/"relatedContextId" = ANY\(\$1::uuid\[\]\)/);
  });
});
