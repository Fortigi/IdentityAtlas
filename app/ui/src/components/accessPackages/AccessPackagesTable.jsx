import AccessPackageRow from './AccessPackageRow';
import SortableHeader from '@ui/components/SortableHeader';

const TH = 'px-3 py-2 font-medium text-gray-700 dark:text-gray-300';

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
    <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-gray-50 dark:bg-gray-700 border-b border-gray-200 dark:border-gray-700">
            <th className="w-10 px-3 py-2">
              <input
                type="checkbox"
                aria-label="Select all business roles on this page"
                checked={allOnPageSelected}
                onChange={onToggleSelectAll}
                className="rounded"
              />
            </th>
            <SortableHeader
              label="Name"
              active={sortCol === 'displayName'}
              dir={sortDir}
              onSort={() => onToggleSort('displayName')}
              className={TH}
            />
            {columns.map(col => (col.builtIn && col.sortKey
              ? (
                <SortableHeader
                  key={col.key}
                  label={col.label}
                  active={sortCol === col.sortKey}
                  dir={sortDir}
                  onSort={() => onToggleSort(col.sortKey)}
                  align={col.numeric ? 'right' : 'left'}
                  className={TH}
                />
              )
              : <th key={col.key} scope="col" className={`${TH} text-left${col.builtIn ? '' : ' min-w-[8rem]'}`}>{col.label}</th>
            ))}
            <SortableHeader label="Tags" active={sortCol === 'tags'} dir={sortDir} onSort={() => onToggleSort('tags')} className={TH} />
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
