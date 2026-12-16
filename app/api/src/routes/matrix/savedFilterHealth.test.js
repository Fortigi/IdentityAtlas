// Unit tests for the saved-matrix health check. The DB is the shared manual
// mock; buildSubqueries is stubbed so each test decides what the filter
// "resolves" to, while parseFilter and the count helpers stay real.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../db/connection.js');
vi.mock('./shared.js', async (importOriginal) => ({ ...(await importOriginal()), buildSubqueries: vi.fn() }));

const { query } = await import('../../db/connection.js');
const { buildSubqueries } = await import('./shared.js');
const {
  HEALTH, withHealth, isTooLargeToOpen, MAX_AUTO_OPEN_CELLS, inspectSavedMatrix, checkSavedMatrices, checkSavedMatrixSoon,
  SELECT_FOR_CHECK_SQL, STORE_CHECK_SQL, EXISTING_CONTEXTS_SQL,
} = await import('./savedFilterHealth.js');

const CTX_A = '11111111-1111-1111-1111-111111111111';
const CTX_B = '22222222-2222-2222-2222-222222222222';
const FILTER = { rowType: 'principal', subject: { include: [], exclude: [] }, resource: { include: [], exclude: [] } };

// What buildSubqueries hands back: fragments that bind one value each, so the
// tests can see that every COUNT got its own params.
function built({ warnings = [], subjectSql = '(SELECT id FROM "Principals" WHERE dept = $S)', resourceSql = null } = {}) {
  return {
    warnings,
    subject: (bind) => ({ sql: subjectSql && subjectSql.replace('$S', bind('Sales')) }),
    resource: (bind) => ({ sql: resourceSql && resourceSql.replace('$R', bind('Group')) }),
  };
}

// Route the mocked db by statement, so the order the check issues its queries
// in is not part of what these tests pin down.
function stubDb({ subjects = 5, resources = 7, contexts = [], matrices = [] } = {}) {
  query.mockImplementation(async (sql) => {
    if (sql === SELECT_FOR_CHECK_SQL) return { rows: matrices };
    if (sql === STORE_CHECK_SQL) return { rowCount: 1, rows: [] };
    if (sql === EXISTING_CONTEXTS_SQL) return { rows: contexts.map(id => ({ id })) };
    if (/FROM "Resources"/.test(sql)) return { rows: [{ c: resources }] };
    return { rows: [{ c: subjects }] };
  });
}
const calls = sql => query.mock.calls.filter(([text]) => text === sql);
const countCall = table => query.mock.calls.find(([text]) => text.startsWith(`SELECT COUNT(*)::int AS c FROM "${table}"`));

beforeEach(() => { query.mockReset(); buildSubqueries.mockReset(); });

describe('isTooLargeToOpen', () => {
  it('compares the cell count against the limit', () => {
    expect(isTooLargeToOpen(4956, 5386)).toBe(true);
    expect(isTooLargeToOpen(1900, 1900)).toBe(false);
  });

  it('does not guess when an axis was not counted', () => {
    expect(isTooLargeToOpen(null, 5386)).toBe(false);
    expect(isTooLargeToOpen(4956, undefined)).toBe(false);
  });
});

describe('withHealth', () => {
  const row = (health) => ({ id: 'm', name: 'M', ...health });
  const checked = { healthCheckedAt: '2026-12-01T10:00:00Z', healthCurrent: true, healthProblems: [], healthSubjectCount: 5, healthResourceCount: 7 };

  it('reads a clean, current check with matches on both axes as ok', () => {
    expect(withHealth(row(checked))).toEqual({
      id: 'm', name: 'M',
      health: { status: HEALTH.OK, problems: [], subjectCount: 5, resourceCount: 7, checkedAt: '2026-12-01T10:00:00Z', tooLargeToOpen: false },
    });
  });

  it('reads a matrix that was never checked as unchecked, with nothing vouched for', () => {
    const never = { healthCheckedAt: null, healthCurrent: false, healthProblems: null, healthSubjectCount: null, healthResourceCount: null };
    expect(withHealth(row(never)).health).toEqual({ status: HEALTH.UNCHECKED, problems: [], subjectCount: null, resourceCount: null, checkedAt: null, tooLargeToOpen: false });
  });

  it('reads a check older than the matrix as unchecked, whatever it had found', () => {
    const stale = { ...checked, healthCurrent: false, healthProblems: ['context gone'] };
    expect(withHealth(row(stale)).health).toEqual({ status: HEALTH.UNCHECKED, problems: [], subjectCount: null, resourceCount: null, checkedAt: null, tooLargeToOpen: false });
  });

  it('reads any problem as broken, even when the matrix also matches nothing', () => {
    const health = withHealth(row({ ...checked, healthProblems: ['context x not found — dropped'], healthSubjectCount: 0 })).health;
    expect(health.status).toBe(HEALTH.BROKEN);
    expect(health.problems).toEqual(['context x not found — dropped']);
    expect(health.subjectCount).toBe(0);
  });

  it('marks a current check past the cell limit as too large to open, and one at the limit as fine', () => {
    // 2,000 × 5,000 is exactly the limit: still opens. One more resource tips it.
    expect(MAX_AUTO_OPEN_CELLS).toBe(10_000_000);
    expect(withHealth(row({ ...checked, healthSubjectCount: 2000, healthResourceCount: 5000 })).health.tooLargeToOpen).toBe(false);
    const big = withHealth(row({ ...checked, healthSubjectCount: 2000, healthResourceCount: 5001 })).health;
    expect(big.tooLargeToOpen).toBe(true);
    expect(big.status).toBe(HEALTH.OK); // size is not a fault of the matrix
  });

  it('keeps the size verdict on a broken matrix too', () => {
    const health = withHealth(row({ ...checked, healthProblems: ['context gone'], healthSubjectCount: 4956, healthResourceCount: 5386 })).health;
    expect(health.status).toBe(HEALTH.BROKEN);
    expect(health.tooLargeToOpen).toBe(true);
  });

  it('never calls a matrix too large on a stale check', () => {
    const stale = { ...checked, healthCurrent: false, healthSubjectCount: 4956, healthResourceCount: 5386 };
    expect(withHealth(row(stale)).health.tooLargeToOpen).toBe(false);
  });

  it('reads no subjects, or no resources, as empty', () => {
    expect(withHealth(row({ ...checked, healthSubjectCount: 0 })).health.status).toBe(HEALTH.EMPTY);
    expect(withHealth(row({ ...checked, healthResourceCount: 0 })).health.status).toBe(HEALTH.EMPTY);
  });

  it('does not call an uncounted axis empty', () => {
    // null = the check could not count; only a counted zero is "empty".
    expect(withHealth(row({ ...checked, healthSubjectCount: null, healthResourceCount: null })).health.status).toBe(HEALTH.OK);
  });

  it('tolerates a problems column that is not a list', () => {
    expect(withHealth(row({ ...checked, healthProblems: 'oops' })).health).toMatchObject({ status: HEALTH.OK, problems: [] });
  });

  it('takes the raw columns off the row', () => {
    expect(Object.keys(withHealth(row(checked))).sort()).toEqual(['health', 'id', 'name']);
  });
});

describe('inspectSavedMatrix', () => {
  it('reports a definition it cannot read, without querying anything', async () => {
    expect(await inspectSavedMatrix(null)).toEqual({ problems: ['the saved definition cannot be read'], subjectCount: null, resourceCount: null });
    expect(query).not.toHaveBeenCalled();
    expect(buildSubqueries).not.toHaveBeenCalled();
  });

  it('counts the principals and resources the filter matches, each query with its own params', async () => {
    buildSubqueries.mockResolvedValue(built({ resourceSql: '(SELECT id FROM "Resources" WHERE t = $R)' }));
    stubDb({ subjects: 12, resources: 3 });
    expect(await inspectSavedMatrix(FILTER)).toEqual({ problems: [], subjectCount: 12, resourceCount: 3 });

    const [subjectSql, subjectParams] = countCall('Principals');
    expect(subjectSql).toContain('id IN (SELECT id FROM "Principals" WHERE dept = $1)');
    expect(subjectParams).toEqual(['Sales']);
    const [resourceSql, resourceParams] = countCall('Resources');
    expect(resourceSql).toContain('AND id IN (SELECT id FROM "Resources" WHERE t = $1)');
    expect(resourceParams).toEqual(['Group']);
  });

  it('counts identities for an identity matrix', async () => {
    buildSubqueries.mockResolvedValue(built({ subjectSql: null }));
    stubDb({ subjects: 4 });
    expect((await inspectSavedMatrix({ ...FILTER, rowType: 'identity' })).subjectCount).toBe(4);
    expect(countCall('Identities')).toBeDefined();
    expect(countCall('Principals')).toBeUndefined();
  });

  it('passes on what the matrix itself would warn about', async () => {
    buildSubqueries.mockResolvedValue(built({ warnings: [`context ${CTX_A} not found — dropped`, 'attribute condition for costCenter dropped'] }));
    stubDb();
    expect((await inspectSavedMatrix(FILTER)).problems).toEqual([
      `context ${CTX_A} not found — dropped`, 'attribute condition for costCenter dropped',
    ]);
    // Nothing in the layout refers to a context: no look-up is spent on it.
    expect(calls(EXISTING_CONTEXTS_SQL)).toEqual([]);
  });

  it('reports a context the matrix groups by that no longer exists, and only that one', async () => {
    buildSubqueries.mockResolvedValue(built());
    stubDb({ contexts: [CTX_B] });
    const filter = { ...FILTER, rollupKind: 'context', rollupContextId: CTX_A, sortHierarchy: { contextId: CTX_B } };
    expect((await inspectSavedMatrix(filter)).problems).toEqual(['the context it groups by no longer exists']);
    expect(calls(EXISTING_CONTEXTS_SQL)[0][1]).toEqual([[CTX_A, CTX_B]]);
  });

  it('reports a context the matrix sorts by that no longer exists', async () => {
    buildSubqueries.mockResolvedValue(built());
    stubDb({ contexts: [] });
    expect((await inspectSavedMatrix({ ...FILTER, sortHierarchy: { contextId: CTX_B } })).problems)
      .toEqual(['the context it sorts by no longer exists']);
  });

  it('ignores a roll-up context id left behind on an attribute roll-up', async () => {
    buildSubqueries.mockResolvedValue(built());
    stubDb({ contexts: [] });
    expect((await inspectSavedMatrix({ ...FILTER, rollupKind: 'attribute', rollupContextId: CTX_A })).problems).toEqual([]);
    expect(calls(EXISTING_CONTEXTS_SQL)).toEqual([]);
  });

  it('reports a malformed context id as missing without sending it to the database', async () => {
    buildSubqueries.mockResolvedValue(built());
    stubDb({ contexts: [] });
    expect((await inspectSavedMatrix({ ...FILTER, rollupKind: 'context', rollupContextId: 'not-a-uuid' })).problems)
      .toEqual(['the context it groups by no longer exists']);
    expect(calls(EXISTING_CONTEXTS_SQL)).toEqual([]);
  });
});

describe('checkSavedMatrices', () => {
  const matrix = (id, extra = {}) => ({ id, filter: FILTER, updatedAt: '2026-12-01 10:00:00.123456+00', ...extra });
  const stored = () => calls(STORE_CHECK_SQL).map(([, params]) => params);
  let errorLog;
  beforeEach(() => { errorLog = vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => errorLog.mockRestore());

  it('checks every saved matrix when given no ids, and only the named ones otherwise', async () => {
    stubDb();
    await checkSavedMatrices();
    await checkSavedMatrices([CTX_A]);
    expect(calls(SELECT_FOR_CHECK_SQL).map(([, params]) => params)).toEqual([[null], [[CTX_A]]]);
  });

  it('stores each outcome against the version of the matrix it looked at, unrounded', async () => {
    buildSubqueries.mockResolvedValue(built());
    stubDb({ subjects: 9, resources: 2, matrices: [matrix('m1')] });
    expect(await checkSavedMatrices()).toEqual({ checked: 1, broken: 0, empty: 0 });
    expect(stored()).toEqual([['m1', '2026-12-01 10:00:00.123456+00', 9, 2, '[]']]);
  });

  it('tallies broken and empty apart, counting a broken-and-empty matrix as broken only', async () => {
    buildSubqueries
      .mockResolvedValueOnce(built({ warnings: ['context gone'] }))   // m1: broken (and empty)
      .mockResolvedValueOnce(built())                                  // m2: empty
      .mockResolvedValueOnce(built());                                 // m3: empty
    stubDb({ subjects: 0, resources: 4, matrices: [matrix('m1'), matrix('m2'), matrix('m3')] });
    expect(await checkSavedMatrices()).toEqual({ checked: 3, broken: 1, empty: 2 });
    expect(stored().map(p => [p[0], p[4]])).toEqual([['m1', '["context gone"]'], ['m2', '[]'], ['m3', '[]']]);
  });

  it('counts a matrix with no resources as empty', async () => {
    buildSubqueries.mockResolvedValue(built());
    stubDb({ subjects: 4, resources: 0, matrices: [matrix('m1')] });
    expect(await checkSavedMatrices()).toEqual({ checked: 1, broken: 0, empty: 1 });
  });

  it('stores a matrix whose check fails as broken, and carries on with the next', async () => {
    buildSubqueries.mockRejectedValueOnce(new Error('column "gone" does not exist')).mockResolvedValueOnce(built());
    stubDb({ matrices: [matrix('bad'), matrix('good')] });
    expect(await checkSavedMatrices()).toEqual({ checked: 2, broken: 1, empty: 0 });
    expect(stored()).toEqual([
      ['bad', '2026-12-01 10:00:00.123456+00', null, null, '["it could not be checked, and will probably not load"]'],
      ['good', '2026-12-01 10:00:00.123456+00', 5, 7, '[]'],
    ]);
    expect(errorLog).toHaveBeenCalledWith('[saved-matrix-health] check of bad failed:', 'column "gone" does not exist');
  });

  it('has nothing to store, and says so, when there are no saved matrices', async () => {
    stubDb({ matrices: [] });
    expect(await checkSavedMatrices()).toEqual({ checked: 0, broken: 0, empty: 0 });
    expect(stored()).toEqual([]);
  });
});

describe('checkSavedMatrixSoon', () => {
  it('checks the one matrix in the background', async () => {
    stubDb();
    expect(checkSavedMatrixSoon(CTX_A)).toBeUndefined();
    await vi.waitFor(() => expect(calls(SELECT_FOR_CHECK_SQL)).toHaveLength(1));
    expect(calls(SELECT_FOR_CHECK_SQL)[0][1]).toEqual([[CTX_A]]);
  });

  it('logs a failure instead of raising it: the save it follows has already succeeded', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    query.mockRejectedValue(new Error('pool closed'));
    checkSavedMatrixSoon(CTX_A);
    await vi.waitFor(() => expect(errorLog).toHaveBeenCalledWith('[saved-matrix-health] check after save failed:', 'pool closed'));
    errorLog.mockRestore();
  });
});
