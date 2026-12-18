import DeletedBadge from '@ui/components/DeletedBadge';
import { formatValue } from '@ui/utils/formatters';
import { TagPills } from '@ui/components/tags/ListTagBar';

// One business role row in the Business Roles table. Row click toggles the
// checkbox; cells that carry their own controls stop propagation. After the
// name come the shown `columns`: the page's own render themselves, an added
// one shows the value the API sent under ap.columns. The tags come last, always.
export default function AccessPackageRow({ ap, columns, ctx, selected, onToggleSelect, onOpenDetail }) {
  return (
    <tr
      className={`border-b border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer ${
        selected ? 'bg-blue-50 dark:bg-blue-900/30' : ''
      }`}
      onClick={() => onToggleSelect(ap.id)}
    >
      <td className="px-3 py-2 text-center" onClick={e => e.stopPropagation()}>
        <input
          type="checkbox"
          aria-label={`Select ${ap.displayName || ap.name || ap.id}`}
          checked={selected}
          onChange={() => onToggleSelect(ap.id)}
          className="rounded"
        />
      </td>
      <td className="px-3 py-2 font-medium" onClick={e => e.stopPropagation()}>
        <button
          onClick={() => onOpenDetail?.('access-package', ap.id, ap.displayName)}
          className="text-blue-600 hover:text-blue-800 hover:underline text-left"
        >
          {ap.displayName}
        </button>
        {ap.deletedAt && <DeletedBadge at={ap.deletedAt} label="Deleted in source" className="ml-2" />}
      </td>
      {columns.map(col => (col.renderCell
        ? col.renderCell(ap, ctx)
        : <td key={col.key} className="px-3 py-2 text-xs text-gray-600 dark:text-gray-400">{formatValue(ap.columns?.[col.key])}</td>
      ))}
      <td className="px-3 py-2"><TagPills tags={ap.tags} isDark={ctx.isDark} /></td>
    </tr>
  );
}
