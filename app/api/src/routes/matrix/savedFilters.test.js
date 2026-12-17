// Unit tests for routes/matrix/savedFilters.js — CRUD validation. DB mocked.
// UUID_RE comes from the real filterSql.js (a pure regex — not mocked).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

vi.mock('../../db/connection.js');
const { query, queryOne } = await import('../../db/connection.js');

// The check itself has its own tests (savedFilterHealth.test.js). Here only
// WHEN it is started matters, so the two entry points are spies; how a list row
// reads its health stays real.
vi.mock('./savedFilterHealth.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkSavedMatrices: vi.fn(),
  checkSavedMatrixSoon: vi.fn(),
}));
const { checkSavedMatrices, checkSavedMatrixSoon } = await import('./savedFilterHealth.js');

const { default: router } = await import('./savedFilters.js');
const app = mountRouter(router);

const VALID = '11111111-1111-1111-1111-111111111111';

beforeEach(() => {
  query.mockReset(); queryOne.mockReset();
  checkSavedMatrices.mockReset(); checkSavedMatrixSoon.mockReset();
});

describe('matrix saved-filters', () => {
  it('GET /matrix/saved-filters returns the rows with their shared state', async () => {
    // Blanket-mock db.query so the handler's SELECT returns rows (the table is
    // created by migrations 023/028 now, not a runtime ensure step).
    const rows = [{ id: VALID, name: 'Mine', shared: true, recipientCount: 2 }];
    query.mockResolvedValue({ rows });
    const res = await request(app).get('/api/matrix/saved-filters');
    expect(res.status).toBe(200);
    // Every row carries its health; this one has never been checked.
    expect(res.body).toEqual([{
      ...rows[0],
      health: { status: 'unchecked', problems: [], subjectCount: null, resourceCount: null, checkedAt: null, tooLargeToOpen: false },
    }]);

    const sql = query.mock.calls[0][0];
    // Shared state comes from a LIVE share only — a revoked one must not make a
    // saved matrix read as still shared (#1202).
    expect(sql).toMatch(/"savedFilterId" = f\.id AND s\."revokedAt" IS NULL/);
    expect(sql).toMatch(/AS "recipientCount"/);
    // "Mine" is decided against the actor a save is attributed to. This app
    // has no auth, so the actor is the same fallback a POST would write.
    expect(sql).toContain('(f."createdBy" = $1) AS "mine"');
    expect(query.mock.calls[0][1]).toEqual(['unknown']);
    // Counts only: who it is shared with is data.share information.
    expect(sql).not.toMatch(/"displayName"/);
  });

  it('GET /matrix/saved-filters reads usage from both analysts opening it and share recipients', async () => {
    query.mockResolvedValue({ rows: [] });
    await request(app).get('/api/matrix/saved-filters');
    const sql = query.mock.calls[0][0];
    expect(sql).toContain('FROM "SavedMatrixOpens" o');
    expect(sql).toContain('FROM "MatrixShareAccesses" a');
    for (const column of ['lastOpenedAt', 'lastOpenedBy', 'openCount', 'openerCount']) {
      expect(sql).toContain(`"${column}"`);
    }
  });

  it('GET /matrix/saved-filters names the last opener only when it was an analyst, never a share recipient', async () => {
    query.mockResolvedValue({ rows: [] });
    await request(app).get('/api/matrix/saved-filters');
    const sql = query.mock.calls[0][0];
    expect(sql).toContain(`SELECT 'open' AS "src", o."userKey"`);
    expect(sql).toContain(`SELECT 'share' AS "src", a."userKey"`);
    expect(sql).toContain(`(ARRAY_AGG(CASE WHEN u."src" = 'open' THEN u."userKey" END ORDER BY u."at" DESC))[1] AS "lastOpenedBy"`);
    // Recipients still count as use: the counts read every source.
    expect(sql).toContain('SUM(u."n") AS "openCount"');
    expect(sql).toContain('COUNT(DISTINCT u."userKey") AS "openerCount"');
  });

  it('GET /matrix/saved-filters reads each matrix\u2019s last check, current only while the matrix is unchanged', async () => {
    query.mockResolvedValue({ rows: [{
      id: VALID, name: 'Sales',
      healthCheckedAt: '2026-12-01T10:00:00.000Z', healthCurrent: true,
      healthProblems: ['context x not found — dropped'], healthSubjectCount: 3, healthResourceCount: 9,
    }] });
    const res = await request(app).get('/api/matrix/saved-filters');
    expect(res.body).toEqual([{
      id: VALID, name: 'Sales',
      health: { status: 'broken', problems: ['context x not found — dropped'], subjectCount: 3, resourceCount: 9, checkedAt: '2026-12-01T10:00:00.000Z', tooLargeToOpen: false },
    }]);
    const sql = query.mock.calls[0][0];
    expect(sql).toContain('LEFT JOIN "SavedMatrixHealth" h ON h."savedFilterId" = f.id');
    expect(sql).toContain('(h."matrixUpdatedAt" IS NOT DISTINCT FROM f."updatedAt") AS "healthCurrent"');
    // Listing never starts a check: that would make opening the tab cost a
    // COUNT per saved matrix.
    expect(checkSavedMatrices).not.toHaveBeenCalled();
  });

  describe('POST /matrix/saved-filters/check', () => {
    it('checks every saved matrix and answers with the tally', async () => {
      checkSavedMatrices.mockResolvedValue({ checked: 12, broken: 2, empty: 1 });
      const res = await request(app).post('/api/matrix/saved-filters/check');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ checked: 12, broken: 2, empty: 1 });
      expect(checkSavedMatrices).toHaveBeenCalledWith();
    });

    it('answers 500 with a generic message when the check fails', async () => {
      checkSavedMatrices.mockRejectedValue(new Error('relation "SavedMatrixHealth" does not exist'));
      const res = await request(app).post('/api/matrix/saved-filters/check');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to check the saved matrices' });
    });

    it('lets requests that arrive during a check share that run, and starts a new one after it', async () => {
      let finish;
      checkSavedMatrices.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
      const first = request(app).post('/api/matrix/saved-filters/check').then(r => r);
      const second = request(app).post('/api/matrix/saved-filters/check').then(r => r);
      await vi.waitFor(() => expect(checkSavedMatrices).toHaveBeenCalledTimes(1));
      await new Promise((r) => setTimeout(r, 20));
      expect(checkSavedMatrices).toHaveBeenCalledTimes(1);
      finish({ checked: 3, broken: 1, empty: 0 });
      const [a, b] = await Promise.all([first, second]);
      expect(a.body).toEqual({ checked: 3, broken: 1, empty: 0 });
      expect(b.body).toEqual({ checked: 3, broken: 1, empty: 0 });
      checkSavedMatrices.mockResolvedValueOnce({ checked: 4, broken: 0, empty: 0 });
      const third = await request(app).post('/api/matrix/saved-filters/check');
      expect(third.body).toEqual({ checked: 4, broken: 0, empty: 0 });
      expect(checkSavedMatrices).toHaveBeenCalledTimes(2);
    });

    it('starts a new check after a failed one', async () => {
      checkSavedMatrices.mockRejectedValueOnce(new Error('boom'));
      expect((await request(app).post('/api/matrix/saved-filters/check')).status).toBe(500);
      checkSavedMatrices.mockResolvedValueOnce({ checked: 1, broken: 0, empty: 0 });
      expect((await request(app).post('/api/matrix/saved-filters/check')).body).toEqual({ checked: 1, broken: 0, empty: 0 });
    });

    it('is not mistaken for a matrix id by the other saved-filter routes', async () => {
      checkSavedMatrices.mockResolvedValue({ checked: 0, broken: 0, empty: 0 });
      await request(app).post('/api/matrix/saved-filters/check');
      expect(query).not.toHaveBeenCalled();
    });
  });

  describe('checking a matrix when it is saved', () => {
    it('checks a new matrix once it is stored, by the id it was given', async () => {
      query.mockResolvedValue({});
      queryOne.mockResolvedValue({ id: 'stored', name: 'New' });
      const res = await request(app).post('/api/matrix/saved-filters').send({ name: 'New', filter: { rowType: 'principal' } });
      expect(res.status).toBe(201);
      const insertedId = query.mock.calls[0][1][0];
      expect(checkSavedMatrixSoon.mock.calls).toEqual([[insertedId]]);
    });

    it('does not check when the save was refused', async () => {
      query.mockRejectedValue(Object.assign(new Error('duplicate'), { code: '23505' }));
      const res = await request(app).post('/api/matrix/saved-filters').send({ name: 'Taken', filter: { rowType: 'principal' } });
      expect(res.status).toBe(409);
      expect(checkSavedMatrixSoon).not.toHaveBeenCalled();
    });

    it('re-checks a matrix after any change to it, a rename included', async () => {
      query.mockResolvedValue({ rowCount: 1, rows: [{ id: VALID, name: 'Renamed' }] });
      const res = await request(app).put(`/api/matrix/saved-filters/${VALID}`).send({ name: 'Renamed' });
      expect(res.status).toBe(200);
      expect(checkSavedMatrixSoon.mock.calls).toEqual([[VALID]]);
    });

    it('does not check a matrix that turned out not to exist', async () => {
      query.mockResolvedValue({ rowCount: 0, rows: [] });
      const res = await request(app).put(`/api/matrix/saved-filters/${VALID}`).send({ name: 'Ghost' });
      expect(res.status).toBe(404);
      expect(checkSavedMatrixSoon).not.toHaveBeenCalled();
    });
  });

  describe('POST /matrix/saved-filters/:id/opened', () => {
    it('records the open against the caller and answers 204', async () => {
      query.mockResolvedValue({ rowCount: 1, rows: [{ openCount: 3 }] });
      const res = await request(app).post(`/api/matrix/saved-filters/${VALID}/opened`);
      expect(res.status).toBe(204);
      expect(query).toHaveBeenCalledTimes(1);
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain('INSERT INTO "SavedMatrixOpens"');
      // One row per matrix and person: a second open counts up, it does not add.
      expect(sql).toContain('ON CONFLICT ("savedFilterId", "userKey") DO UPDATE');
      expect(sql).toContain('"openCount"    = "SavedMatrixOpens"."openCount" + 1');
      expect(params).toEqual([VALID, 'unknown']);
    });

    it('answers 404 for a matrix that no longer exists, having written nothing', async () => {
      query.mockResolvedValue({ rowCount: 0, rows: [] });
      const res = await request(app).post(`/api/matrix/saved-filters/${VALID}/opened`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Filter not found' });
    });

    it('rejects a malformed id before touching the database', async () => {
      const res = await request(app).post('/api/matrix/saved-filters/nope/opened');
      expect(res.status).toBe(400);
      expect(query).not.toHaveBeenCalled();
    });

    it('answers 500 with a generic message when the write fails', async () => {
      query.mockRejectedValue(new Error('relation "SavedMatrixOpens" does not exist'));
      const res = await request(app).post(`/api/matrix/saved-filters/${VALID}/opened`);
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to record the open' });
    });
  });

  it('POST 400 when name is missing', async () => {
    expect((await request(app).post('/api/matrix/saved-filters').send({ filter: {} })).status).toBe(400);
  });

  it('POST 400 when filter is missing/not an object', async () => {
    expect((await request(app).post('/api/matrix/saved-filters').send({ name: 'X' })).status).toBe(400);
  });

  it('PUT 400 on a malformed id', async () => {
    expect((await request(app).put('/api/matrix/saved-filters/nope').send({ name: 'X' })).status).toBe(400);
  });

  it('PUT 400 when there are no updatable fields', async () => {
    expect((await request(app).put(`/api/matrix/saved-filters/${VALID}`).send({})).status).toBe(400);
  });

  it('DELETE 400 on a malformed id', async () => {
    expect((await request(app).delete('/api/matrix/saved-filters/nope')).status).toBe(400);
  });

  it('POST 201 creates a filter and returns the stored row', async () => {
    query.mockResolvedValue({});                                   // INSERT
    queryOne.mockResolvedValue({ id: VALID, name: 'New', filter: {} }); // SELECT back
    const res = await request(app).post('/api/matrix/saved-filters').send({ name: 'New', filter: { rowType: 'user' } });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: VALID, name: 'New', filter: {} });
  });

  // The UI tags an applied matrix with the saved matrix it came from (#1202).
  // Saving that view as a new matrix must not store the tag, or the copy would
  // claim to be the original it was loaded from.
  it('POST stores the filter without the loaded-from tag', async () => {
    query.mockResolvedValue({});
    queryOne.mockResolvedValue({ id: VALID, name: 'Copy', filter: {} });
    await request(app).post('/api/matrix/saved-filters')
      .send({ name: 'Copy', filter: { rowType: 'identity', managed: 'gaps', savedFilterId: 'orig-id' } });
    const insert = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO "SavedMatrixFilters"'));
    expect(insert[1][3]).toEqual({ rowType: 'identity', managed: 'gaps' });
  });

  it('PUT stores the filter without the loaded-from tag', async () => {
    query.mockResolvedValue({ rowCount: 1, rows: [{ id: VALID }] });
    await request(app).put(`/api/matrix/saved-filters/${VALID}`)
      .send({ filter: { rowType: 'principal', savedFilterId: VALID } });
    const update = query.mock.calls.find(([sql]) => sql.includes('UPDATE'));
    expect(update[1][0]).toEqual({ rowType: 'principal' });
  });

  it('POST 409 on a duplicate name', async () => {
    query.mockRejectedValue({ code: '23505' });
    const res = await request(app).post('/api/matrix/saved-filters').send({ name: 'Dup', filter: {} });
    expect(res.status).toBe(409);
  });

  it('PUT 200 updates a filter', async () => {
    query.mockResolvedValue({ rowCount: 1, rows: [{ id: VALID, name: 'Renamed', isDefault: true }] });
    const res = await request(app).put(`/api/matrix/saved-filters/${VALID}`)
      .send({ name: 'Renamed', description: null, filter: { rowType: 'group' }, isDefault: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: VALID, name: 'Renamed', isDefault: true });
  });

  it('PUT 404 when the filter does not exist', async () => {
    query.mockResolvedValue({ rowCount: 0, rows: [] });
    const res = await request(app).put(`/api/matrix/saved-filters/${VALID}`).send({ name: 'X' });
    expect(res.status).toBe(404);
  });

  it('DELETE 204 removes a filter, revoking its share first (#1202)', async () => {
    // Inside db.tx: call 0 revokes any live share of this matrix, call 1 deletes
    // it. Staged with DIFFERENT rowCounts so a handler that read the revoke's
    // result as the delete's would report 404 for a successful delete.
    query
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rowCount: 1 });
    expect((await request(app).delete(`/api/matrix/saved-filters/${VALID}`)).status).toBe(204);

    const [revokeSql, revokeParams] = query.mock.calls[0];
    expect(revokeSql).toMatch(/UPDATE "MatrixShares"/);
    expect(revokeSql).toMatch(/"savedFilterId" = \$1 AND "revokedAt" IS NULL/);
    expect(revokeParams[0]).toBe(VALID);
    // Soft revoke — the usage history Admin reports on must survive the delete.
    expect(revokeSql).not.toMatch(/DELETE FROM "MatrixShares"/);
    expect(query.mock.calls[1][0]).toMatch(/DELETE FROM "SavedMatrixFilters"/);
  });

  it('DELETE 404 when the filter does not exist', async () => {
    query.mockResolvedValueOnce({ rowCount: 0 }).mockResolvedValueOnce({ rowCount: 0 });
    expect((await request(app).delete(`/api/matrix/saved-filters/${VALID}`)).status).toBe(404);
  });

  it('GET /matrix/default-filter returns the default row with its health', async () => {
    queryOne.mockResolvedValue({
      id: VALID, name: 'Default', isDefault: true,
      healthCheckedAt: '2026-12-10T15:26:19Z', healthCurrent: true, healthProblems: [],
      healthSubjectCount: 4956, healthResourceCount: 5386,
    });
    const res = await request(app).get('/api/matrix/default-filter');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: VALID, name: 'Default', isDefault: true,
      health: {
        status: 'ok', problems: [], subjectCount: 4956, resourceCount: 5386,
        checkedAt: '2026-12-10T15:26:19Z', tooLargeToOpen: true,
      },
    });
    expect(queryOne.mock.calls[0][0]).toMatch(/LEFT JOIN "SavedMatrixHealth" h ON h."savedFilterId" = f.id/);
    expect(queryOne.mock.calls[0][0]).toMatch(/WHERE f."isDefault" = true/);
  });

  it('GET /matrix/default-filter returns null when no matrix is the default', async () => {
    queryOne.mockResolvedValue(null);
    const res = await request(app).get('/api/matrix/default-filter');
    expect(res.status).toBe(200);
    expect(res.body).toBeNull();
  });
});

describe('matrix saved-filter history', () => {
  const ROW = {
    id: VALID, name: 'Sales', createdBy: 'wim@example.com', createdAt: '2026-03-01T10:00:00Z',
    updatedBy: 'anna@example.com', updatedAt: '2026-09-20T10:00:00Z',
  };

  it('400 on a malformed id, without touching the database', async () => {
    expect((await request(app).get('/api/matrix/saved-filters/nope/history')).status).toBe(400);
    expect(queryOne).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('404 for a matrix that does not exist, without reading history for it', async () => {
    queryOne.mockResolvedValue(null);
    expect((await request(app).get(`/api/matrix/saved-filters/${VALID}/history`)).status).toBe(404);
    expect(query).not.toHaveBeenCalled();
  });

  it('returns the row attribution with the trail built from its own history rows', async () => {
    queryOne.mockResolvedValue(ROW);
    query.mockResolvedValue({ rows: [
      { operation: 'U', changedAt: '2026-09-20T10:00:00Z', prevData: { name: 'Sales' }, rowData: { name: 'Sales EMEA', updatedBy: 'anna@example.com' } },
      // A re-save that only re-stamped the writer: recorded, but not an event.
      { operation: 'U', changedAt: '2026-09-15T10:00:00Z', prevData: { name: 'Sales', updatedBy: 'wim@example.com' }, rowData: { name: 'Sales', updatedBy: 'anna@example.com' } },
      { operation: 'I', changedAt: '2026-03-01T10:00:00Z', rowData: { name: 'Sales', createdBy: 'wim@example.com' } },
    ] });

    const res = await request(app).get(`/api/matrix/saved-filters/${VALID}/history`);
    expect(res.status).toBe(200);
    expect(res.body.createdBy).toBe('wim@example.com');
    expect(res.body.events).toEqual([
      {
        at: '2026-09-20T10:00:00Z', actor: 'anna@example.com', operation: 'changed',
        changes: [{ field: 'name', label: 'Name', from: 'Sales', to: 'Sales EMEA' }],
      },
      { at: '2026-03-01T10:00:00Z', actor: 'wim@example.com', operation: 'created', changes: [] },
    ]);

    const [sql, params] = query.mock.calls[0];
    // Scoped to THIS matrix in THIS table — an unscoped read would hand one
    // matrix's trail the renames of every other tracked entity.
    expect(sql).toMatch(/"tableName" = 'SavedMatrixFilters'/);
    expect(sql).toMatch(/"rowId" = \$1/);
    expect(sql).toMatch(/ORDER BY "changedAt" DESC/);
    expect(params).toEqual([VALID]);
  });

  it('reports a matrix with no recorded changes as an empty trail, not as an error', async () => {
    queryOne.mockResolvedValue(ROW);
    query.mockResolvedValue({ rows: [] });
    const res = await request(app).get(`/api/matrix/saved-filters/${VALID}/history`);
    expect(res.status).toBe(200);
    expect(res.body.events).toEqual([]);
    expect(res.body.createdBy).toBe('wim@example.com');
  });

  it('500 when the history read fails', async () => {
    queryOne.mockResolvedValue(ROW);
    query.mockRejectedValue(new Error('boom'));
    expect((await request(app).get(`/api/matrix/saved-filters/${VALID}/history`)).status).toBe(500);
  });
});
