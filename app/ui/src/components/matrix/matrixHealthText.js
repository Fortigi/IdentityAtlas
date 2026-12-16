// How a saved matrix's last check reads in the "Open a matrix" table. Pure, so
// the wording is testable without mounting the table.
//
// The API decides the status (routes/matrix/savedFilterHealth.js); this only
// gives each status its words, its order and its colours.

const UNCHECKED = 'unchecked';

// Worst first: sorting on the Status column puts what needs attention on top.
const STATUS = {
  broken:      { label: 'Broken',      rank: 0, badge: 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300' },
  empty:       { label: 'Empty',       rank: 1, badge: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300' },
  [UNCHECKED]: { label: 'Not checked', rank: 2, badge: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300' },
  ok:          { label: 'Works',       rank: 3, badge: 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300' },
};

// A row without health, or with a status this build does not know, reads as
// not checked — never as working.
function statusOf(row) {
  return STATUS[row?.health?.status] || STATUS[UNCHECKED];
}

export const healthLabel = row => statusOf(row).label;
export const healthRank = row => statusOf(row).rank;
export const healthBadgeClass = row => statusOf(row).badge;

// Broken or empty: the ones "Only with problems" keeps.
export function hasProblem(row) {
  return healthRank(row) <= STATUS.empty.rank;
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// "0 users and 412 resources" — what the matrix matched when it was checked.
function matchLine(row) {
  const { subjectCount, resourceCount } = row.health;
  const subjects = row.filter?.rowType === 'identity'
    ? plural(subjectCount, 'identity', 'identities')
    : plural(subjectCount, 'user', 'users');
  return `${subjects} and ${plural(resourceCount, 'resource', 'resources')}`;
}

// The sentence behind the badge. For a broken matrix it is what could not be
// resolved; for the others, what it matches.
export function healthDetail(row, relative) {
  const status = statusOf(row);
  if (status === STATUS[UNCHECKED]) return 'Not checked since it was last saved';
  if (status === STATUS.broken) {
    const problems = row.health.problems.map(p => `${p.charAt(0).toUpperCase()}${p.slice(1)}`);
    return problems.join('. ');
  }
  // A check that could not count says nothing about matches.
  if (row.health.subjectCount == null || row.health.resourceCount == null) return `Checked ${relative}`;
  return `Matches ${matchLine(row)} · checked ${relative}`;
}

// What "Check now" reports when it is done.
export function checkSummary({ checked = 0, broken = 0, empty = 0 } = {}) {
  const total = `Checked ${plural(checked, 'matrix', 'matrices')}`;
  if (broken === 0 && empty === 0) return checked === 0 ? total : `${total}: all work`;
  const parts = [broken > 0 && `${broken} broken`, empty > 0 && `${empty} empty`].filter(Boolean);
  return `${total}: ${parts.join(', ')}`;
}

// Why the Matrix tab showed this list instead of opening the org default: its
// last check found it too large to draw (#1859). Null when the default opened,
// or there is none.
export function tooLargeDefaultNote(rows) {
  const row = (rows || []).find(r => r?.isDefault && r.health?.tooLargeToOpen === true);
  if (!row) return null;
  const { subjectCount, resourceCount } = row.health;
  const subjects = row.filter?.rowType === 'identity' ? 'identities' : 'users';
  return `The default matrix "${row.name}" was not opened automatically: it matches `
    + `${subjectCount.toLocaleString('en-US')} ${subjects} and ${resourceCount.toLocaleString('en-US')} resources, `
    + 'too many to draw quickly. Open it from the list anyway, or narrow it down.';
}
