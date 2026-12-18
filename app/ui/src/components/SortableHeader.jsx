// One sortable column header, the same in every table: a real <button> inside
// the <th> (so it is reached with Tab and pressed with Enter or Space), the
// header's `aria-sort` saying which way the column is sorted, and one arrow —
// blue ▲/▼ on the sorted column, a muted ▲ on the others to show they sort.
//
// The header cell keeps the look of its own table: pass the table's <th>
// classes as `className`. The button inherits font, case and colour from it.

function ariaSort(active, dir) {
  if (!active) return 'none';
  return dir === 'desc' ? 'descending' : 'ascending';
}

const BUTTON = 'inline-flex items-center gap-1 [font:inherit] [text-transform:inherit] [letter-spacing:inherit] hover:text-gray-900 dark:hover:text-gray-100';

/**
 * Props:
 *   label      the column's name (the button's accessible name)
 *   active     whether the table is sorted on this column
 *   dir        'asc' | 'desc' — the direction, when active
 *   onSort()   called when the header is pressed
 *   align      'left' (default) | 'right'
 *   className  the table's own <th> classes
 *   style, rowSpan, title  passed to the <th> (the matrix pins and spans its headers)
 *   trailing   optional controls shown at the far end of the cell, beside the button
 */
export default function SortableHeader({
  label, active, dir, onSort, align = 'left', className = '', style, rowSpan, title, trailing = null,
}) {
  const button = (
    <button type="button" onClick={onSort} className={BUTTON} title={title}>
      {label}
      <span
        aria-hidden="true"
        className={`inline-block w-2 text-[10px] ${active ? 'text-blue-700 dark:text-blue-300' : 'text-gray-500 dark:text-gray-500'}`}
      >
        {active && dir === 'desc' ? '▼' : '▲'}
      </span>
    </button>
  );
  return (
    <th scope="col" aria-sort={ariaSort(active, dir)} rowSpan={rowSpan} style={style}
        className={`${className} ${align === 'right' ? 'text-right' : 'text-left'}`}>
      {trailing ? <div className="flex items-center justify-between gap-2">{button}{trailing}</div> : button}
    </th>
  );
}
