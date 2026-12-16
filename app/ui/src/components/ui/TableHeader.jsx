// One sortable column header, the same in every table: a real <button> inside
// the <th> (so it is reached with Tab and pressed with Enter or Space), the
// header's `aria-sort` saying which way the column is sorted, and one arrow —
// the sorted column's arrow in the info token, the others muted to show they
// sort.
//
// The header cell keeps the look of its own table: pass the table's <th>
// classes as `className`. The button inherits font, case and colour from it.
//
// Moved here from components/SortableHeader.jsx (#1894); that path is a
// re-export shim until the last caller is renamed.

function ariaSort(active, dir) {
  if (!active) return 'none';
  return dir === 'desc' ? 'descending' : 'ascending';
}

const BUTTON = 'inline-flex items-center gap-1 [font:inherit] [text-transform:inherit] [letter-spacing:inherit] hover:text-text';

/**
 * Props:
 *   label      the column's name (the button's accessible name)
 *   active     whether the table is sorted on this column
 *   dir        'asc' | 'desc' — the direction, when active
 *   onSort()   called when the header is pressed
 *   align      'left' (default) | 'right'
 *   className  the table's own <th> classes
 */
export default function TableHeader({ label, active, dir, onSort, align = 'left', className = '' }) {
  return (
    <th scope="col" aria-sort={ariaSort(active, dir)} className={`${className} ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button type="button" onClick={onSort} className={BUTTON}>
        {label}
        <span
          aria-hidden="true"
          className={`inline-block w-2 text-[10px] ${active ? 'text-info' : 'text-text-muted'}`}
        >
          {active && dir === 'desc' ? '▼' : '▲'}
        </span>
      </button>
    </th>
  );
}
