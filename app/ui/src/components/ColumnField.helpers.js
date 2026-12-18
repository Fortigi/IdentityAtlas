// Pure helpers for ColumnField and the two report column pickers built on it
// (the Entitlement Pivot report's lookup fields, the custom report builder).
// Every picker shares ColumnPicker's catalog shape:
//   { key, label, builtIn, group?, groupKey?, itemLabel? }
// so a field of a linked item sits one click deeper, under its group.

/** The chosen keys as chips, in the order chosen; an unknown key shows as itself. */
export function chosenChips(catalog, chosenKeys, knownLabels = {}) {
  const byKey = new Map((catalog || []).map(c => [c.key, c]));
  return (chosenKeys || []).map(key => ({
    key,
    label: byKey.get(key)?.label || knownLabels[key] || key,
  }));
}

/**
 * Lookup options (`/api/lookups/<source>`: value / label / group / itemLabel)
 * as a picker catalog. An option without a group is a field of the row itself.
 */
export function catalogFromLookup(options) {
  return (options || []).map(o => (o.group
    ? { key: o.value, label: o.label, builtIn: false, group: o.group, groupKey: o.group, itemLabel: o.itemLabel || o.label }
    : { key: o.value, label: o.label, builtIn: false }));
}

const DISCOVERED_GROUP = 'Attributes from your data';

/**
 * The custom report builder's columns as a picker catalog: the entity's own
 * fields first, then its discovered attributes as one group, then one group per
 * relation with every field of the related record ("Manager › Department").
 * A column a relation group holds is not also listed flat. Comparison columns
 * only exist once the report compares something.
 */
export function specColumnCatalog(entity, hasCompare) {
  const linked = [];
  for (const g of entity?.linkedColumns || []) {
    for (const c of g.columns) {
      linked.push({
        key: c.key, label: `${g.label} › ${c.label}`, builtIn: false,
        group: g.label, groupKey: `rel:${g.relation}`, itemLabel: c.label,
      });
    }
  }
  const inGroup = new Set(linked.map(c => c.key));
  const own = [];
  const discovered = [];
  for (const c of entity?.columns || []) {
    if (inGroup.has(c.key) || (c.key.startsWith('compare.') && !hasCompare)) continue;
    if (c.discovered) {
      discovered.push({ key: c.key, label: c.label, builtIn: false, group: DISCOVERED_GROUP, groupKey: 'discovered', itemLabel: c.label });
    } else {
      own.push({ key: c.key, label: c.label, builtIn: false });
    }
  }
  return [...own, ...discovered, ...linked];
}

/**
 * What the custom report can be counted per besides its own fields: per
 * relation, the related record's fields the API marks `groupable` ("Count per
 * Owners › Department"). `many` says a record can hold several values, and is
 * then counted once for each different one.
 * @returns {{ relation, label, many, fields: {name,label}[] }[]}
 */
export function relatedGroupables(entity) {
  return (entity?.linkedColumns || [])
    .map(g => ({
      relation: g.relation,
      label: g.label,
      many: g.cardinality === 'many',
      fields: g.columns.filter(c => c.groupable).map(c => ({ name: c.key, label: c.label })),
    }))
    .filter(g => g.fields.length > 0);
}
