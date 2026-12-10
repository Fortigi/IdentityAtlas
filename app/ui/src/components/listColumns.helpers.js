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
// For a linked group that only drops its count: the Identities page's Accounts
// column IS the count of `rel.accounts`, but the accounts' names, types and
// other fields are still offered.

/**
 * The full ordered list of columns the user can pick from.
 *
 * A reference field that carries `fields` (the API sends them for a relation
 * to an account — Owners, Members, Manager) becomes a GROUP: its count plus
 * one entry per field of the linked account ("Owners › Department"). Grouped
 * entries carry `group` (the relation's label), `groupKey` and `itemLabel`
 * (the label inside the group), so the picker can show them one click deeper.
 */
export function buildColumnCatalog(tableColumns, filterFields, tagFilterKey) {
  const covered = new Set([tagFilterKey]);
  for (const c of tableColumns) {
    covered.add(c.key);
    if (c.filterKey) covered.add(c.filterKey);
  }
  const builtIn = tableColumns.slice(1).map(c => ({ ...c, builtIn: true }));
  const extra = [];
  for (const f of filterFields || []) {
    if (!f.fields?.length) {
      if (covered.has(f.key)) continue;
      extra.push({ key: f.key, label: f.label, builtIn: false });
      continue;
    }
    const group = { group: f.label, groupKey: f.key, builtIn: false };
    if (!covered.has(f.key)) extra.push({ ...group, key: f.key, label: `${f.label} (count)`, itemLabel: 'Count' });
    for (const lf of f.fields) {
      extra.push({ ...group, key: lf.key, label: `${f.label} › ${lf.label}`, itemLabel: lf.label });
    }
  }
  return [...builtIn, ...extra];
}

/**
 * What the picker lists for a find text and an opened group.
 *   - a find text: every entry whose full label matches, flat, so "department"
 *     finds Department AND Owners › Department without knowing the tree;
 *   - inside a group: that group's entries, by their label within the group;
 *   - otherwise: the ungrouped entries, then one row per group to open.
 * Returns { rows: [{key,label,builtIn}], groups: [{key,label,chosen}] }.
 */
export function pickerView(catalog, chosenKeys, openGroup, find) {
  const q = (find || '').trim().toLowerCase();
  const row = (c, label) => ({ key: c.key, label, builtIn: c.builtIn });
  if (q) {
    return { rows: catalog.filter(c => c.label.toLowerCase().includes(q)).map(c => row(c, c.label)), groups: [] };
  }
  if (openGroup) {
    return { rows: catalog.filter(c => c.groupKey === openGroup).map(c => row(c, c.itemLabel)), groups: [] };
  }
  const chosen = new Set(chosenKeys);
  const groups = [];
  for (const c of catalog) {
    if (!c.groupKey) continue;
    let g = groups.find(x => x.key === c.groupKey);
    if (!g) { g = { key: c.groupKey, label: c.group, chosen: 0 }; groups.push(g); }
    if (chosen.has(c.key)) g.chosen += 1;
  }
  return { rows: catalog.filter(c => !c.groupKey).map(c => row(c, c.label)), groups };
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
