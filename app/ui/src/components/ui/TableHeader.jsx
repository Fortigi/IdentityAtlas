// One sortable column header, the same in every table: a real <button> inside
// the <th> (so it is reached with Tab and pressed with Enter or Space), the
// header's `aria-sort` saying which way the column is sorted, and one arrow —
// the sorted column's in the `info` token, the others muted to show they sort.
//
// Moved here from components/SortableHeader.jsx (#1894), API unchanged; that
// path stayed a re-export shim until #1904 deleted it. The colours are
// the slice-1 tokens: `info` is exactly the blue-700/blue-300 pair it replaces,
// and the muted arrow now follows `text-muted`, so in dark mode it is one tier
// brighter (gray-400 instead of gray-500) — the single visible difference in
// this slice, and an improvement in contrast for a glyph that was below it.
// The arrow sits on the `text-3xs` step, which is exactly the 10px it was
// written at (#1897 named it); `text-2xs` is 11px and would move the glyph.
//
// The header cell keeps the look of its own table: pass the table's <th>
// classes as `className`. The button inherits font, case and colour from it.
//
// It also carries `data-ui="table-header"`, the marker e2e/design-token-proof
// .spec.js looks for (#1906): a <th> rendered by this component can be told
// apart from one a page drew by hand, which is how "editing this file changes
// every sortable header" is provable on a running app rather than asserted by
// reading imports. Do not drop it, and do not copy it onto a hand-drawn <th>.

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
    <th scope="col" data-ui="table-header" aria-sort={ariaSort(active, dir)}
        className={`${className} ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button type="button" onClick={onSort} className={BUTTON}>
        {label}
        <span
          aria-hidden="true"
          className={`inline-block w-2 text-3xs ${active ? 'text-info' : 'text-text-muted'}`}
        >
          {active && dir === 'desc' ? '▼' : '▲'}
        </span>
      </button>
    </th>
  );
}
