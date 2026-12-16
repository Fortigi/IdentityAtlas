// What makes an activity row the same row (docs/architecture/usage-evidence.md).
//
// An observation is "what one source saw, for one actor and one target, of one type
// and outcome, of one kind, in one period". Actor and target are both optional, so
// those columns cannot be the table's key: a NULL never equals a NULL, neither in
// ON CONFLICT nor in the full-sync reconcile join. The row is keyed on an id derived
// from the whole key instead. No crawler sends an id, so no two crawlers can disagree
// on how it is made, and collecting the same period twice lands on the same row.
//
// Pure: no database, no clock.

/** Outcome when the sender leaves it out. Also the column's DEFAULT in migration 131. */
export const DEFAULT_OUTCOME = 'Success';

const OBSERVATION_KEY = ['systemId', 'principalId', 'actorRef', 'resourceId', 'activityType', 'outcome', 'observationKind', 'periodStart'];
const COVERAGE_KEY = ['systemId', 'resourceId', 'activityType', 'observationKind'];

// Columns that only the one table has: how the kind of row is told from the
// table's columns, which is all the normalizer knows.
const OBSERVATION_MARK = 'lastObservedAt';
const COVERAGE_MARK = 'coveredFrom';

// One spelling per instant: '2026-12-16' and '2026-12-16T00:00:00Z' are the same
// period and must give the same id. Text that is no date is kept as it is; the
// database refuses it afterwards.
function canonical(column, value) {
  if (value === null || value === undefined || value === '') return '';
  if (column !== 'periodStart') return String(value);
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? String(value) : new Date(time).toISOString();
}

/**
 * The namespace and key text an activity row's id is derived from, or null when the
 * table is not an activity table.
 *
 * @param {object} row       the normalized record (after systemId and references are filled in)
 * @param {Set<string>} columns the target table's columns
 * @returns {{ namespace: string, key: string } | null}
 */
export function activityRowKey(row, columns) {
  let namespace = null;
  let parts = null;
  if (columns.has(OBSERVATION_MARK)) { namespace = 'activity-observations'; parts = OBSERVATION_KEY; }
  else if (columns.has(COVERAGE_MARK)) { namespace = 'activity-coverage'; parts = COVERAGE_KEY; }
  if (!namespace) return null;
  return { namespace, key: parts.map(column => canonical(column, row[column])).join('|') };
}

/**
 * Give an activity row its id, and an observation its default outcome. The id is
 * never taken from the record: a sender that sets one would break "the same
 * observation is the same row". A no-op on every other table.
 *
 * @param {object} row            the normalized record; changed in place
 * @param {Set<string>} columns   the target table's columns
 * @param {(namespace: string, key: string) => string} toGuid
 */
export function stampActivityId(row, columns, toGuid) {
  if (columns.has(OBSERVATION_MARK) && (row.outcome === undefined || row.outcome === null)) {
    row.outcome = DEFAULT_OUTCOME;
  }
  const rowKey = activityRowKey(row, columns);
  if (!rowKey) return;
  row.id = toGuid(rowKey.namespace, rowKey.key);
}
