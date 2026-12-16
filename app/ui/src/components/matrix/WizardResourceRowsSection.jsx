// The Matrix wizard's "Resource rows" section (Layout step): extra resource
// columns beside the rows, and the order of the rows.
//
// The columns are picked in the same Columns dialog the list pages use, over
// the same catalog as the Resources page (useResourceColumnCatalog): any
// attribute, extended attribute, the source system, and fields of linked
// objects — Owners › Department, Applications › Accountable › Name.
//
// The subject axis has its own "Group & sort columns" section above; this is
// the same idea for the resource axis. Both are properties of the matrix, saved
// and shared with it. Viewers can still re-sort the rows by clicking a column
// header in the grid.

import ColumnPicker from '@ui/components/ColumnPicker';
import { SectionHeading } from './wizardControls';
import { updateSortRow, removeSortRow, toggleDir, addSortRow } from './sortStepState';
import { MAX_RESOURCE_SORT, rowSortOptions, rowKeyLabel, toggleResourceColumn } from './resourceRowSort';
import { useResourceColumnCatalog } from './useResourceColumnCatalog';

const SELECT = 'border rounded px-2 py-1 text-sm bg-white dark:bg-gray-800 dark:text-gray-200 dark:border-gray-600';
const SMALL_BUTTON = 'px-2 py-1 text-xs rounded border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50';
const REMOVE = 'w-6 h-6 flex items-center justify-center text-gray-500 hover:text-red-600 dark:hover:text-red-400 rounded shrink-0';
const LINK = 'text-[11px] text-blue-600 dark:text-blue-400 hover:underline';

const PICKER_SUBTITLE = 'Pick the resource fields to show beside the rows. Open a linked item (Owners, Members, Applications) to show its name, email, department, and who is accountable for it.';

export default function WizardResourceRowsSection({ resourceColumns = [], resourceSort = [], onChange }) {
  const { catalog, labels } = useResourceColumnCatalog();
  const label = (key) => rowKeyLabel(key, labels);
  const sortOptions = rowSortOptions(resourceColumns);
  const canAddLevel = resourceSort.length < MAX_RESOURCE_SORT && sortOptions.length > resourceSort.length;

  const setColumns = (next) => onChange({ resourceColumns: next });
  const setSort = (next) => onChange({ resourceSort: next });

  return (
    <section aria-label="Resource rows" className="space-y-3">
      <div>
        <SectionHeading>Resource rows</SectionHeading>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Add resource fields as columns beside the rows, and choose how the rows are ordered. Viewers can also
          sort the rows by clicking a column header.
        </p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <p className="text-xs font-medium text-gray-700 dark:text-gray-300">Extra columns</p>
          <ColumnPicker
            catalog={catalog}
            chosenKeys={resourceColumns}
            onToggle={(key) => setColumns(toggleResourceColumn(resourceColumns, key))}
            onReset={() => setColumns([])}
            title="Resource columns"
            subtitle={PICKER_SUBTITLE}
          />
        </div>
        {resourceColumns.length === 0 ? (
          <p className="text-[11px] text-gray-500 dark:text-gray-400">None — the rows show name, tags &amp; contexts, #, type and description.</p>
        ) : (
          <ul className="flex flex-wrap gap-1">
            {resourceColumns.map(key => (
              <li key={key} className="inline-flex items-center gap-1 rounded border border-gray-200 dark:border-gray-600 pl-2 text-xs text-gray-700 dark:text-gray-300">
                {label(key)}
                <button type="button" className={REMOVE} aria-label={`Remove column ${label(key)}`}
                  onClick={() => setColumns(resourceColumns.filter(c => c !== key))}>×</button>
              </li>
            ))}
          </ul>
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
              {!sortOptions.includes(r.attribute) && <option value={r.attribute}>{label(r.attribute)}</option>}
              {sortOptions.map(o => <option key={o} value={o}>{label(o)}</option>)}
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
        <p className="text-[11px] text-gray-500 dark:text-gray-400">
          To sort on another field, add it as a column first.
        </p>
      </div>
    </section>
  );
}
