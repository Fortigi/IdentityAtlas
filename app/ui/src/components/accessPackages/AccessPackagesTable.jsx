import AccessPackageRow from './AccessPackageRow';
import TableHeader from '@ui/components/ui/TableHeader';

// This table sets its text at 14px throughout, so its header is the page's
// 14px label rather than the dense small-caps TH_CLS of a data table.
const TH = 'px-3 py-2 font-medium text-text';

// The Business Roles table (header + rows), wrapped in a horizontal scroller.
// `columns` are the shown columns after the name (useBusinessRoleColumns): the
// page's own ones sort; an added one shows a value the API sent under
// row.columns and keeps a minimum width, so a label such as
// "Role portfolios › Accountable › Name" does not stack word by word. Tags
// close every row, always, as on the other list pages, and sort by the role's
// tag names (sortCol=tags).
export default function AccessPackagesTable({
  packages, columns, selected, allOnPageSelected, sortCol, sortDir, isDark,
  onToggleSelectAll, onToggleSort, onToggleSelect, onOpenDetail,
}) {
  const ctx = { isDark };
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
            <TableHeader
              label="Name"
              active={sortCol === 'displayName'}
              dir={sortDir}
              onSort={() => onToggleSort('displayName')}
              className={TH}
            />
            {columns.map(col => (col.builtIn && col.sortKey
              ? (
                <TableHeader
                  key={col.key}
                  label={col.label}
                  active={sortCol === col.sortKey}
                  dir={sortDir}
                  onSort={() => onToggleSort(col.sortKey)}
                  align={col.numeric ? 'right' : 'left'}
                  className={TH}
                />
              )
              : <th key={col.key} scope="col" className={`${TH} text-left${col.builtIn ? '' : ' min-w-32'}`}>{col.label}</th>
            ))}
            <TableHeader label="Tags" active={sortCol === 'tags'} dir={sortDir} onSort={() => onToggleSort('tags')} className={TH} />
          </tr>
        </thead>
        <tbody>
          {packages.map(ap => (
            <AccessPackageRow
              key={ap.id}
              ap={ap}
              columns={columns}
              ctx={ctx}
              selected={selected.has(ap.id)}
              onToggleSelect={onToggleSelect}
              onOpenDetail={onOpenDetail}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
