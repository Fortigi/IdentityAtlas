import AccessPackageRow from './AccessPackageRow';
import TableHeader from '@ui/components/ui/TableHeader';

const SORT_COLUMNS = [
  { key: 'displayName',      label: 'Name' },
  { key: 'assignmentType',   label: 'Type' },
  { key: 'complianceStatus', label: 'Review Status' },
  { key: 'userCount',        label: 'Users', numeric: true },
  { key: 'resourceCount',    label: 'Resources', numeric: true },
];

// This table sets its text at 14px throughout, so its header is the page's
// 14px label rather than the dense small-caps TH_CLS of a data table.
const TH = 'px-3 py-2 font-medium text-text';

// The Business Roles table (header + rows), wrapped in a horizontal scroller.
export default function AccessPackagesTable({
  packages, categories, selected, allOnPageSelected, sortCol, sortDir, busy, isDark,
  onToggleSelectAll, onToggleSort, onToggleSelect, onOpenDetail, onAssignCategoryToOne,
}) {
  return (
    <div className="border border-border rounded-lg overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-surface-raised border-b border-border">
            <th className="w-10 px-3 py-2">
              <input
                type="checkbox"
                aria-label="Select all business roles on this page"
                checked={allOnPageSelected}
                onChange={onToggleSelectAll}
                className="rounded"
              />
            </th>
            {SORT_COLUMNS.map(col => (
              <TableHeader
                key={col.key}
                label={col.label}
                active={sortCol === col.key}
                dir={sortDir}
                onSort={() => onToggleSort(col.key)}
                align={col.numeric ? 'right' : 'left'}
                className={TH}
              />
            ))}
            <TableHeader
              label="Category"
              active={sortCol === 'category'}
              dir={sortDir}
              onSort={() => onToggleSort('category')}
              className={TH}
            />
          </tr>
        </thead>
        <tbody>
          {packages.map(ap => (
            <AccessPackageRow
              key={ap.id}
              ap={ap}
              selected={selected.has(ap.id)}
              categories={categories}
              busy={busy}
              isDark={isDark}
              onToggleSelect={onToggleSelect}
              onOpenDetail={onOpenDetail}
              onAssignCategoryToOne={onAssignCategoryToOne}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
