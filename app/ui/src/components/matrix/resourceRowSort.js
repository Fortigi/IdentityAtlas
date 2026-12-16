// Resource-row (row axis) ordering and extra columns for the matrix.
//
// The wizard's Layout step stores two lists on the filter:
//   resourceColumns — extra resource attributes shown as columns beside the rows
//   resourceSort    — [{ attribute, dir }] the rows are ordered by (empty = the
//                     business-role staircase default)
// and the grid's column headers sort the rows on one key with a click.
//
// A sort key is either one of the BUILT-IN keys below, read off the row the
// matrix already builds, or any resource attribute (real column or `ext.<key>`),
// whose value arrives in the `resourceAttributes` sidecar of /api/matrix/data.
//
// Ordering reuses the subject axis' comparator (sortUsers.js), so both axes
// agree on what "sorted" means: empty values last in either direction, numbers
// compared as numbers, ties broken on the display name.

import { attributeLabel, friendlyLabel } from '@ui/utils/formatters';
import { makeUserComparator } from './sortUsers';

import { MAX_RESOURCE_COLUMNS } from '@ui/utils/matrixFilter';

export { MAX_RESOURCE_COLUMNS, MAX_RESOURCE_SORT } from '@ui/utils/matrixFilter';

// Built-in keys: what each one is called and how it reads off a row (`read`).
// `desc` marks a key whose first click should put the biggest value on top.
// Any other key is a resource attribute, read from the sidecar.
export const ROW_SORT_KEYS = [
  { key: 'displayName',  label: 'Resource name',   read: g => g.displayName },
  { key: 'contexts',     label: 'Tags & contexts', read: g => contextsSortValue(g.contexts) },
  { key: 'systemName',   label: 'System',          read: g => g.systemName },
  { key: 'memberCount',  label: '# members',       read: g => g.memberCount, desc: true },
  { key: 'resourceType', label: 'Type',            read: g => g.groupType },
  { key: 'description',  label: 'Description',     read: g => g.description },
];
const BUILT_IN = new Map(ROW_SORT_KEYS.map(k => [k.key, k]));

export const isBuiltInRowKey = (key) => BUILT_IN.has(key);

// A row's contexts as one sortable string: its tags first (the column a person
// reads as "the tags"), then every other context, each group alphabetical. A
// row without tags but with, say, a department context still sorts on that
// rather than falling to the bottom.
export function contextsSortValue(contexts) {
  const names = (list) => list.map(c => c?.displayName).filter(Boolean).sort((a, b) => a.localeCompare(b));
  const all = Array.isArray(contexts) ? contexts : [];
  const tags = names(all.filter(c => c?.contextType === 'Tag'));
  const others = names(all.filter(c => c?.contextType !== 'Tag'));
  return [...tags, ...others].join(', ');
}

// One attribute's value from the row's `resourceAttributes` sidecar entry.
function sidecarValue(group, attribute) {
  const values = group.attributes;
  return values && Object.hasOwn(values, attribute) ? values[attribute] : undefined;
}

// The value a row sorts on for `attribute`, always a string ('' = empty). Reads
// only — the attribute name never becomes a property that is written.
export function rowSortValue(group, attribute) {
  if (!group) return '';
  const read = BUILT_IN.get(attribute)?.read;
  const v = read ? read(group) : sidecarValue(group, attribute);
  return v == null ? '' : String(v);
}

// Rows in `sort` order; the input order when there is no sort. Never mutates.
export function sortResourceRows(groups, sort) {
  const list = Array.isArray(groups) ? groups : [];
  if (!Array.isArray(sort) || !sort.length) return list;
  const cmp = makeUserComparator(sort);
  return list
    .map(group => ({ group, displayName: group.displayName, sortKeys: sort.map(s => rowSortValue(group, s.attribute)) }))
    .sort(cmp)
    .map(x => x.group);
}

// A header click: the same key flips direction, another key starts a one-level
// sort in that key's natural first direction.
export function toggleRowSort(sort, key) {
  const current = Array.isArray(sort) && sort.length === 1 && sort[0].attribute === key ? sort[0] : null;
  if (current) return [{ attribute: key, dir: current.dir === 'asc' ? 'desc' : 'asc' }];
  return [{ attribute: key, dir: BUILT_IN.get(key)?.desc ? 'desc' : 'asc' }];
}

// The direction a header shows: only when the rows are sorted on that key first.
export function rowSortDir(sort, key) {
  return Array.isArray(sort) && sort[0]?.attribute === key ? sort[0].dir : null;
}

// The `resourceAttributes` sidecar → Map<UPPERCASE resourceId, values>, keyed
// the way the other per-resource sidecars are (ids arrive in mixed case).
export function buildResourceAttributeMap(entries) {
  const map = new Map();
  for (const entry of entries || []) {
    if (typeof entry?.resourceId !== 'string' || !entry.values || typeof entry.values !== 'object') continue;
    map.set(entry.resourceId.toUpperCase(), entry.values);
  }
  return map;
}

export function attributesFor(map, resourceId) {
  return map?.get(String(resourceId ?? '').toUpperCase()) ?? null;
}

// The value shown in an extra column cell.
export function attributeCellText(group, attribute) {
  const v = group ? sidecarValue(group, attribute) : undefined;
  if (v === true) return 'Yes';
  if (v === false) return 'No';
  return v == null ? '' : String(v);
}

// What the rows can be sorted on: the built-in keys, then the extra columns
// chosen for this matrix. To sort on another field, show it as a column first.
export function rowSortOptions(resourceColumns) {
  const extra = (resourceColumns || []).filter(k => !BUILT_IN.has(k));
  return [...ROW_SORT_KEYS.map(k => k.key), ...extra];
}

// What a sort key or extra column is called: a built-in key's own name, else
// the label the Columns catalog gives it ("Owners › Department"), else the
// attribute's display label (never its raw ext.<key>, #872).
export function rowKeyLabel(key, labels) {
  return BUILT_IN.get(key)?.label
    ?? labels?.get?.(key)
    ?? (attributeLabel(key) || friendlyLabel(String(key).replace(/^ext\./, '')));
}

// The extra columns as the grid and the export draw them: [{ key, label }].
export function extraColumnDefs(resourceColumns, labels) {
  return (resourceColumns || []).map(key => ({ key, label: rowKeyLabel(key, labels) }));
}

// Does this matrix need the column catalog (for labels)? Only when it shows an
// extra column or sorts on something that is not a built-in key.
export function needsColumnCatalog(filter) {
  return (filter?.resourceColumns || []).length > 0
    || (filter?.resourceSort || []).some(s => !BUILT_IN.has(s?.attribute));
}

// A column checked in the dialog is added at the end; unchecked, it goes. The
// list is capped like the list pages' columns.
export function toggleResourceColumn(columns, key) {
  if (columns.includes(key)) return columns.filter(c => c !== key);
  return columns.length < MAX_RESOURCE_COLUMNS ? [...columns, key] : columns;
}
