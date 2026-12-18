import ComplianceStatusCell from './ComplianceStatusCell';
import RowCategorySelect from './RowCategorySelect';
import RoleTypeCell from '@ui/components/businessRoles/RoleTypeCell';

// The Business roles table's own columns, in the shape the shared column picker
// takes (components/listColumns.helpers.js): the first one, the name, is always
// shown; the others can be hidden, and any field the API offers for business
// roles (/api/access-package-columns) can be added after them.
//
// `sortKey` is the API's sortCol; `renderCell(ap, ctx)` renders the <td>, with
// ctx carrying what the category select needs.
export const BUSINESS_ROLE_TABLE_COLUMNS = [
  { key: 'displayName', label: 'Name', sortKey: 'displayName' },
  {
    key: 'assignmentType', label: 'Type', sortKey: 'assignmentType',
    renderCell: (ap) => <td key="assignmentType" className="px-3 py-2"><RoleTypeCell accessModel={ap.accessModel} /></td>,
  },
  {
    key: 'complianceStatus', label: 'Review Status', sortKey: 'complianceStatus',
    renderCell: (ap) => <td key="complianceStatus" className="px-3 py-2 text-xs"><ComplianceStatusCell ap={ap} /></td>,
  },
  {
    key: 'userCount', label: 'Users', sortKey: 'userCount', numeric: true,
    renderCell: (ap) => <td key="userCount" className={NUMBER_TD} data-testid="role-users">{ap.userCount ?? 0}</td>,
  },
  {
    key: 'resourceCount', label: 'Resources', sortKey: 'resourceCount', numeric: true,
    renderCell: (ap) => <td key="resourceCount" className={NUMBER_TD} data-testid="role-resources">{ap.resourceCount ?? 0}</td>,
  },
  {
    key: 'category', label: 'Category', sortKey: 'category',
    renderCell: (ap, ctx) => (
      <td key="category" className="px-3 py-2" onClick={e => e.stopPropagation()}>
        <RowCategorySelect
          ap={ap}
          categories={ctx.categories}
          busy={ctx.busy}
          isDark={ctx.isDark}
          onAssignCategoryToOne={ctx.onAssignCategoryToOne}
        />
      </td>
    ),
  },
];

const NUMBER_TD = 'px-3 py-2 text-right tabular-nums text-gray-700 dark:text-gray-300';
