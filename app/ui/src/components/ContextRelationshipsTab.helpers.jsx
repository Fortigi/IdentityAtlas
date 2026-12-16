// Pure helpers for the members table in ContextRelationshipsTab.jsx: which
// columns a kind of member has, which of them this page of members fills,
// and what the action cell says in edit mode.

const muted = (value) => <span className="text-gray-600 dark:text-gray-400">{value}</span>;
const pill = (value) => (
  <span className="text-xs bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded px-1.5 py-0.5">{value}</span>
);
const count = (n) => <span className="tabular-nums text-gray-700 dark:text-gray-300">{Number(n).toLocaleString('en-US')}</span>;
const status = (enabled) => (
  <span className={`text-xs rounded px-1.5 py-0.5 ${enabled
    ? 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300'
    : 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300'}`}>
    {enabled ? 'Active' : 'Disabled'}
  </span>
);

import EntityLink from '@ui/components/EntityLink';
import HeldTick from './HeldTick';
import { buildColumnCatalog } from './listColumns.helpers';
import { formatValue } from '@ui/utils/formatters';
import RoleTypeCell from '@ui/components/businessRoles/RoleTypeCell';
import ComplianceStatusCell from '@ui/components/accessPackages/ComplianceStatusCell';
import { ThemedTagPills } from '@ui/components/tags/ListTagBar';

// The kind of account in plain words; an unknown type is shown as stored.
const ACCOUNT_TYPE_WORDS = {
  User: 'Member',
  Member: 'Member',
  Guest: 'Guest',
  ServicePrincipal: 'Service account',
  ManagedIdentity: 'Service account',
  ServiceAccount: 'Service account',
  AIAgent: 'AI agent',
  MachineAccount: 'Machine account',
};

export function accountTypeWord(principalType) {
  return ACCOUNT_TYPE_WORDS[principalType] || principalType;
}

// The columns after Name, per kind of member — what the API returns for it
// (MEMBER_COLUMNS in routes/contexts/read.js; a resource also gets holderCount,
// its owner and its business roles from contexts/resourceMemberFacts.js). `value` decides whether a
// row has something to show; `render` draws it; `align: 'right'` for numbers.
// `key` names the column in the reader's Columns choice; an `optional` column
// is off until the reader picks it; `filterKey` is the stored field it shows, so
// the picker does not offer that field a second time as an extra column.
// What the added sources say about a unit's people is the People overview's.
export const MEMBER_TABLE_COLUMNS = {
  Principal: [
    { key: 'email', filterKey: 'email', label: 'Email', value: m => m.email, render: m => muted(m.email) },
    { key: 'jobTitle', filterKey: 'jobTitle', label: 'Job title', value: m => m.jobTitle, render: m => muted(m.jobTitle) },
    { key: 'type', filterKey: 'principalType', label: 'Type', value: m => m.principalType, render: m => pill(accountTypeWord(m.principalType)) },
    { key: 'status', filterKey: 'accountEnabled', label: 'Status', value: m => m.accountEnabled, render: m => status(m.accountEnabled) },
  ],
  Identity: [
    { key: 'email', filterKey: 'email', label: 'Email', value: m => m.email, render: m => muted(m.email) },
    { key: 'jobTitle', filterKey: 'jobTitle', label: 'Job title', value: m => m.jobTitle, render: m => muted(m.jobTitle) },
    { key: 'department', filterKey: 'department', label: 'Department', value: m => m.department, render: m => muted(m.department) },
  ],
  Resource: [
    { key: 'type', filterKey: 'resourceType', label: 'Type', value: m => m.resourceType, render: m => pill(m.resourceType) },
    // Cut to one line, so a long description does not push the role columns away.
    {
      key: 'description', filterKey: 'description', label: 'Description', value: m => m.description,
      render: m => <span title={m.description} className="block max-w-[16rem] truncate text-gray-600 dark:text-gray-400">{m.description}</span>,
    },
    { key: 'status', filterKey: 'enabled', label: 'Status', value: m => m.enabled, render: m => status(m.enabled) },
    // Owner before Users: a left-aligned name next to the right-aligned count
    // ran the two together. A resolved owner links to the account.
    { key: 'owner', label: 'Owner', value: m => m.ownerDisplayName, render: (m, ctx) => ownerCell(m, ctx) },
    // An empty list still shows the column: "in no role" is the answer, not a gap.
    // With roles on the page, visibleMemberColumns swaps this for one column per role.
    { key: 'businessRoles', label: 'Business roles', value: m => m.businessRoles, render: () => muted('—') },
    { key: 'users', label: 'Users', align: 'right', value: m => m.holderCount, render: m => count(m.holderCount) },
  ],
  // A unit whose members are all business roles (a role portfolio) reads like
  // the Business Roles list: the role's type, its last review and its counts,
  // from the API's `businessRole` facts — not the resource type, the enabled
  // flag or the roles a role is in, which say nothing about a role.
  BusinessRole: [
    { key: 'type', label: 'Type', value: m => m.businessRole, render: m => <RoleTypeCell accessModel={m.businessRole.accessModel} /> },
    {
      key: 'description', filterKey: 'description', label: 'Description', value: m => m.description,
      render: m => <span title={m.description} className="block max-w-[16rem] truncate text-gray-600 dark:text-gray-400">{m.description}</span>,
    },
    { key: 'reviewStatus', label: 'Review Status', value: m => m.businessRole, render: m => <span className="text-xs"><ComplianceStatusCell ap={m.businessRole.review} /></span> },
    { key: 'owner', label: 'Owner', value: m => m.ownerDisplayName, render: (m, ctx) => ownerCell(m, ctx) },
    { key: 'users', label: 'Users', align: 'right', value: m => m.businessRole?.userCount, render: m => count(m.businessRole.userCount) },
    { key: 'resources', label: 'Resources', align: 'right', value: m => m.businessRole?.resourceCount, render: m => count(m.businessRole.resourceCount) },
    // Off until the reader picks it: a role that is switched off in its source.
    { key: 'status', filterKey: 'enabled', label: 'Status', optional: true, value: m => m.enabled, render: m => status(m.enabled) },
  ],
  System: [
    { key: 'description', filterKey: 'description', label: 'Description', value: m => m.description, render: m => muted(m.description) },
  ],
};

// The owner's name; a link to the account when it resolved to one and the page
// can open it (not in a read-only view). The row itself opens the resource, so
// the click stops here.
function ownerCell(m, { onOpenDetail } = {}) {
  if (!m.ownerPrincipalId || !onOpenDetail) {
    return <span className="text-gray-700 dark:text-gray-300" title={m.ownerEmail || undefined}>{m.ownerDisplayName}</span>;
  }
  return (
    <button type="button" title={m.ownerEmail || undefined}
      className="text-left text-blue-700 dark:text-blue-300 hover:underline"
      onClick={(e) => { e.stopPropagation(); onOpenDetail('user', m.ownerPrincipalId, m.ownerDisplayName); }}>
      {m.ownerDisplayName}
    </button>
  );
}

const ROLE_LINK = 'text-blue-700 hover:underline dark:text-blue-300';

// A role's column heading: its name, read bottom to top so many roles fit side
// by side, opening the role's page where the reader may.
function roleHeader(role, { onOpenDetail } = {}) {
  return (
    <span title={role.displayName} className="inline-block max-h-56 rotate-180 truncate whitespace-nowrap [writing-mode:vertical-rl]">
      <EntityLink kind="access-package" id={role.id} label={role.displayName} accessible={role.accessible} onOpenDetail={onOpenDetail} className={ROLE_LINK} />
    </span>
  );
}

// A tick where the role contains this resource. On a narrow screen the table
// reads as cards, with no heading above the tick, so the role's name sits beside it.
function roleMark(m, role) {
  if (!m.businessRoles?.some(r => r.id === role.id)) {
    return <span className="sr-only">{m.displayName} is not in {role.displayName}</span>;
  }
  const label = `${m.displayName} is in ${role.displayName}`;
  return (
    <span className="inline-flex items-center gap-1">
      <HeldTick label={label} />
      <span aria-hidden="true" className="text-xs text-gray-700 dark:text-gray-300 sm:hidden">{role.displayName}</span>
    </span>
  );
}

// One column per business role on this page of members, by name.
function roleMatrixColumns(members) {
  const roles = new Map();
  for (const m of members) {
    for (const role of m.businessRoles || []) if (!roles.has(role.id)) roles.set(role.id, role);
  }
  return [...roles.values()]
    .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id.localeCompare(b.id))
    .map(role => ({
      key: `role:${role.id}`,
      label: role.displayName,
      matrix: true,
      header: (ctx) => roleHeader(role, ctx),
      cellClass: (m) => (m.businessRoles?.some(r => r.id === role.id) ? '' : 'hidden sm:table-cell'),
      render: (m) => roleMark(m, role),
    }));
}

const hasValue = (v) => v !== null && v !== undefined && v !== '';

// The columns of this kind that at least one member on the page fills — a
// column empty for every row is left out. A cell empty in a shown column
// renders nothing. Resources in business roles get one column per role after
// the fixed columns; with no role on the page the single column says so. A page
// of nothing but business roles gets the business-role columns instead.
export function memberColumnSet(targetType, members) {
  const allRoles = targetType === 'Resource' && members.length > 0 && members.every(m => m.businessRole);
  return allRoles ? 'BusinessRole' : targetType;
}

// Where the fields and linked items of each kind of member are described — the
// columns endpoint of the matching entity list. A business role is a resource.
export const MEMBER_FIELD_SOURCES = {
  Resource: '/api/resource-columns',
  BusinessRole: '/api/resource-columns',
  Principal: '/api/user-columns-page',
  Identity: '/api/identity-columns',
};

// The tag field each of those lists offers (its tagFilterKey: UsersPage,
// GroupsPage, IdentitiesPage): never an added column, the Tags column shows tags.
const MEMBER_TAG_FIELDS = {
  Resource: '__resourceTag',
  BusinessRole: '__resourceTag',
  Principal: '__userTag',
  Identity: '__identityTag',
};

/**
 * The Columns picker's catalog for a column set: its own columns, in table
 * order, then every field and linked item the entity list offers for that kind
 * of member (`filterFields`, listColumns.helpers filterFieldsFromColumns) that
 * the table does not already show.
 */
export function memberColumnCatalog(set, filterFields = []) {
  const own = MEMBER_TABLE_COLUMNS[set] || [];
  const ownEntries = own.map(c => ({ key: c.key, label: c.label, builtIn: !c.optional }));
  // buildColumnCatalog skips its first column (a list's name link): displayName here.
  // A kind of member without an entity list (System) has no fields to add.
  const fields = MEMBER_FIELD_SOURCES[set] ? filterFields : [];
  const extra = buildColumnCatalog([{ key: 'displayName' }, ...own], fields, MEMBER_TAG_FIELDS[set] ?? null).filter(c => !c.builtIn).map(c => ({ ...c, extra: true }));
  return own.length ? [...ownEntries, ...extra] : [];
}

/** The chosen keys the API must supply (row.columns): everything but the set's own columns. */
export function extraMemberColumnKeys(set, chosenKeys) {
  const own = new Set((MEMBER_TABLE_COLUMNS[set] || []).map(c => c.key));
  return (chosenKeys || []).filter(k => !own.has(k));
}

/** The columns a set shows before the reader changes anything. */
export function defaultMemberColumnKeys(set) {
  return (MEMBER_TABLE_COLUMNS[set] || []).filter(c => !c.optional).map(c => c.key);
}

/**
 * The reader's choice for a set out of the stored choices ({ [set]: keys }),
 * or the set's defaults where nothing (valid) is stored.
 */
export function chosenMemberColumnKeys(stored, set) {
  const keys = stored && typeof stored === 'object' ? stored[set] : null;
  return Array.isArray(keys) ? keys : defaultMemberColumnKeys(set);
}

// A picked field or linked item, from row.columns[<key>] as the entity lists show it.
const extraColumn = (c) => ({ key: c.key, sortKey: c.key, label: c.label, render: m => muted(formatValue(m.columns?.[c.key])) });

// A member's tags, as pills, as on the list pages. The API sends them (and sorts
// on them, sortKey 'tags') for accounts, resources and persons, not to a
// context owner; the column shows when the members carry them, always, last
// before the role matrix, and is not one the Columns dialog offers.
const TAGS_COLUMN = { key: 'tags', sortKey: 'tags', label: 'Tags', render: m => <ThemedTagPills tags={m.tags} /> };

// `chosenKeys`: the columns the reader picked (null = the set's defaults).
// Hiding Business roles also hides the role matrix that stands in for it.
// `catalog` (memberColumnCatalog) labels the picked extra fields, which follow
// the set's own columns in catalog order; a picked field shows even where no
// member on the page has a value, so the reader sees it was added. `sortKey`:
// what the members API sorts the column on (a stored field or the added
// column's key); a column worked out per member (owner, counts, roles) has none.
export function visibleMemberColumns(targetType, members, chosenKeys = null, catalog = []) {
  const set = memberColumnSet(targetType, members);
  const chosen = new Set(chosenKeys ?? defaultMemberColumnKeys(set));
  const fixed = (MEMBER_TABLE_COLUMNS[set] || [])
    .filter(c => chosen.has(c.key))
    .filter(c => members.some(m => hasValue(c.value(m))))
    .map(c => ({ key: c.key, sortKey: c.filterKey, label: c.label, align: c.align, render: (m, ctx) => (hasValue(c.value(m)) ? c.render(m, ctx) : null) }));
  const extra = catalog.filter(c => c.extra && chosen.has(c.key)).map(extraColumn);
  const roles = set === 'Resource' && chosen.has('businessRoles') ? roleMatrixColumns(members) : [];
  const tags = members.some(m => Array.isArray(m.tags)) ? [TAGS_COLUMN] : [];
  return roles.length ? [...fixed.filter(c => c.key !== 'businessRoles'), ...extra, ...tags, ...roles] : [...fixed, ...extra, ...tags];
}

// The action cell of a member row in edit mode (which only a context created
// here has, so every removal lasts):
//   remove   the member can be taken out
//   note     not from this list — shown with sub-units included, where the row
//            may belong to a sub-unit
export function memberRowAction(includeDescendants) {
  if (includeDescendants) {
    return { kind: 'note', text: '—', title: 'Turn off "Include sub-units" to remove members' };
  }
  return { kind: 'remove' };
}
