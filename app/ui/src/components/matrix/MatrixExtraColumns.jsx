// The extra resource columns the wizard's Layout step adds beside the resource
// rows (`filter.resourceColumns`), after the fixed # | Type | Description ones.
// Three pieces, one per place a column needs a cell: the sortable header on the
// names row, the blank cells on the grouping rows above it, and the value on
// every resource row.

import SortableHeader from '@ui/components/SortableHeader';
import { attributeCellText, rowSortDir, rowKeyLabel } from './resourceRowSort';

const HEADER = 'sticky top-0 z-20 border-b border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800 px-2 py-1 text-xs text-gray-600 dark:text-gray-400 font-medium';
const WIDTH = { minWidth: '160px', maxWidth: '220px' };

export function ExtraColumnHeaders({ extraColumns = [], rowSort, onSortRows, rowSpan }) {
  return extraColumns.map(attribute => {
    const dir = rowSortDir(rowSort, attribute);
    return (
      <SortableHeader
        key={attribute}
        label={rowKeyLabel(attribute)}
        active={!!dir}
        dir={dir}
        onSort={() => onSortRows?.(attribute)}
        rowSpan={rowSpan}
        className={HEADER}
        style={WIDTH}
      />
    );
  });
}

export function ExtraColumnPlaceholders({ extraColumns = [] }) {
  return extraColumns.map(attribute => (
    <th key={attribute} className="border-b border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800" style={WIDTH} />
  ));
}

export function ExtraColumnCells({ extraColumns = [], group }) {
  return extraColumns.map(attribute => {
    const text = attributeCellText(group, attribute);
    return (
      <td key={attribute} title={text}
          className="border-b border-gray-200 dark:border-gray-700 px-2 py-0.5 text-xs text-gray-600 dark:text-gray-400 truncate"
          style={WIDTH}>
        {text}
      </td>
    );
  });
}
