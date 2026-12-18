// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useResourceRowSort } from './useResourceRowSort';

const rows = [
  { displayName: 'B', contexts: [], memberCount: 1 },
  { displayName: 'A', contexts: [{ displayName: 'Hot', contextType: 'Tag' }], memberCount: 2 },
];
const names = (list) => list.map(r => r.displayName);

describe('useResourceRowSort', () => {
  it('starts from the saved sort, and leaves the rows alone without one', () => {
    const { result } = renderHook(() => useResourceRowSort({}, 'k1'));
    expect(result.current.rowSort).toEqual([]);
    expect(result.current.sortRows(rows)).toBe(rows);

    const saved = renderHook(() => useResourceRowSort({ resourceSort: [{ attribute: 'displayName', dir: 'asc' }] }, 'k2'));
    expect(names(saved.result.current.sortRows(rows))).toEqual(['A', 'B']);
  });

  it('a header click sorts on that key, a second flips it, and the dragged order is dropped', () => {
    const clear = vi.fn();
    const { result } = renderHook(() => useResourceRowSort({}, 'k1', clear));
    act(() => result.current.onSortRows('contexts'));
    expect(result.current.rowSort).toEqual([{ attribute: 'contexts', dir: 'asc' }]);
    expect(names(result.current.sortRows(rows))).toEqual(['A', 'B']);
    act(() => result.current.onSortRows('contexts'));
    expect(result.current.rowSort).toEqual([{ attribute: 'contexts', dir: 'desc' }]);
    expect(clear).toHaveBeenCalledTimes(2);
  });

  it('goes back to the saved sort when another matrix is applied', () => {
    const { result, rerender } = renderHook(({ filter, key }) => useResourceRowSort(filter, key),
      { initialProps: { filter: {}, key: 'k1' } });
    act(() => result.current.onSortRows('memberCount'));
    expect(result.current.rowSort).toEqual([{ attribute: 'memberCount', dir: 'desc' }]);
    const next = { resourceSort: [{ attribute: 'displayName', dir: 'desc' }] };
    rerender({ filter: next, key: 'k2' });
    expect(result.current.rowSort).toEqual(next.resourceSort);
  });
});
