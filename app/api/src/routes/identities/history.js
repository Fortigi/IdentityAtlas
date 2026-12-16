// GET /api/identities/:id/history — the history of one person: their employment
// periods as the HR source states them, and the access periods of their accounts
// as the source's own log records them (history/personHistory.js).
//
// It differs from /identities/:id/timeline, which lists what Identity Atlas
// itself noticed between two syncs. This one reads sourced evidence: dates the
// source states, reaching back as far as the source's history does.
//
// Not on a context owner's allow-list: analysts only, for now.

import { Router } from 'express';
import { useSql, db, UUID_RE } from './shared.js';
import { loadPersonHistory } from '../../history/personHistory.js';

const router = Router();

router.get('/identities/:id/history', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid identity ID' });
  if (!useSql) return res.status(404).json({ error: 'SQL not configured' });
  try {
    const person = await db.queryOne(`SELECT id, "displayName" FROM "Identities" WHERE id = $1`, [req.params.id]);
    if (!person) return res.status(404).json({ error: 'Identity not found' });
    res.json({ person, ...(await loadPersonHistory(db, person.id)) });
  } catch (err) {
    console.error('GET /identities/:id/history failed:', err.message);
    res.status(500).json({ error: 'Failed to load the history' });
  }
});

export default router;
