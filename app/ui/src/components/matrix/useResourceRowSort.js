import { useCallback, useMemo, useState } from 'react';
import { sortResourceRows, toggleRowSort } from './resourceRowSort';

const NO_SORT = [];

// The resource-row order the grid shows. It starts as the matrix's saved
// `resourceSort` (wizard, Layout step) and a column-header click replaces it for
// this view. A header click also drops any dragged row order, which would
// otherwise sit on top of the new sort and hide it.
//
// Re-seeded whenever a different matrix is applied (`storageKey` is the filter
// itself), done during render rather than in an effect, like useMatrixRowOrder.
export function useResourceRowSort(filter, storageKey, onClearCustomOrder) {
  const saved = Array.isArray(filter?.resourceSort) ? filter.resourceSort : NO_SORT;
  const [state, setState] = useState(() => ({ key: storageKey, sort: saved }));
  if (state.key !== storageKey) setState({ key: storageKey, sort: saved });
  const rowSort = useMemo(() => (state.key === storageKey ? state.sort : saved), [state, storageKey, saved]);

  const onSortRows = useCallback((key) => {
    setState(prev => ({ key: prev.key, sort: toggleRowSort(prev.sort, key) }));
    onClearCustomOrder?.();
  }, [onClearCustomOrder]);

  const sortRows = useCallback((groups) => sortResourceRows(groups, rowSort), [rowSort]);

  return useMemo(() => ({ rowSort, onSortRows, sortRows }), [rowSort, onSortRows, sortRows]);
}
