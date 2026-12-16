// Turns a GET /api/search answer into the sections the Home page shows, and
// says what opening each result does. Pure, so every result kind is testable
// without a mounted page.
//
// An action is one of:
//   { kind: 'detail', type, id, name }      open a detail tab
//   { kind: 'list', entityType, page, preset }  open a list page searched/filtered
//   { kind: 'matrix', row }                  open a saved matrix
//   { kind: 'page', page }                   open a page

import { friendlyLabel } from '@ui/utils/formatters';

// Field names an attribute-value hit can carry, as people say them.
const FIELD_WORDS = {
  department: 'department',
  jobTitle: 'job title',
  companyName: 'company',
  officeLocation: 'office',
  city: 'city',
  country: 'country',
};

const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// "Found on: phone, employee number" — the attributes that matched, so a hit on
// a phone number doesn't look random.
export function matchedLine(matchedOn) {
  if (!matchedOn?.length) return null;
  return `Found on ${matchedOn.slice(0, 3).map(f => friendlyLabel(f.split('.').pop()).toLowerCase()).join(', ')}`;
}

const joinMeta = (...parts) => parts.filter(Boolean).join(' · ');

// "N people where department is Finance" → the list page, filtered.
function valueRows(values, { one, many, entityType, page }) {
  return (values || []).map(v => ({
    key: `${entityType}:${v.field}:${v.value}`,
    label: `${plural(v.count, one, many)} where ${FIELD_WORDS[v.field] || friendlyLabel(v.field).toLowerCase()} is ${v.value}`,
    meta: 'attribute',
    action: { kind: 'list', entityType, page, preset: { filters: [{ field: v.field, value: v.value }] } },
  }));
}

const detail = (type, row) => ({ kind: 'detail', type, id: row.id, name: row.displayName });

// Per group: how a result row reads and what opening it does. `showAll` opens the
// matching list page with the same search, when there is one.
const GROUPS = [
  {
    key: 'people', label: 'People',
    values: { from: 'peopleValues', one: 'person', many: 'people', entityType: 'identity', page: 'identities' },
    row: r => ({ meta: joinMeta(r.jobTitle, r.department), action: detail('identity', r) }),
    showAll: { entityType: 'identity', page: 'identities' },
  },
  {
    key: 'accounts', label: 'Accounts',
    values: { from: 'accountValues', one: 'account', many: 'accounts', entityType: 'user', page: 'principals' },
    row: r => ({ meta: joinMeta(r.principalType, r.systemName), action: detail('user', r) }),
    showAll: { entityType: 'user', page: 'principals' },
  },
  {
    key: 'resources', label: 'Resources',
    row: r => ({ meta: joinMeta(friendlyLabel(r.resourceType || 'Resource'), r.systemName), action: detail('resource', r) }),
    showAll: { entityType: 'resource', page: 'resources' },
  },
  {
    key: 'businessRoles', label: 'Business roles',
    row: r => ({ meta: joinMeta('Business role', r.systemName), action: detail('access-package', r) }),
  },
  {
    key: 'contexts', label: 'Contexts',
    row: r => ({ meta: joinMeta(friendlyLabel(r.contextType || 'Context'), r.targetType), action: detail('context', r) }),
  },
  {
    key: 'tags', label: 'Tags',
    row: r => ({ meta: joinMeta('Tag', r.targetType), action: detail('context', r) }),
  },
  {
    key: 'matrices', label: 'Saved matrices',
    row: r => ({ meta: 'Matrix', action: { kind: 'matrix', row: { id: r.id, filter: r.filter } } }),
  },
  {
    key: 'reports', label: 'Reports',
    row: r => ({ meta: 'Report', action: { kind: 'detail', type: 'report', id: r.id, name: r.displayName } }),
  },
  {
    key: 'systems', label: 'Systems',
    row: r => ({ meta: r.systemType, action: { kind: 'page', page: 'systems' } }),
  },
];

function resultRows(group, items) {
  return items.map(r => {
    const { meta, action } = group.row(r);
    return { key: `${group.key}:${r.id}`, label: r.displayName, meta, matched: matchedLine(r.matchedOn), action };
  });
}

function showAllAction(group, data, q) {
  const found = data[group.key];
  if (!group.showAll || !found || found.total <= found.items.length) return null;
  return {
    label: `Show all ${found.total.toLocaleString('en-US')}`,
    action: { kind: 'list', ...group.showAll, preset: { search: q, extendedSearch: true } },
  };
}

// [{ key, label, rows: [{ key, label, meta, matched, action }], more }] —
// only the sections that found something, in a fixed order.
export function searchSections(data) {
  if (!data) return [];
  const sections = [];
  for (const group of GROUPS) {
    const values = group.values ? valueRows(data[group.values.from], group.values) : [];
    const rows = [...values, ...resultRows(group, data[group.key]?.items || [])];
    if (rows.length) sections.push({ key: group.key, label: group.label, rows, more: showAllAction(group, data, data.q) });
  }
  return sections;
}

// Everything the answer found, for the screen-reader status line.
export function resultCount(data) {
  if (!data) return 0;
  return GROUPS.reduce((n, g) => n + (data[g.key]?.total || 0), 0);
}

// Run an action with the page's handlers. `preset` writes the list state first.
export function openAction(action, { onNavigate, onOpenDetail, onOpenMatrix, presetList }) {
  if (action.kind === 'detail') return onOpenDetail?.(action.type, action.id, action.name);
  if (action.kind === 'matrix') return onOpenMatrix?.(action.row);
  if (action.kind === 'list') presetList(action.entityType, action.preset);
  return onNavigate?.(action.page);
}
