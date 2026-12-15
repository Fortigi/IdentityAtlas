// Saved matrix filters CRUD + the org-wide default filter.
//
// Extracted verbatim from routes/matrix.js as part of splitting that god-module
// (audit finding Q1). Mounted by routes/matrix.js via `router.use(...)`, so the
// public paths are unchanged: /api/matrix/saved-filters[/...] and
// /api/matrix/default-filter.
//
// Org-wide visibility is intentional (see migration 023): every signed-in
// analyst can list, load, rename, and delete every saved filter. fgr_ read
// tokens cannot reach these (the auth middleware is GET-only for them) and every
// write is attributed via createdBy/updatedBy.

import { Router } from 'express';
import { randomUUID } from 'crypto';
import * as db from '../../db/connection.js';
import { UUID_RE } from '../../matrix/filterSql.js';
import { savedMatrixShape } from './shareLinking.js';
import { savedMatrixHistory } from './savedFilterHistory.js';
import { USAGE_COLUMNS, USAGE_JOIN, RECORD_OPEN_SQL } from './savedFilterUsage.js';
import {
  HEALTH_COLUMNS, HEALTH_JOIN, withHealth, checkSavedMatrices, checkSavedMatrixSoon,
} from './savedFilterHealth.js';

const router = Router();
const useSql = process.env.USE_SQL === 'true';

function getActor(req) {
  return (req.user && (req.user.email || req.user.upn || req.user.name)) || 'unknown';
}

router.get('/matrix/saved-filters', async (req, res) => {
  if (!useSql) return res.json([]);
  try {
    // `shared` / `recipientCount` ride along (#1202) so the matrix bar and the
    // wizard can show a saved matrix's shared state without a second round
    // trip. Deliberately counts only — WHO it is shared with is `data.share`
    // information and stays behind GET /api/matrix/shares. Everyone who can
    // edit an org-wide saved matrix needs to know that recipients will see it.
    //
    // `mine` is decided here, against the same actor string a save is
    // attributed to, so the list's "Only mine" filter never has to guess in the
    // browser which of a user's names the server wrote into createdBy.
    const r = await db.query(`
      SELECT f.id, f."name", f."description", f."filter", f."isDefault",
             f."createdBy", f."createdAt", f."updatedBy", f."updatedAt",
             (f."createdBy" = $1) AS "mine",
             (sh.id IS NOT NULL) AS "shared",
             COALESCE(sh."recipientCount", 0)::int AS "recipientCount",${USAGE_COLUMNS},${HEALTH_COLUMNS}
        FROM "SavedMatrixFilters" f
        LEFT JOIN LATERAL (
          SELECT s.id,
                 (SELECT COUNT(*) FROM "MatrixShareRecipients" r WHERE r."shareId" = s.id) AS "recipientCount"
            FROM "MatrixShares" s
           WHERE s."savedFilterId" = f.id AND s."revokedAt" IS NULL
           LIMIT 1
        ) sh ON TRUE${USAGE_JOIN}${HEALTH_JOIN}
       ORDER BY LOWER(f."name")
    `, [getActor(req)]);
    res.json(r.rows.map(withHealth));
  } catch (err) {
    console.error('GET matrix/saved-filters failed:', err.message);
    res.status(500).json({ error: 'Failed to list saved filters' });
  }
});

router.post('/matrix/saved-filters', async (req, res) => {
  if (!useSql) return res.status(503).json({ error: 'SQL not configured' });
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 200) : '';
  const description = typeof body.description === 'string' ? body.description.slice(0, 1000) : null;
  if (!name) return res.status(400).json({ error: 'name is required' });
  if (!body.filter || typeof body.filter !== 'object') return res.status(400).json({ error: 'filter is required' });

  try {
    const id = randomUUID();
    const actor = getActor(req);
    await db.query(
      `INSERT INTO "SavedMatrixFilters" (id, "name", "description", "filter", "createdBy", "updatedBy")
       VALUES ($1, $2, $3, $4, $5, $5)`,
      [id, name, description, savedMatrixShape(body.filter), actor],
    );
    const row = await db.queryOne(`SELECT * FROM "SavedMatrixFilters" WHERE id = $1`, [id]);
    res.status(201).json(row);
    checkSavedMatrixSoon(id);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: `A filter named "${name}" already exists` });
    }
    console.error('POST matrix/saved-filters failed:', err.message);
    res.status(500).json({ error: 'Failed to save filter' });
  }
});

router.put('/matrix/saved-filters/:id', async (req, res) => {
  if (!useSql) return res.status(503).json({ error: 'SQL not configured' });
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
  const body = req.body || {};
  const sets = [];
  const params = [];
  const push = (col, val) => { params.push(val); sets.push(`"${col}" = $${params.length}`); };

  if (typeof body.name === 'string') push('name', body.name.trim().slice(0, 200));
  if (typeof body.description === 'string' || body.description === null) {
    push('description', body.description ? body.description.slice(0, 1000) : null);
  }
  if (body.filter && typeof body.filter === 'object') push('filter', savedMatrixShape(body.filter));
  if (typeof body.isDefault === 'boolean') push('isDefault', body.isDefault);
  if (sets.length === 0) return res.status(400).json({ error: 'No updatable fields' });

  push('updatedBy', getActor(req));
  push('updatedAt', new Date());
  params.push(req.params.id);
  try {
    const r = await db.query(
      `UPDATE "SavedMatrixFilters" SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params,
    );
    if (r.rowCount === 0) return res.status(404).json({ error: 'Filter not found' });
    res.json(r.rows[0]);
    // Any change moves updatedAt, which makes the stored check stale — even a
    // rename. Re-check rather than leave the matrix reading "not checked".
    checkSavedMatrixSoon(req.params.id);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A filter with that name already exists' });
    }
    console.error('PUT matrix/saved-filters/:id failed:', err.message);
    res.status(500).json({ error: 'Failed to update filter' });
  }
});

router.delete('/matrix/saved-filters/:id', async (req, res) => {
  if (!useSql) return res.status(503).json({ error: 'SQL not configured' });
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
  try {
    // Deleting a shared matrix revokes its link in the same transaction
    // (#1202), so a recipient is never left holding a link to something that no
    // longer exists. The share row itself survives — the usage history is what
    // Admin's "shared but never used" view is for — it just goes revoked, and
    // the FK drops its pointer to the deleted matrix.
    const rowCount = await db.tx(async (client) => {
      await client.query(
        `UPDATE "MatrixShares"
            SET "revokedAt" = COALESCE("revokedAt", now()),
                "revokedBy" = COALESCE("revokedBy", $2)
          WHERE "savedFilterId" = $1 AND "revokedAt" IS NULL`,
        [req.params.id, getActor(req)],
      );
      const r = await client.query(`DELETE FROM "SavedMatrixFilters" WHERE id = $1`, [req.params.id]);
      return r.rowCount;
    });
    if (rowCount === 0) return res.status(404).json({ error: 'Filter not found' });
    res.status(204).end();
  } catch (err) {
    console.error('DELETE matrix/saved-filters/:id failed:', err.message);
    res.status(500).json({ error: 'Failed to delete filter' });
  }
});

// ─── POST /api/matrix/saved-filters/check ───────────────────────────
//
// Check every saved matrix now, and answer with the tally once done. The same
// check runs by itself after each crawl and when a matrix is saved; this is for
// the analyst who has just deleted a context and wants to see what that broke.
// A check runs two COUNTs per saved matrix, so a request that comes in while one
// is running waits for that run and gets its tally instead of starting another.
let runningCheck = null;
export function checkAllOnce() {
  runningCheck ??= checkSavedMatrices().finally(() => { runningCheck = null; });
  return runningCheck;
}

router.post('/matrix/saved-filters/check', async (req, res) => {
  if (!useSql) return res.json({ checked: 0, broken: 0, empty: 0 });
  try {
    res.json(await checkAllOnce());
  } catch (err) {
    console.error('POST matrix/saved-filters/check failed:', err.message);
    res.status(500).json({ error: 'Failed to check the saved matrices' });
  }
});

// ─── POST /api/matrix/saved-filters/:id/opened ──────────────────────
//
// "Somebody opened this matrix." Called by the UI when a saved matrix becomes
// the one on screen; the list reads it back as "last opened". Deliberately not
// a side effect of loading the list or of the data query: the first would count
// looking at the list as using every matrix on it, the second every refresh.
router.post('/matrix/saved-filters/:id/opened', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
  if (!useSql) return res.status(204).end();
  try {
    const r = await db.query(RECORD_OPEN_SQL, [req.params.id, getActor(req)]);
    if (r.rowCount === 0) return res.status(404).json({ error: 'Filter not found' });
    res.status(204).end();
  } catch (err) {
    console.error('POST matrix/saved-filters/:id/opened failed:', err.message);
    res.status(500).json({ error: 'Failed to record the open' });
  }
});

// ─── GET /api/matrix/saved-filters/:id/history ──────────────────────
//
// Who created this matrix, who has changed it since, and what they changed.
// A saved matrix is org-wide, so "it used to work" needs an addressable answer;
// migration 069 records the trail and savedFilterHistory.js reads it.
//
// The row's own createdBy/updatedBy ride along because history is FORWARD-ONLY:
// a matrix saved before 069 has no events at all, and its header must still be
// able to say who first saved it.
const HISTORY_LIMIT = 200;

router.get('/matrix/saved-filters/:id/history', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
  if (!useSql) return res.json({ id: req.params.id, events: [] });
  try {
    const row = await db.queryOne(
      `SELECT id, "name", "createdBy", "createdAt", "updatedBy", "updatedAt"
         FROM "SavedMatrixFilters" WHERE id = $1`,
      [req.params.id],
    );
    if (!row) return res.status(404).json({ error: 'Filter not found' });
    const r = await db.query(
      `SELECT operation, "changedAt", "rowData", "prevData"
         FROM "_history"
        WHERE "tableName" = 'SavedMatrixFilters' AND "rowId" = $1
        ORDER BY "changedAt" DESC, id DESC
        LIMIT ${HISTORY_LIMIT}`,
      [req.params.id],
    );
    res.json({ ...row, events: savedMatrixHistory(r.rows) });
  } catch (err) {
    console.error('GET matrix/saved-filters/:id/history failed:', err.message);
    res.status(500).json({ error: 'Failed to load matrix history' });
  }
});

// ─── Default filter (auto-apply on first Matrix visit) ──────────────

router.get('/matrix/default-filter', async (req, res) => {
  if (!useSql) return res.json(null);
  try {
    // Health rides along so the Matrix tab can decline to open a default that
    // has grown too large to render (`health.tooLargeToOpen`, #1859).
    const row = await db.queryOne(
      `SELECT f.id, f."name", f."description", f."filter", f."isDefault",
              f."createdBy", f."createdAt", f."updatedBy", f."updatedAt",${HEALTH_COLUMNS}
         FROM "SavedMatrixFilters" f${HEALTH_JOIN}
        WHERE f."isDefault" = true LIMIT 1`
    );
    res.json(row ? withHealth(row) : null);
  } catch (err) {
    console.error('GET matrix/default-filter failed:', err.message);
    res.status(500).json({ error: 'Failed to fetch default filter' });
  }
});

export default router;
