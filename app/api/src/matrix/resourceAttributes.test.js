import { describe, it, expect, vi } from 'vitest';

const timedQuery = vi.fn();
vi.mock('../perf/sqlTimer.js', () => ({ timedQuery: (...a) => timedQuery(...a) }));

const {
  MAX_RESOURCE_COLUMNS, MAX_RESOURCE_SORT,
  normaliseResourceColumns, normaliseResourceSort, requestedResourceAttributes,
  buildResourceAttributesSql, groupResourceAttributes, fetchResourceAttributes,
} = await import('./resourceAttributes.js');

const UUID = '11111111-1111-1111-1111-111111111111';
const UUID2 = '22222222-2222-2222-2222-222222222222';
const COLS = [{ name: 'description' }, { name: 'resourceType' }];

describe('normaliseResourceColumns', () => {
  it('keeps unique non-empty names in the order chosen', () => {
    expect(normaliseResourceColumns(['b', '', 'a', 'b', 7, null, 'c'])).toEqual(['b', 'a', 'c']);
  });
  it('caps at MAX_RESOURCE_COLUMNS', () => {
    const many = Array.from({ length: MAX_RESOURCE_COLUMNS + 2 }, (_, i) => `c${i}`);
    expect(normaliseResourceColumns(many)).toEqual(many.slice(0, MAX_RESOURCE_COLUMNS));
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
  it('selects real columns and ext keys under positional aliases, skipping unknown names', () => {
    const built = buildResourceAttributesSql(['description', 'memberCount', 'ext.owner', 'x"; DROP'], COLS);
    expect(built.attributes).toEqual(['description', 'ext.owner']);
    expect(built.sql).toContain('r."description" AS "a0"');
    expect(built.sql).toMatch(/AS "a1"/);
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
      { resourceId: UUID, a0: 'Mail', a1: '' },
      { resourceId: UUID2, a0: null, a1: false },
      { a0: 'orphan' },
    ], ['description', 'enabled'])).toEqual([
      { resourceId: UUID, values: { description: 'Mail' } },
      { resourceId: UUID2, values: { enabled: false } },
    ]);
  });
});

describe('fetchResourceAttributes', () => {
  it('queries once for the distinct valid ids', async () => {
    timedQuery.mockReset();
    timedQuery.mockResolvedValueOnce({ rows: [{ resourceId: UUID, a0: 'Mail' }] });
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
