// The extra resource columns the wizard's Layout step adds beside the resource
// rows (`filter.resourceColumns`), after the fixed # | Type | Description ones.
// Each column is { key, label } (resourceRowSort.extraColumnDefs).
// Three pieces, one per place a column needs a cell: the sortable header on the
// names row, the blank cells on the grouping rows above it, and the value on
// every resource row.

import SortableHeader from '@ui/components/SortableHeader';
import { attributeCellText, rowSortDir } from './resourceRowSort';

const HEADER = 'sticky top-0 z-20 border-b border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800 px-2 py-1 text-xs text-gray-600 dark:text-gray-400 font-medium';
const WIDTH = { minWidth: '160px', maxWidth: '220px' };

export function ExtraColumnHeaders({ extraColumns = [], rowSort, onSortRows, rowSpan }) {
  return extraColumns.map(col => {
    const dir = rowSortDir(rowSort, col.key);
    return (
      <SortableHeader
        key={col.key}
        label={col.label}
        active={!!dir}
        dir={dir}
        onSort={() => onSortRows?.(col.key)}
        rowSpan={rowSpan}
        className={HEADER}
        style={WIDTH}
      />
    );
  });
}

export function ExtraColumnPlaceholders({ extraColumns = [] }) {
  return extraColumns.map(col => (
    <th key={col.key} className="border-b border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800" style={WIDTH} />
  ));
}

export function ExtraColumnCells({ extraColumns = [], group }) {
  return extraColumns.map(col => {
    const text = attributeCellText(group, col.key);
    return (
      <td key={col.key} title={text}
          className="border-b border-gray-200 dark:border-gray-700 px-2 py-0.5 text-xs text-gray-600 dark:text-gray-400 truncate"
          style={WIDTH}>
        {text}
      </td>
    );
  });
}
