// The canonical matrix-filter shape, plus the normaliser every entry point runs
// an incoming filter through.
//
// A matrix filter reaches the wizard from four places, and only one of them is
// guaranteed to be complete:
//   1. the wizard's own Apply (complete)
//   2. a saved matrix (`SavedMatrixFilters`) — may predate a field, or be
//      seeded with just the fields the seeder cared about (the demo dataset
//      seeds rowType/orientation/subject/resource and nothing else)
//   3. the `#matrix?filter=…` URL — hand-edited or shared from an older build
//   4. the org-wide default matrix, applied without opening the wizard
//
// The wizard's steps read those fields directly (`sortAttributes.length`,
// `subject.include`, …), so a filter missing one crashed the whole page instead
// of rendering the step. Normalising here — once, where a filter enters wizard
// state — means every step can assume the full shape.

export const DEFAULT_SORT = [{ attribute: 'department', dir: 'asc' }];

// Caps on the resource (row) axis layout — the API's parseFilter applies the
// same caps: columns = MAX_LIST_COLUMNS (app/api/src/lib/listColumns.js), the
// list pages' Columns cap; sort levels = app/api/src/matrix/resourceAttributes.js.
export const MAX_RESOURCE_COLUMNS = 30;
export const MAX_RESOURCE_SORT = 3;

export const EMPTY_FILTER = {
  rowType: 'principal',
  // 'rows-as-resources' — resources on the row axis, subjects on the column
  //                      axis (current default, good when many resources +
  //                      few subjects, since vertical scroll is easier).
  // 'rows-as-subjects'  — subjects on the row axis, resources on the column
  //                      axis (rotated, good when few resources + many
  //                      subjects).
  orientation: 'rows-as-resources',
  subject:  { include: [], exclude: [] },
  resource: { include: [], exclude: [] },
  // Show business roles / access packages as resource rows. Off by default —
  // they are governance intent and already appear as the business-role columns,
  // so showing them as rows too lists the same role on both axes. A property of
  // the matrix (saved and shared with it), not of the viewer.
  includeBusinessRoles: false,
  // Also fold in access inherited from higher scopes (Owner on a subscription ⇒
  // Indirect on everything beneath it), computed on demand by the API. Off by
  // default; a property of the matrix, saved with it — so it must survive being
  // adjusted, which it did not while the normaliser dropped it (#1202).
  includeInheritedAccess: false,
  // Widen the resource axis along group grants: also the groups that give
  // access to the filtered resources (and the groups nested in them), and/or
  // what the filtered groups give access to. Off by default; a property of the
  // matrix, saved with it.
  includeGrantingGroups: false,
  includeGrantedResources: false,
  // Roll-up: aggregate the subject (column) axis by this attribute. null = off.
  rollup: null,
  // What the roll-up shows (only when rollup is set):
  //   'resources-and-roles' — resources as rows + business-role count columns (default)
  //   'resources-only'      — resources as rows, no business-role columns
  //   'roles-only'          — business roles as rows (resource filter is skipped)
  rollupContent: 'resources-and-roles',
  // How each roll-up cell is shown: 'count' (absolute, default) or 'percent'
  // (share of the in-scope subjects in that group who hold it).
  rollupMetric: 'count',
  // EXPERIMENTAL — aggregate by a Context tree (Manager Hierarchy) instead of an
  // attribute. 'attribute' uses `rollup`; 'context' uses rollupContextId (the
  // starting node) and rollupPath (the drill path from root to current focus).
  rollupKind: 'attribute',
  rollupContextId: null,
  rollupPath: [],
  // Expanded nodes in the Manager-Hierarchy layered view (dynamic drill-down).
  rollupExpanded: [],
  // Folded tuple keys in the layered attribute view (default none = all chosen
  // attributes shown as header rows; fold collapses a group).
  rollupCollapsed: [],
  // How many attribute levels the layered fold shows at once. null = all of
  // them. The grid corner's fold/unfold controls move this one level at a time,
  // which folds or unfolds EVERY group together — rollupCollapsed can only say
  // "this one group stops here".
  rollupLevel: null,
  // Set automatically for an oversized attribute fold: serve it as a layered,
  // server-aggregated view instead of a flat per-subject grid.
  foldAttributes: false,
  // Subject-axis sort order — 1..6 attributes, applied client-side. Default
  // groups columns by department.
  sortAttributes: DEFAULT_SORT,
  // Sort the columns by a Manager-Hierarchy context tree instead of attributes.
  // { contextId } or null (attribute sort).
  sortHierarchy: null,
  // Whether the matrix opens with its top-level groups folded into count
  // columns. 'auto' folds only when the matrix is large (keeps load fast);
  // true/false force it.
  foldOnLoad: 'auto',
  // Show the scope-statistics panel (totals, the governed split and, on expand,
  // trends & breakdown) above the matrix. Off by default — it is reporting
  // tooling, not part of reading the grid, and the strip above the matrix stays
  // one line without it. A property of the matrix (saved and shared with it),
  // not of the viewer, so a saved matrix opens the way it was stored.
  showTrends: false,
  // Resource (row) axis: extra resource fields shown as columns beside the rows
  // (any field the Resources page's Columns dialog offers, linked objects
  // included — rel.owners.department), and the order of the rows —
  // [{ attribute, dir }], 1–3 levels; empty = the business-role staircase.
  resourceColumns: [],
  resourceSort: [],
};

// Per-field readers, so the normaliser below stays a flat list of fields
// instead of a wall of nested ternaries.

// One of `allowed`, else the first entry (the default).
const oneOf = (value, allowed) => (allowed.includes(value) ? value : allowed[0]);
// A non-empty string, else null.
const text = (value) => (typeof value === 'string' && value ? value : null);
// An array, deep-copied so wizard edits can't mutate the caller's filter.
const list = (value) => (Array.isArray(value) ? structuredClone(value) : []);
// A whole number of visible fold levels (1..6), else null = "show all levels".
// Anything else — 0, a negative, a fraction, a numeric string, NaN — means no
// cap rather than an error, so a hand-edited or older filter opens at full depth
// instead of collapsing to a single column.
const level = (value) => (Number.isInteger(value) && value >= 1 ? Math.min(value, 6) : null);

// One condition block (subject / resource): both sides always present, always
// arrays, always copied.
function normalizeBlock(block) {
  return { include: list(block?.include), exclude: list(block?.exclude) };
}

// 1–6 sort levels; an empty or missing list falls back to the default sort.
function normalizeSort(value) {
  const rows = Array.isArray(value) && value.length ? value.slice(0, 6) : DEFAULT_SORT;
  return structuredClone(rows);
}

// Manager-Hierarchy sort: { contextId } or null (= sort by attributes).
function normalizeHierarchy(value) {
  return typeof value?.contextId === 'string' ? { ...value } : null;
}

// Any partial / legacy / hand-edited filter → the full shape above. Unknown or
// wrongly-typed values fall back to their default rather than being carried
// through, so a step never has to defend against them.
export function normalizeMatrixFilter(f) {
  const src = f && typeof f === 'object' ? f : EMPTY_FILTER;
  return {
    rowType:     oneOf(src.rowType, ['principal', 'identity']),
    orientation: oneOf(src.orientation, ['rows-as-resources', 'rows-as-subjects']),
    subject:  normalizeBlock(src.subject),
    resource: normalizeBlock(src.resource),
    // Strict `=== true`, matching the API's parseFilter: the flag is sent back
    // to the server, and coercing a stray truthy value here would tick the box
    // while the rows stayed hidden.
    includeBusinessRoles: src.includeBusinessRoles === true,
    // Strict for the same reason: the API reads only a real `true`.
    includeInheritedAccess: src.includeInheritedAccess === true,
    includeGrantingGroups: src.includeGrantingGroups === true,
    includeGrantedResources: src.includeGrantedResources === true,
    rollup: text(src.rollup),
    rollupContent: oneOf(src.rollupContent, ['resources-and-roles', 'resources-only', 'roles-only']),
    rollupMetric: oneOf(src.rollupMetric, ['count', 'percent']),
    rollupKind: oneOf(src.rollupKind, ['attribute', 'context']),
    rollupContextId: text(src.rollupContextId),
    rollupPath: list(src.rollupPath),
    // View state (drill-down / fold) of the matrix being adjusted — preserved so
    // reopening the wizard doesn't collapse what the analyst expanded.
    rollupExpanded: list(src.rollupExpanded),
    rollupCollapsed: list(src.rollupCollapsed),
    rollupLevel: level(src.rollupLevel),
    foldAttributes: !!src.foldAttributes,
    sortAttributes: normalizeSort(src.sortAttributes),
    sortHierarchy: normalizeHierarchy(src.sortHierarchy),
    foldOnLoad: oneOf(src.foldOnLoad, ['auto', true, false]),
    // Strict `=== true`, like includeBusinessRoles: an absent or stray value
    // leaves the panel off rather than half-enabling it.
    showTrends: src.showTrends === true,
    resourceColumns: list(src.resourceColumns).filter(c => typeof c === 'string' && c).slice(0, MAX_RESOURCE_COLUMNS),
    resourceSort: list(src.resourceSort).filter(s => typeof s?.attribute === 'string' && s.attribute).slice(0, MAX_RESOURCE_SORT),
  };
}

// ─── Matrix identity ────────────────────────────────────────────────────────
//
// "Is this the matrix I saved?" — asked by the summary bar to label the applied
// matrix with its saved name. Two things must NOT count as a different matrix:
//
//   * missing fields. The applied filter is always the full shape; a stored one
//     may predate a field or only carry what its writer cared about (the demo
//     seed writes four keys). Comparing raw JSON made a matrix stop matching
//     the saved row it came from the moment it was adjusted — so opening the
//     wizard and applying without changing anything made the demo default read
//     as unsaved.
//   * view state. Which groups are folded and how far the analyst has drilled
//     is where they are IN the matrix, not which matrix it is; the wizard
//     rewrites those keys on every apply.
const VIEW_STATE_KEYS = ['rollupExpanded', 'rollupCollapsed', 'rollupLevel', 'rollupPath', 'foldAttributes'];

// Stable key order, so two semantically-equal filters built along different
// paths (the wizard vs. a JSONB round-trip out of the database) compare equal.
// Arrays keep their order — reordering conditions is a real change.
function canonical(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map(canonical).join(',') + ']';
  return '{' + Object.keys(obj).sort()
    .map(k => JSON.stringify(k) + ':' + canonical(obj[k])).join(',') + '}';
}

// Comparable identity of a matrix filter: equal fingerprints = the same matrix.
export function matrixFilterFingerprint(filter) {
  if (!filter || typeof filter !== 'object') return null;
  const normalized = normalizeMatrixFilter(filter);
  for (const key of VIEW_STATE_KEYS) delete normalized[key];
  return canonical(normalized);
}

// ─── A matrix scoped to one context ─────────────────────────────────────────
//
// The `#matrix?filter=…` link that opens the matrix filtered on a context (and
// its sub-contexts), spelled the way App.jsx's buildMatrixHash writes it. The
// context lands on the side its members live on: a resource or system context
// filters the resources, an identity or account context the subjects — and an
// identity context switches the rows to identities, the only subjects it can
// filter. App.jsx reads the filter from the URL when the page loads, so the
// link is meant to open in a new tab.
const contextCondition = ctx => ({ kind: 'context', contextId: ctx.id, includeChildren: true });
const holdsResources = ctx => ctx.targetType === 'Resource' || ctx.targetType === 'System';
const matrixHref = filter => `#matrix?${new URLSearchParams({ filter: JSON.stringify(filter) })}`;

// The filter behind "View in matrix" on a context: a context of resources or
// systems filters the resources, an identity or account context the subjects.
function contextMatrixFilter(ctx) {
  const cond = contextCondition(ctx);
  const onResources = holdsResources(ctx);
  return {
    rowType: ctx.targetType === 'Identity' ? 'identity' : 'principal',
    subject: { include: onResources ? [] : [cond], exclude: [] },
    resource: { include: onResources ? [cond] : [], exclude: [] },
  };
}

export function matrixHrefForContext(ctx) {
  return matrixHref(contextMatrixFilter(ctx));
}

// Columns bounded by one context-of-resources condition, every holder a row.
const resourceAxisFilter = cond => ({
  rowType: 'principal',
  orientation: 'rows-as-subjects',
  subject: { include: [], exclude: [] },
  resource: { include: [cond], exclude: [] },
});

// The matrix an application's owner reads: the context's resources (and its
// sub-contexts') as COLUMNS, every account holding any of them as a row. The
// subjects are left unfiltered — the grid only lists subjects with a cell in
// the scoped resources, so "everyone who holds one of them" is what the rows
// are. The rotated view has no department fold (RotatedMatrixView.jsx), so a
// large application opens as a long list until it gets one.
export function matrixHrefForResourceContext(ctx) {
  return matrixHref(resourceAxisFilter(contextCondition(ctx)));
}

// The filter a unit's page opens the matrix with: an application or resource
// unit by its resources, a unit of accounts or people by its members.
export function unitMatrixFilter(ctx) {
  return holdsResources(ctx) ? resourceAxisFilter(contextCondition(ctx)) : contextMatrixFilter(ctx);
}

export function matrixHrefForUnit(ctx) {
  return matrixHref(unitMatrixFilter(ctx));
}

// The matrix a context owner opens from their context's page is EXACTLY the
// one an analyst opens from it (unitMatrixFilter): the same rows, the same
// views — the business-role band, governed cells and the groups a role
// contains are drawn by the ordinary matrix (MatrixView), which a rotated
// one-off grid did not do. With all sub-contexts: an owner answers for
// everything below theirs. The API refuses any wider filter from an owner
// (app/api/src/auth/ownerAccess/matrixFilter.js).
export const teamMatrixFilter = unitMatrixFilter;

// The org-unit roll-up of a unit's matrix: the unit's sub-units (at any depth)
// as collapsible column groups above the people, rooted at the unit itself —
// the "Sort by Manager Hierarchy" an analyst picks, on this unit's own tree.
// Only for a unit of accounts or people (the roll-up groups the people axis);
// any other context's filter comes back unchanged.
export function withUnitHierarchy(filter, ctx) {
  if (holdsResources(ctx)) return filter;
  return { ...filter, sortHierarchy: { contextId: ctx.id } };
}
