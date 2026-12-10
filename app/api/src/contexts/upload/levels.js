// Context upload — arrange the units of a list by columns ("Status", then
// "Owning department"), pure.
//
// mapping.levels: [{ column, groups }] — at most MAX_LEVELS, outermost first.
// Each level puts a unit under a group unit named after the unit's value in that
// column, or the group that value is renamed to (groups: { value: groupName },
// "Closed" → "Finished"). An empty cell goes to "No <column>". The values are
// read from the unit's first row, like its name and attributes.
//
// Only units at the top of the list's own hierarchy are arranged: a unit with a
// parent in the list stays under its parent. The group units are units like any
// other — a context in every tree of the list — keyed by their path
// ("__level__:Finished › Platform"), so a re-import finds them again and a unit
// that moves group keeps its own id. A group no unit is in any more is not in the
// file: the apply removes it (it is derived, there is nothing to keep). A group
// carries the column it groups by in extendedAttributes.groupedBy: that is how
// its page knows it is a grouping, not a unit with members of its own.

export const MAX_LEVELS = 3;
export const LEVEL_PREFIX = '__level__:';
const SEP = ' › ';

/** Is this key a group unit's? */
export const isLevelKey = (key) => typeof key === 'string' && key.startsWith(LEVEL_PREFIX);

/** The group a raw cell value goes to on one level. */
export function groupOf(level, raw) {
  const value = String(raw ?? '').trim();
  if (!value) return `No ${level.column}`;
  const renamed = level.groups?.[value];
  return typeof renamed === 'string' && renamed.trim() ? renamed.trim() : value;
}

/** The unit's groups, outermost first, from one row of the file. */
export const levelPathOf = (row, levels) => levels.map(l => groupOf(l, row?.[l.column]));

const levelUnit = (path, firstRow, column) => ({
  key: LEVEL_PREFIX + path.join(SEP),
  name: path[path.length - 1],
  owner: null, responsibles: [], attributes: { groupedBy: column }, members: {}, roleNames: {},
  holders: { Accountable: [], Responsible: [] },
  parentKey: path.length > 1 ? LEVEL_PREFIX + path.slice(0, -1).join(SEP) : null,
  level: true,
  firstRow,
});

/**
 * The group units the levels need, and every top-level unit moved under its
 * innermost group. Mutates the units' parentKey; returns the group units first
 * (each before its children), in the order the list first reaches them.
 */
export function arrangeUnits(units, levels) {
  if (!levels?.length) return [];
  const groups = new Map();
  for (const u of units) {
    if (u.parentKey || !u.levelPath) continue;
    for (let depth = 1; depth <= u.levelPath.length; depth++) {
      const g = levelUnit(u.levelPath.slice(0, depth), u.firstRow, levels[depth - 1].column);
      if (!groups.has(g.key)) groups.set(g.key, g);
    }
    u.parentKey = LEVEL_PREFIX + u.levelPath.join(SEP);
  }
  return [...groups.values()];
}
