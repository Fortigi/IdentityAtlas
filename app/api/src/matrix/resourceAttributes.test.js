import { describe, it, expect, vi } from 'vitest';

const timedQuery = vi.fn();
vi.mock('../perf/sqlTimer.js', () => ({ timedQuery: (...a) => timedQuery(...a) }));

const {
  MAX_RESOURCE_SORT,
  normaliseResourceColumns, normaliseResourceSort, requestedResourceAttributes,
  buildResourceAttributesSql, groupResourceAttributes, fetchResourceAttributes,
} = await import('./resourceAttributes.js');
const { MAX_LIST_COLUMNS } = await import('../lib/listColumns.js');

const UUID = '11111111-1111-1111-1111-111111111111';
const UUID2 = '22222222-2222-2222-2222-222222222222';
const COLS = [{ name: 'description' }, { name: 'resourceType' }];

describe('normaliseResourceColumns', () => {
  it('keeps unique non-empty names in the order chosen', () => {
    expect(normaliseResourceColumns(['b', '', 'a', 'b', 7, null, 'c'])).toEqual(['b', 'a', 'c']);
  });
  it('caps at the list pages\' column cap and drops overlong keys', () => {
    const many = Array.from({ length: MAX_LIST_COLUMNS + 2 }, (_, i) => `c${i}`);
    expect(normaliseResourceColumns(many)).toEqual(many.slice(0, MAX_LIST_COLUMNS));
    expect(normaliseResourceColumns(['x'.repeat(201), 'ok'])).toEqual(['ok']);
  });
  it('anything but an array means no extra columns', () => {
    expect(normaliseResourceColumns('description')).toEqual([]);
    expect(normaliseResourceColumns(undefined)).toEqual([]);
  });
});

describe('normaliseResourceSort', () => {
  it('keeps desc, turns any other direction into asc and drops a repeated attribute', () => {
    expect(normaliseResourceSort([
      { attribute: 'contexts', dir: 'desc' },
      { attribute: 'contexts', dir: 'asc' },
      { attribute: 'resourceType', dir: 'sideways' },
      { attribute: '' }, null, { attribute: 3 },
    ])).toEqual([{ attribute: 'contexts', dir: 'desc' }, { attribute: 'resourceType', dir: 'asc' }]);
  });
  it('caps at MAX_RESOURCE_SORT levels', () => {
    const many = ['a', 'b', 'c', 'd'].map(attribute => ({ attribute }));
    expect(normaliseResourceSort(many)).toHaveLength(MAX_RESOURCE_SORT);
    expect(normaliseResourceSort(many).at(-1).attribute).toBe('c');
  });
  it('a missing sort is the default order (empty), not an error', () => {
    expect(normaliseResourceSort(null)).toEqual([]);
  });
});

describe('requestedResourceAttributes', () => {
  it('is the shown columns followed by sort attributes not already shown', () => {
    expect(requestedResourceAttributes({
      resourceColumns: ['description', 'ext.owner'],
      resourceSort: [{ attribute: 'ext.owner' }, { attribute: 'resourceType' }],
    })).toEqual(['description', 'ext.owner', 'resourceType']);
  });
  it('is empty for a filter without either', () => {
    expect(requestedResourceAttributes({})).toEqual([]);
    expect(requestedResourceAttributes(null)).toEqual([]);
  });
});

describe('buildResourceAttributesSql', () => {
  it('selects real columns, ext keys, the system and linked fields under positional aliases, skipping unknown names', () => {
    const built = buildResourceAttributesSql(['description', 'memberCount', 'ext.owner', 'x"; DROP', '__system', 'rel.owners.department'], COLS);
    expect(built.keys).toEqual(['description', 'ext.owner', '__system', 'rel.owners.department']);
    expect(built.sql).toContain('r."description" AS "_lc0"');
    expect(built.sql).toMatch(/AS "_lc1"/);
    expect(built.sql).toMatch(/"Systems"[\s\S]*AS "_lc2"/);
    expect(built.sql).toMatch(/string_agg[\s\S]*AS "_lc3"/);
    expect(built.sql).not.toContain('memberCount');
    expect(built.sql).not.toContain('DROP');
    expect(built.sql).toContain('r.id = ANY($1::uuid[])');
  });
  it('returns null when nothing resolves, so no query runs', () => {
    expect(buildResourceAttributesSql(['contexts', 'systemName'], COLS)).toBeNull();
    expect(buildResourceAttributesSql([], COLS)).toBeNull();
  });
});

describe('groupResourceAttributes', () => {
  it('maps aliases back to attribute names and leaves empty values out', () => {
    expect(groupResourceAttributes([
      { resourceId: UUID, _lc0: 'Mail', _lc1: '' },
      { resourceId: UUID2, _lc0: null, _lc1: false },
      { _lc0: 'orphan' },
    ], ['description', 'enabled'])).toEqual([
      { resourceId: UUID, values: { description: 'Mail' } },
      { resourceId: UUID2, values: { enabled: false } },
    ]);
  });
});

describe('fetchResourceAttributes', () => {
  it('queries once for the distinct valid ids', async () => {
    timedQuery.mockReset();
    timedQuery.mockResolvedValueOnce({ rows: [{ resourceId: UUID, _lc0: 'Mail' }] });
    const out = await fetchResourceAttributes({}, {}, [UUID, UUID, 'not-a-uuid'], ['description'], COLS);
    expect(out).toEqual([{ resourceId: UUID, values: { description: 'Mail' } }]);
    expect(timedQuery).toHaveBeenCalledTimes(1);
    expect(timedQuery.mock.calls[0][4]).toEqual([[UUID]]);
  });
  it('skips the query without ids or without resolvable attributes', async () => {
    timedQuery.mockReset();
    expect(await fetchResourceAttributes({}, {}, ['nope'], ['description'], COLS)).toEqual([]);
    expect(await fetchResourceAttributes({}, {}, [UUID], ['contexts'], COLS)).toEqual([]);
    expect(timedQuery).not.toHaveBeenCalled();
  });
  it('a failed lookup gives no values rather than a failed matrix', async () => {
    timedQuery.mockReset();
    timedQuery.mockRejectedValueOnce(new Error('boom'));
    expect(await fetchResourceAttributes({}, {}, [UUID], ['description'], COLS)).toEqual([]);
  });
});
