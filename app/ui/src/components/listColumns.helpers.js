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
 * to an account, person or context — Owners, Members, Manager, Applications)
 * becomes a GROUP: its count plus one entry per field of the linked object
 * ("Owners › Department"). Grouped entries carry `group` (the relation's
 * label), `groupKey` and `itemLabel` (the label inside the group), so the
 * picker can show them one click deeper.
 *
 * A field one step further (the API marks it with `via` / `viaKey` — the
 * Accountable of an application, the manager of an owner) goes in a SUB-GROUP
 * of its relation: `groupKey` is the sub-group, `parentGroupKey` /
 * `parentGroup` the relation and `subGroup` its label inside the relation —
 * "Applications › Accountable › Name".
 */
export function buildColumnCatalog(tableColumns, filterFields, tagFilterKey) {
  const covered = new Set([tagFilterKey]);
  for (const c of tableColumns) {
    covered.add(c.key);
    if (c.filterKey) covered.add(c.filterKey);
  }
  const builtIn = tableColumns.slice(1).map(c => ({ ...c, builtIn: true }));
  const extra = (filterFields || []).flatMap(f => filterFieldEntries(f, covered));
  return [...builtIn, ...extra];
}

// The catalog entries one filter field adds: a plain field is one entry
// (unless a table column already shows it); a relation is a group holding its
// count (unless shown already) and one entry per linked field.
function filterFieldEntries(f, covered) {
  if (!f.fields?.length) {
    return covered.has(f.key) ? [] : [{ key: f.key, label: f.label, builtIn: false }];
  }
  const group = { group: f.label, groupKey: f.key, builtIn: false };
  const count = covered.has(f.key) ? [] : [{ ...group, key: f.key, label: `${f.label} (count)`, itemLabel: 'Count' }];
  return [...count, ...f.fields.map(lf => linkedFieldEntry(f, lf, group))];
}

// One linked field of relation `f`: in the relation's own group, or, when it
// is reached through a further hop (`viaKey`), in that hop's sub-group.
function linkedFieldEntry(f, lf, group) {
  if (!lf.viaKey) {
    return { ...group, key: lf.key, label: `${f.label} › ${lf.label}`, itemLabel: lf.label };
  }
  return {
    group: `${f.label} › ${lf.via}`, groupKey: `${f.key}.${lf.viaKey}`, builtIn: false,
    parentGroup: f.label, parentGroupKey: f.key, subGroup: lf.via,
    key: lf.key, label: `${f.label} › ${lf.via} › ${lf.label}`, itemLabel: lf.label,
  };
}

/**
 * What the picker lists for a find text and an opened group.
 *   - a find text: every entry whose full label matches, flat, so "department"
 *     finds Department AND Owners › Department without knowing the tree;
 *   - inside a group: that group's entries, by their label within the group,
 *     then one row per sub-group to open (Applications › Accountable);
 *   - otherwise: the ungrouped entries, then one row per group to open.
 * A group's `chosen` counts its sub-groups' shown columns too.
 * Returns { rows: [{key,label,builtIn}], groups: [{key,label,chosen}],
 * trail: [{key,label}] } — trail is the way down to the open group, for the
 * picker's breadcrumb.
 */
export function pickerView(catalog, chosenKeys, openGroup, find) {
  const q = (find || '').trim().toLowerCase();
  const row = (c, label) => ({ key: c.key, label, builtIn: c.builtIn });
  if (q) {
    return { rows: catalog.filter(c => c.label.toLowerCase().includes(q)).map(c => row(c, c.label)), groups: [], trail: [] };
  }
  const chosen = new Set(chosenKeys);
  const groups = [];
  const count = (key, label, c) => {
    let g = groups.find(x => x.key === key);
    if (!g) { g = { key, label, chosen: 0 }; groups.push(g); }
    if (chosen.has(c.key)) g.chosen += 1;
  };
  if (openGroup) {
    for (const c of catalog) if (c.parentGroupKey === openGroup) count(c.groupKey, c.subGroup, c);
    return {
      rows: catalog.filter(c => c.groupKey === openGroup).map(c => row(c, c.itemLabel)),
      groups,
      trail: trailTo(catalog, openGroup),
    };
  }
  for (const c of catalog) {
    if (c.parentGroupKey) count(c.parentGroupKey, c.parentGroup, c);
    else if (c.groupKey) count(c.groupKey, c.group, c);
  }
  return { rows: catalog.filter(c => !c.groupKey).map(c => row(c, c.label)), groups, trail: [] };
}

// The groups from the top down to `groupKey`: [relation] or [relation, sub-group].
function trailTo(catalog, groupKey) {
  const sub = catalog.find(c => c.groupKey === groupKey && c.parentGroupKey);
  if (sub) return [{ key: sub.parentGroupKey, label: sub.parentGroup }, { key: groupKey, label: sub.subGroup }];
  const top = catalog.find(c => c.groupKey === groupKey || c.parentGroupKey === groupKey);
  if (!top) return [];
  return [{ key: groupKey, label: top.groupKey === groupKey ? top.group : top.parentGroup }];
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

/**
 * The filter fields (and so the pickable extra columns) a columns endpoint
 * describes (/api/resource-columns, /api/user-columns-page, /api/identity-columns).
 * Reference-field (relationship) columns arrive with an API-supplied `label`
 * and a `rel.` key, and otherwise look exactly like a normal column (a
 * `values` picklist). Keys that start with `ext.` are extended-attribute
 * fields — the prefix is stripped and the label tagged "(ext)". Real columns
 * fall through to a humanised label.
 *
 * The same `label` channel also carries the display name of an Entra
 * directory-extension attribute (#872), so `ext.extension_<appId>_sfTeamID`
 * reads "sfTeamID" while the filter still sends the full stored key. Only
 * relabelled keys get one, which is why `ext.userType` still reads
 * "User Type (ext)".
 */
export function filterFieldsFromColumns(availableColumns, fieldLabels = {}) {
  const humanize = (s) => s.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()).trim();
  return (availableColumns || [])
    .filter(col => col.values && col.values.length >= 1 && col.values.length <= 500)
    .map(col => {
      if (col.label) {
        // A reference field may carry the linked account's fields (rel.owners.department …).
        return col.fields ? { key: col.column, label: col.label, fields: col.fields } : { key: col.column, label: col.label };
      }
      if (fieldLabels[col.column]) return { key: col.column, label: fieldLabels[col.column] };
      if (col.column.startsWith('ext.')) return { key: col.column, label: `${humanize(col.column.slice(4))} (ext)` };
      return { key: col.column, label: humanize(col.column) };
    });
}

/** Toggle one key in a chosen-keys list. */
export function toggleColumnKey(chosenKeys, key) {
  return chosenKeys.includes(key) ? chosenKeys.filter(k => k !== key) : [...chosenKeys, key];
}
