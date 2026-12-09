// What the "Open a matrix" table shows, and in which order. Pure, so searching
// and sorting are testable without mounting the table.
//
// A deployment collects saved matrices by the hundred; the table exists so the
// ones nobody needs any more can be found and removed. That makes the ORDER the
// point: oldest first, or everything one person made together.

// The sortable columns: how each reads its value off a row, and whether that
// value is text (compared case-insensitively) or a timestamp.
export const SORT_COLUMNS = {
  name:      { label: 'Name',         value: row => row.name,      text: true },
  createdBy: { label: 'Created by',   value: row => row.createdBy, text: true },
  createdAt: { label: 'Created',      value: row => row.createdAt, text: false },
  updatedAt: { label: 'Last changed', value: row => row.updatedAt, text: false },
};

export const DEFAULT_SORT = { key: 'name', dir: 'asc' };

// Clicking the column already sorted on flips it; another column starts
// ascending.
export function nextSort(sort, key) {
  if (sort.key !== key) return { key, dir: 'asc' };
  return { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' };
}

// The value `aria-sort` takes for a column header.
export function ariaSortOf(sort, key) {
  if (sort.key !== key) return 'none';
  return sort.dir === 'asc' ? 'ascending' : 'descending';
}

function isBlank(value) {
  return value == null || value === '';
}

function compareValues(a, b, text) {
  if (text) return String(a).localeCompare(String(b), undefined, { sensitivity: 'base' });
  return new Date(a).getTime() - new Date(b).getTime();
}

// A row with no value in the sorted column goes last in BOTH directions: an
// unattributed matrix is never the answer to "who made the most" or "which is
// oldest", so it must not lead the list just because the order was flipped.
export function sortMatrices(rows, sort = DEFAULT_SORT) {
  const column = SORT_COLUMNS[sort.key] || SORT_COLUMNS.name;
  const sign = sort.dir === 'desc' ? -1 : 1;
  return [...rows].sort((x, y) => {
    const a = column.value(x);
    const b = column.value(y);
    if (isBlank(a) || isBlank(b)) return Number(isBlank(a)) - Number(isBlank(b));
    return sign * compareValues(a, b, column.text);
  });
}

// Does the row match what was typed? The search covers the name and the people
// on it, so typing a colleague's address lists everything they made or changed.
function matchesSearch(row, needle) {
  if (!needle) return true;
  return [row.name, row.description, row.createdBy, row.updatedBy]
    .some(value => typeof value === 'string' && value.toLowerCase().includes(needle));
}

// The rows on screen: narrowed by the search box and "Only mine", then sorted.
export function visibleMatrices(rows, { search = '', onlyMine = false, sort = DEFAULT_SORT } = {}) {
  const needle = search.trim().toLowerCase();
  const shown = rows.filter(row => (!onlyMine || row.mine === true) && matchesSearch(row, needle));
  return sortMatrices(shown, sort);
}

// What the confirmation says before several saved matrices are deleted at once.
// The shared ones are counted out: deleting those also closes links people hold.
export function bulkDeleteMessage(rows) {
  const shared = rows.filter(row => row.shared).length;
  const base = `These ${rows.length} matrices are visible to everyone in the org, and deleting them affects them all.`;
  if (shared === 0) return base;
  const links = shared === 1 ? '1 of them is shared — deleting it stops that link working.' : `${shared} of them are shared — deleting them stops those links working.`;
  return `${base} ${links}`;
}
