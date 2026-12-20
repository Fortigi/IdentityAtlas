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
import { SORT_COLUMNS } from './openMatrixListModel';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import TableHeader from '@ui/components/ui/TableHeader';
import { TH_CLS as TH, TD_CLS as TD } from '@ui/components/ui/tableStyles';

const CHECKBOX = 'h-3.5 w-3.5 rounded border-border accent-primary';

function NameCell({ row, onOpen }) {
  return (
    <td className={`${TD} max-w-[40ch]`}>
      <button
        type="button"
        onClick={() => onOpen(row)}
        title={row.description || row.name}
        className="max-w-full truncate text-left text-sm font-medium text-info hover:underline"
      >
        {row.name}
      </button>
      {row.isDefault && <Badge className="ml-2">org default</Badge>}
      {row.shared && (
        <span className="block text-2xs text-info">{sharedWithLabel(row.recipientCount)}</span>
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
      <span title={detail} className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-2xs font-medium ${healthBadgeClass(row)}`}>
        {healthLabel(row)}
      </span>
      {hasProblem(row) && (
        <span className="mt-0.5 block text-2xs text-text-muted">{detail}</span>
      )}
    </td>
  );
}

function MatrixRow({ row, selected, onToggle, onOpen, onDelete }) {
  return (
    <tr className="hover:bg-surface-raised">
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
        <Button variant="danger" size="sm" onClick={() => onDelete(row)} ariaLabel={`Delete ${row.name}`}>Delete</Button>
      </td>
    </tr>
  );
}

export default function SavedMatrixTable({ rows, sort, onSort, selectedIds, onToggle, onToggleAll, onOpen, onDelete }) {
  const allSelected = rows.length > 0 && rows.every(row => selectedIds.has(row.id));
  return (
    <div className="overflow-x-auto rounded border border-border">
      <table aria-label="Saved matrices" className="w-full border-collapse">
        <thead className="bg-surface-raised">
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
              <TableHeader
                key={key}
                label={SORT_COLUMNS[key].label}
                active={sort.key === key}
                dir={sort.dir}
                onSort={() => onSort(key)}
                className={TH}
              />
            ))}
            <th scope="col" className={TH}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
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
