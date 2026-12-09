// Which columns an entity list page (EntityListPage) can show, and which it
// shows now.
//
// Two sources feed the picker:
//   * the page's own table columns (`tableColumns`) — rendered by the page,
//     sortable server-side. The first one is the entity-name link and is
//     always shown, so it is not offered.
//   * every field the filter bar offers (`filterFields`) — the API returns
//     their values under `row.columns[<key>]` when asked via ?columns=
//     (app/api/src/lib/listColumns.js).
//
// A filter field the table already shows (same key, or the column's
// `filterKey` — e.g. the Last sign-in column is filtered as `__lastSignIn`)
// and the tag field (the Tags column is always there) are not offered twice.

/** The full ordered list of columns the user can pick from. */
export function buildColumnCatalog(tableColumns, filterFields, tagFilterKey) {
  const covered = new Set([tagFilterKey]);
  for (const c of tableColumns) {
    covered.add(c.key);
    if (c.filterKey) covered.add(c.filterKey);
  }
  const builtIn = tableColumns.slice(1).map(c => ({ ...c, builtIn: true }));
  const extra = (filterFields || [])
    .filter(f => !covered.has(f.key))
    .map(f => ({ key: f.key, label: f.label, builtIn: false }));
  return [...builtIn, ...extra];
}

/** The keys a page shows before the user changes anything. */
export function defaultColumnKeys(tableColumns) {
  return tableColumns.slice(1).map(c => c.key);
}

/** The catalog entries to render, in catalog order. */
export function visibleColumns(catalog, chosenKeys) {
  const chosen = new Set(chosenKeys);
  return catalog.filter(c => chosen.has(c.key));
}

/**
 * The chosen keys the API must supply (everything but the page's own
 * columns). Kept even while the filter fields are still loading, so the first
 * list fetch already carries them.
 */
export function extraColumnKeys(chosenKeys, tableColumns) {
  const own = new Set(tableColumns.map(c => c.key));
  return chosenKeys.filter(k => !own.has(k));
}

/** Toggle one key in a chosen-keys list. */
export function toggleColumnKey(chosenKeys, key) {
  return chosenKeys.includes(key) ? chosenKeys.filter(k => k !== key) : [...chosenKeys, key];
}
