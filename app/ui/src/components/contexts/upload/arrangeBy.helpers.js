// "Arrange the units by" and "Show on each unit" in the upload wizard, pure.
//
// mapping.levels: [{ column, groups: { value: groupName } | null }], outermost
// first. Each level puts a unit under a group named after its value in that
// column, or the group that value is renamed to ("Closed" → "Finished"). The
// API (app/api/src/contexts/upload/levels.js) builds the groups; the analysis
// says how many levels and details it accepts (analysis.limits).
//
// mapping.factColumns: the columns shown in the header of each unit's page.

/** The columns a level can use: values the file repeats, not the name, key, parent or a member column. */
export function levelCandidates(analysis, mapping) {
  const taken = new Set([mapping.nameColumn, mapping.keyColumn, mapping.parentColumn,
    ...mapping.memberColumns.map(m => m.column), ...(mapping.levels ?? []).map(l => l.column)]);
  return analysis.columns.filter(c => Array.isArray(c.values) && c.values.length > 0 && !taken.has(c.header)).map(c => c.header);
}

export const canAddLevel = (analysis, mapping) =>
  (mapping.levels ?? []).length < (analysis.limits?.levels ?? 0) && levelCandidates(analysis, mapping).length > 0;

/** Add a level on the first column that can take one. */
export function addLevel(analysis, mapping) {
  if (!canAddLevel(analysis, mapping)) return mapping;
  return { ...mapping, levels: [...(mapping.levels ?? []), { column: levelCandidates(analysis, mapping)[0], groups: null }] };
}

export function removeLevel(mapping, index) {
  return { ...mapping, levels: mapping.levels.filter((_, i) => i !== index) };
}

/** Another column for a level: its renames were for the old column's values, so they go. */
export function setLevelColumn(mapping, index, column) {
  return { ...mapping, levels: mapping.levels.map((l, i) => (i === index ? { column, groups: null } : l)) };
}

/** Rename one value's group; a blank name, or the value itself, keeps the value as its group. */
export function renameGroup(mapping, index, value, group) {
  return {
    ...mapping,
    levels: mapping.levels.map((l, i) => {
      if (i !== index) return l;
      const groups = { ...l.groups };
      const name = group.trim();
      if (name && name !== value) groups[value] = name;
      else delete groups[value];
      return { ...l, groups: Object.keys(groups).length ? groups : null };
    }),
  };
}

/** One level's values with their row counts, the group each goes to, and its rename ('' when none). */
export function levelValues(analysis, level) {
  const column = analysis.columns.find(c => c.header === level.column);
  return (column?.values ?? []).map(v => ({ ...v, group: level.groups?.[v.value] ?? v.value, renamed: level.groups?.[v.value] ?? '' }));
}

/** The groups one level makes, with the rows in each, in the order first reached: "Active 40 · Finished 20". */
export function groupSummary(rows) {
  const counts = new Map();
  for (const r of rows) counts.set(r.group, (counts.get(r.group) ?? 0) + r.count);
  return [...counts].map(([group, count]) => `${group} ${count}`).join(' · ');
}

/** The columns that can be shown on each unit: any the roles and members do not take. */
export function factCandidates(analysis, mapping) {
  const taken = new Set([mapping.nameColumn, mapping.keyColumn, mapping.ownerColumn, mapping.responsibleColumn,
    mapping.parentColumn, ...mapping.memberColumns.map(m => m.column)]);
  return analysis.columns.map(c => c.header).filter(h => !taken.has(h));
}

/** Tick or untick a detail; a ticked one is kept as an attribute, and no more than the limit. */
export function toggleFact(analysis, mapping, column) {
  const facts = mapping.factColumns ?? [];
  if (facts.includes(column)) return { ...mapping, factColumns: facts.filter(c => c !== column) };
  if (facts.length >= (analysis.limits?.facts ?? 0)) return mapping;
  const attributes = mapping.attributeColumns.includes(column) ? mapping.attributeColumns : [...mapping.attributeColumns, column];
  return { ...mapping, factColumns: [...facts, column], attributeColumns: attributes };
}

/**
 * The preview's line about the groups: each outermost group with the units under
 * it, at any depth — "Active 12 · Finished 48". Null without groups.
 */
export function groupsLine(groups) {
  if (!Array.isArray(groups) || groups.length === 0) return null;
  const byKey = new Map(groups.map(g => [g.key, g]));
  const topOf = (g) => (g.parentKey && byKey.has(g.parentKey) ? topOf(byKey.get(g.parentKey)) : g);
  const totals = new Map();
  for (const g of groups) {
    const top = topOf(g);
    totals.set(top.name, (totals.get(top.name) ?? 0) + g.units);
  }
  return `${groups.length} groups — ${[...totals].map(([name, n]) => `${name} ${n}`).join(' · ')}`;
}
