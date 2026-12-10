// What the "Open a matrix" table shows, and in which order. Pure, so searching
// and sorting are testable without mounting the table.
//
// A deployment collects saved matrices by the hundred; the table exists so the
// ones nobody needs any more can be found and removed. That makes the ORDER the
// point: oldest first, or everything one person made together.

import { hasProblem, healthRank } from './matrixHealthText';

// The sortable columns, in the order the table shows them: how each reads its
// value off a row, and whether that value is text (compared case-insensitively)
// or something that orders as a number — a timestamp, or a rank.
export const SORT_COLUMNS = {
  name:      { label: 'Name',         value: row => row.name,      text: true },
  health:    { label: 'Status',       value: healthRank,           text: false },
  createdBy: { label: 'Created by',   value: row => row.createdBy, text: true },
  createdAt: { label: 'Created',      value: row => row.createdAt, text: false },
  updatedAt: { label: 'Last changed', value: row => row.updatedAt, text: false },
  lastOpenedAt: { label: 'Last opened', value: row => row.lastOpenedAt, text: false },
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

// A rank orders as itself; anything else is a moment in time.
function orderOf(value) {
  return typeof value === 'number' ? value : new Date(value).getTime();
}

function compareValues(a, b, text) {
  if (text) return String(a).localeCompare(String(b), undefined, { sensitivity: 'base' });
  return orderOf(a) - orderOf(b);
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
// on it, so typing a colleague's address lists everything they made, changed or were
// the last to open.
function matchesSearch(row, needle) {
  if (!needle) return true;
  return [row.name, row.description, row.createdBy, row.updatedBy, row.lastOpenedBy]
    .some(value => typeof value === 'string' && value.toLowerCase().includes(needle));
}

// How long a matrix may go unopened before "Not opened lately" lists it.
export const UNUSED_AFTER_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

// Has nobody opened this matrix in the last UNUSED_AFTER_DAYS days? One with no
// open on record counts: opens are only recorded from the release that added
// them, and an old matrix nobody has touched since is exactly what the filter
// is for.
export function isUnused(row, now = Date.now()) {
  if (!row.lastOpenedAt) return true;
  return now - new Date(row.lastOpenedAt).getTime() > UNUSED_AFTER_DAYS * DAY_MS;
}

// The rows on screen: narrowed by the search box, "Only mine", "Not opened
// lately" and "Only with problems", then sorted.
export function visibleMatrices(rows, { search = '', onlyMine = false, onlyUnused = false, onlyProblems = false, sort = DEFAULT_SORT, now } = {}) {
  const needle = search.trim().toLowerCase();
  const shown = rows.filter(row => (!onlyMine || row.mine === true)
    && (!onlyUnused || isUnused(row, now))
    && (!onlyProblems || hasProblem(row))
    && matchesSearch(row, needle));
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
