// GET /api/contexts/:id/reevaluation — access to re-evaluate: what former members
// of a unit of persons still hold that is strongly linked to the unit and that no
// other unit of theirs explains (contexts/reevaluation.js). A signal for a
// reviewer, with its evidence; nothing is stored or changed.
//
// ?grace (30, 0–365): days after leaving before a holding is flagged; ?level
// ('strong'; 'moderate' includes moderately linked resources); ?limit (50, max 200).
// Not on a context owner's allow-list: analysts only, for now.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { useSql, UUID_RE } from './shared.js';
import { loadReevaluation } from '../../contexts/reevaluation.js';
import { QUERY_CANCELED } from '../../contexts/resourceLinks.js';

const router = Router();

router.get('/contexts/:id/reevaluation', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.status(404).json({ error: 'SQL not configured' });
  try {
    const ctx = await db.queryOne(`SELECT id, "displayName", "targetType" FROM "Contexts" WHERE id = $1`, [req.params.id]);
    if (!ctx) return res.status(404).json({ error: 'Context not found' });
    if (ctx.targetType !== 'Identity') return res.status(400).json({ error: 'Access to re-evaluate is for a context of persons.' });
    const { error, rootId, ...out } = await loadReevaluation(db, ctx, req.query);
    if (error) return res.status(400).json({ error });
    const tree = rootId ? await db.queryOne(`SELECT id, "displayName" FROM "Contexts" WHERE id = $1`, [rootId]) : null;
    res.json({
      context: { id: ctx.id, displayName: ctx.displayName },
      // The tree the unit's links were measured in.
      tree: tree ? { id: tree.id, displayName: tree.displayName } : null,
      ...out,
    });
  } catch (err) {
    if (err.code === QUERY_CANCELED) return res.status(503).json({ error: 'Working out what to re-evaluate took too long. Try a smaller unit.' });
    console.error('GET /contexts/:id/reevaluation failed:', err.message);
    res.status(500).json({ error: 'Failed to load the access to re-evaluate' });
  }
});

export default router;
