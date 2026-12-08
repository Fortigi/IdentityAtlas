// The saved matrices as a table: who made each one and when, who last changed
// it, and the means to remove the ones nobody needs any more.
//
// It replaced a plain list of names. That was enough for a handful; a
// deployment with a hundred of them needs to sort by age and by maker to see
// what can go, and to delete several at once.

import { formatDateOnly, formatRelativeTime } from '@ui/utils/formatters';
import { sharedWithLabel } from './shareState';
import { lastChangedLine, lastOpenedLine, openCountLine } from './matrixHistoryText';
import { healthBadgeClass, healthDetail, healthLabel, hasProblem } from './matrixHealthText';
import { SORT_COLUMNS, ariaSortOf } from './openMatrixListModel';

const TH = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-400';
const TD = 'px-3 py-2 align-top text-xs text-gray-700 dark:text-gray-300';
const CHECKBOX = 'h-3.5 w-3.5 rounded border-gray-300 dark:border-gray-600 dark:bg-gray-700';

function SortHeader({ columnKey, sort, onSort }) {
  const active = sort.key === columnKey;
  return (
    <th scope="col" aria-sort={ariaSortOf(sort, columnKey)} className={TH}>
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-900 dark:hover:text-gray-100"
      >
        {SORT_COLUMNS[columnKey].label}
        <span aria-hidden="true" className="w-2">{active ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
      </button>
    </th>
  );
}

function NameCell({ row, onOpen }) {
  return (
    <td className={`${TD} max-w-[40ch]`}>
      <button
        type="button"
        onClick={() => onOpen(row)}
        title={row.description || row.name}
        className="max-w-full truncate text-left text-sm font-medium text-blue-700 hover:underline dark:text-blue-300"
      >
        {row.name}
      </button>
      {row.isDefault && (
        <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-300">org default</span>
      )}
      {row.shared && (
        <span className="block text-[11px] text-blue-700 dark:text-blue-300">{sharedWithLabel(row.recipientCount)}</span>
      )}
    </td>
  );
}

// Whether the matrix still works. The badge is the answer; for a matrix with a
// problem the reason is spelled out under it, because that is what the analyst
// came for. For the rest it waits in the tooltip.
function StatusCell({ row }) {
  const detail = healthDetail(row, formatRelativeTime(row.health?.checkedAt));
  return (
    <td className={`${TD} max-w-[34ch]`}>
      <span title={detail} className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${healthBadgeClass(row)}`}>
        {healthLabel(row)}
      </span>
      {hasProblem(row) && (
        <span className="mt-0.5 block text-[11px] text-gray-600 dark:text-gray-400">{detail}</span>
      )}
    </td>
  );
}

function MatrixRow({ row, selected, onToggle, onOpen, onDelete }) {
  return (
    <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
      <td className={`${TD} w-8`}>
        <input
          type="checkbox"
          className={CHECKBOX}
          checked={selected}
          onChange={() => onToggle(row.id)}
          aria-label={`Select ${row.name}`}
        />
      </td>
      <NameCell row={row} onOpen={onOpen} />
      <StatusCell row={row} />
      {/* A matrix saved before saves were attributed has no maker on record:
          say so rather than leave a hole that reads like a rendering fault. */}
      <td className={TD}>{row.createdBy || 'Unknown'}</td>
      <td className={`${TD} whitespace-nowrap`}>{formatDateOnly(row.createdAt)}</td>
      {/* Who last moved this matrix, not just when: a matrix that stopped
          producing rows is somebody's change, and that somebody is who to ask. */}
      <td className={TD}>{lastChangedLine(row, formatRelativeTime(row.updatedAt))}</td>
      {/* Whether anybody still looks at it: the question a clean-up starts from. */}
      <td className={TD} title={openCountLine(row) || undefined}>{lastOpenedLine(row, formatRelativeTime(row.lastOpenedAt))}</td>
      <td className={`${TD} w-px whitespace-nowrap text-right`}>
        <button
          type="button"
          onClick={() => onDelete(row)}
          aria-label={`Delete ${row.name}`}
          className="text-[11px] text-gray-600 hover:text-red-700 dark:text-gray-400 dark:hover:text-red-300"
        >
          Delete
        </button>
      </td>
    </tr>
  );
}

export default function SavedMatrixTable({ rows, sort, onSort, selectedIds, onToggle, onToggleAll, onOpen, onDelete }) {
  const allSelected = rows.length > 0 && rows.every(row => selectedIds.has(row.id));
  return (
    <div className="overflow-x-auto rounded border border-gray-200 dark:border-gray-700">
      <table aria-label="Saved matrices" className="w-full border-collapse">
        <thead className="bg-gray-50 dark:bg-gray-700/50">
          <tr>
            <th scope="col" className={`${TH} w-8`}>
              <input
                type="checkbox"
                className={CHECKBOX}
                checked={allSelected}
                onChange={() => onToggleAll(!allSelected)}
                aria-label="Select all listed matrices"
              />
            </th>
            {Object.keys(SORT_COLUMNS).map(key => (
              <SortHeader key={key} columnKey={key} sort={sort} onSort={onSort} />
            ))}
            <th scope="col" className={TH}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
          {rows.map(row => (
            <MatrixRow
              key={row.id}
              row={row}
              selected={selectedIds.has(row.id)}
              onToggle={onToggle}
              onOpen={onOpen}
              onDelete={onDelete}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
