// The Matrix wizard's "Resource rows" section (Layout step): extra resource
// attributes to show as columns beside the rows, and the order of the rows.
//
// The subject axis has its own "Group & sort columns" section above; this is
// the same idea for the resource axis. Both are properties of the matrix, saved
// and shared with it. Viewers can still re-sort the rows by clicking a column
// header in the grid.

import { SectionHeading } from './wizardControls';
import { updateSortRow, removeSortRow, toggleDir, addSortRow } from './sortStepState';
import {
  MAX_RESOURCE_COLUMNS, MAX_RESOURCE_SORT,
  addableColumns, rowSortOptions, rowKeyLabel,
} from './resourceRowSort';

const SELECT = 'border rounded px-2 py-1 text-sm bg-white dark:bg-gray-800 dark:text-gray-200 dark:border-gray-600';
const SMALL_BUTTON = 'px-2 py-1 text-xs rounded border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50';
const REMOVE = 'w-6 h-6 flex items-center justify-center text-gray-500 hover:text-red-600 dark:hover:text-red-400 rounded shrink-0';
const LINK = 'text-[11px] text-blue-600 dark:text-blue-400 hover:underline';

export default function WizardResourceRowsSection({ resourceColumns = [], resourceSort = [], columns, onChange }) {
  const addable = addableColumns(columns, resourceColumns);
  const sortOptions = rowSortOptions(columns);
  const canAddColumn = resourceColumns.length < MAX_RESOURCE_COLUMNS && addable.length > 0;
  const canAddLevel = resourceSort.length < MAX_RESOURCE_SORT && sortOptions.length > resourceSort.length;

  const setColumns = (next) => onChange({ resourceColumns: next });
  const setSort = (next) => onChange({ resourceSort: next });

  return (
    <section aria-label="Resource rows" className="space-y-3">
      <div>
        <SectionHeading>Resource rows</SectionHeading>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Add resource attributes as columns beside the rows, and choose how the rows are ordered. Viewers
          can also sort the rows by clicking a column header.
        </p>
      </div>

      <div>
        <p className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Extra columns</p>
        {resourceColumns.length === 0 && (
          <p className="text-[11px] text-gray-500 dark:text-gray-400">None — the rows show name, tags &amp; contexts, #, type and description.</p>
        )}
        <ul className="flex flex-wrap gap-1">
          {resourceColumns.map(attribute => (
            <li key={attribute} className="inline-flex items-center gap-1 rounded border border-gray-200 dark:border-gray-600 pl-2 text-xs text-gray-700 dark:text-gray-300">
              {rowKeyLabel(attribute)}
              <button type="button" className={REMOVE} aria-label={`Remove column ${rowKeyLabel(attribute)}`}
                onClick={() => setColumns(resourceColumns.filter(c => c !== attribute))}>×</button>
            </li>
          ))}
        </ul>
        {canAddColumn && (
          <select
            aria-label="Add a column"
            value=""
            onChange={e => e.target.value && setColumns([...resourceColumns, e.target.value])}
            className={`mt-2 max-w-xs ${SELECT}`}
          >
            <option value="">+ Add column…</option>
            {addable.map(o => <option key={o} value={o}>{rowKeyLabel(o)}</option>)}
          </select>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-gray-700 dark:text-gray-300">Order the rows</p>
        {resourceSort.length === 0 && (
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            Default — grouped under the business roles that grant them, the most-held first.
          </p>
        )}
        {resourceSort.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="text-[11px] text-gray-500 dark:text-gray-400 w-12">{i === 0 ? 'Sort by' : 'then by'}</span>
            <select
              aria-label={i === 0 ? 'Sort rows by' : `Then sort rows by (level ${i + 1})`}
              value={r.attribute}
              onChange={e => setSort(updateSortRow(resourceSort, i, { attribute: e.target.value }))}
              className={`flex-1 max-w-xs ${SELECT}`}
            >
              {!sortOptions.includes(r.attribute) && <option value={r.attribute}>{rowKeyLabel(r.attribute)}</option>}
              {sortOptions.map(o => <option key={o} value={o}>{rowKeyLabel(o)}</option>)}
            </select>
            <button type="button" className={SMALL_BUTTON} title="Toggle ascending / descending"
              onClick={() => setSort(updateSortRow(resourceSort, i, { dir: toggleDir(r.dir) }))}>
              {r.dir === 'desc' ? 'Z→A' : 'A→Z'}
            </button>
            <button type="button" className={REMOVE} aria-label={`Remove sort level ${i + 1}`}
              onClick={() => setSort(removeSortRow(resourceSort, i))}>×</button>
          </div>
        ))}
        {canAddLevel && (
          <button type="button" className={LINK} onClick={() => setSort(addSortRow(resourceSort, sortOptions))}>
            {resourceSort.length === 0 ? '+ Sort rows' : '+ Add level'}
          </button>
        )}
      </div>
    </section>
  );
}
