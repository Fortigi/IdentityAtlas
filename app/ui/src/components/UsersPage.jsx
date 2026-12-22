import { useMemo, useState, useEffect } from 'react';
import EntityListPage from './EntityListPage';
import DeletedBadge from './DeletedBadge';
import { formatDateOnly } from '@ui/utils/formatters';
import { MAX_COMPARE, compareRouteId } from './compare/entityCompare.helpers';
import { principalTypeTabs } from '@ui/utils/principalTypeRegistry';
import Button from './ui/Button';

const FIELD_LABELS = {
  department: 'Department',
  jobTitle: 'Job Title',
  companyName: 'Company',
  accountEnabled: 'Enabled',
  officeLocation: 'Office',
  city: 'City',
  state: 'State',
  country: 'Country',
  usageLocation: 'Usage Location',
  employeeType: 'Employee Type',
  userType: 'User Type',
  onPremisesSyncEnabled: 'On-Prem Sync',
  mail: 'Mail',
  __userTag: 'User Tag',
  __system: 'System',
  __lastSignIn: 'Last Sign-in',
};

const TABLE_COLUMNS = [
  { key: 'displayName',       label: 'Display Name' },
  { key: 'userPrincipalName', label: 'UPN', filterKey: 'email',
    renderCell: (u) => <td className="px-3 py-2 text-text-muted text-xs">{u.userPrincipalName}</td> },
  { key: 'department',        label: 'Department',
    renderCell: (u) => <td className="px-3 py-2 text-text-muted">{u.department || ''}</td> },
  { key: 'jobTitle',          label: 'Job Title',
    renderCell: (u) => <td className="px-3 py-2 text-text-muted">{u.jobTitle || ''}</td> },
  // Never signed in is an em-dash, not a blank cell: "no value" and "we did
  // not load one" must not look the same. The measurement moment sits in the
  // title, because a sign-in date without it can be read as weeks staler than
  // it is.
  { key: 'lastSignIn',        label: 'Last Sign-in', filterKey: '__lastSignIn',
    renderCell: (u) => (
      <td className="px-3 py-2 text-text-muted whitespace-nowrap"
        title={u.lastSignInMeasuredAt ? `Measured on ${formatDateOnly(u.lastSignInMeasuredAt)}` : undefined}>
        {u.lastSignIn ? formatDateOnly(u.lastSignIn) : '—'}
      </td>
    ) },
];

// Sub-tabs for principalType. The Principals table is a universal identity
// store, so the "Users" page now lists more than just humans — splitting it
// by type keeps each view manageable when SP/MI/AIAgent sync is enabled.
//
// Built from the principal-types vocabulary (#1887), so a new type arrives with
// its entry instead of needing a line here; a type that no built-in crawler
// emits opts out with `tab: false` rather than showing an always-empty tab.
const PRINCIPAL_TYPE_TABS = principalTypeTabs();

// Read/write the active sub-tab from the URL hash (?type=User on the users
// route). This keeps deep links working across reload, matching the pattern
// the Admin page uses for its own sub-tabs.
function readTypeFromHash() {
  const hash = window.location.hash.replace('#', '');
  const q = hash.indexOf('?');
  const params = new URLSearchParams(q >= 0 ? hash.substring(q + 1) : '');
  const t = params.get('type');
  return t && PRINCIPAL_TYPE_TABS.some(tab => tab.key === t) ? t : 'all';
}

function writeTypeToHash(tab) {
  const hash = window.location.hash.replace('#', '');
  const q = hash.indexOf('?');
  const page = q >= 0 ? hash.substring(0, q) : hash;
  const params = new URLSearchParams(q >= 0 ? hash.substring(q + 1) : '');
  if (tab === 'all') params.delete('type'); else params.set('type', tab);
  const qs = params.toString();
  window.history.replaceState(null, '', `#${page}${qs ? '?' + qs : ''}`);
}

// Compare 2–3 selected principals side by side (the #compare tab).
export function CompareSelectedButton({ ids, onOpenDetail }) {
  const ok = ids.length >= 2 && ids.length <= MAX_COMPARE;
  return (
    <Button size="action" disabled={!ok}
      onClick={() => onOpenDetail?.('compare', compareRouteId(ids))}
      title={ok ? 'Show the selected users side by side' : `Select 2 or ${MAX_COMPARE} to compare`}>
      Compare
    </Button>
  );
}

export default function UsersPage({ onOpenDetail }) {
  const [activeTypeTab, setActiveTypeTab] = useState(readTypeFromHash);
  useEffect(() => { writeTypeToHash(activeTypeTab); }, [activeTypeTab]);

  // Memoised so useEntityPage's filtersObj memo isn't busted every render.
  const baseFilters = useMemo(
    () => (activeTypeTab === 'all' ? null : { principalType: activeTypeTab }),
    [activeTypeTab],
  );

  // Hide `principalType` from Filters when a specific sub-tab is active —
  // the tab is the authoritative selector, so two controls for the same value
  // would be confusing.
  const customizeFilterFields = useMemo(
    () => activeTypeTab === 'all'
      ? null
      : (fields) => fields.filter(f => f.key !== 'principalType'),
    [activeTypeTab],
  );

  const subTabBar = (
    <div className="border-b border-border mb-4">
      <nav className="flex gap-1 -mb-px">
        {PRINCIPAL_TYPE_TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTypeTab(tab.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTypeTab === tab.key
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:text-text hover:border-border'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </div>
  );

  return (
    <EntityListPage
      title="Principals (Users)"
      entityType="user"
      listEndpoint="/api/users"
      columnsEndpoint="/api/user-columns-page"
      tagFilterKey="__userTag"
      tableColumns={TABLE_COLUMNS}
      fieldLabels={FIELD_LABELS}
      renderEntityCell={(u, openDetail) => (
        <td className="px-3 py-2 font-medium text-primary hover:text-primary-hover cursor-pointer"
          onClick={() => openDetail?.('user', u.id, u.displayName)}>
          {u.displayName}{u.deletedAt && <> <DeletedBadge at={u.deletedAt} /></>}
        </td>
      )}
      searchPlaceholder="Search by name or UPN..."
      showIncludeDeleted
      subTabBar={subTabBar}
      baseFilters={baseFilters}
      customizeFilterFields={customizeFilterFields}
      onOpenDetail={onOpenDetail}
      renderSelectionActions={(ids) => <CompareSelectedButton ids={ids} onOpenDetail={onOpenDetail} />}
    />
  );
}
