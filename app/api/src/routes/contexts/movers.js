// GET /api/contexts/:id/movers — who joined and who left a unit of persons, what
// the joiners gained and the leavers lost shortly after, compared with the people
// who did not move, and who differs from the pattern (contexts/movers.js). The
// "timing" signal of the correlation API: it reads the HR source's employment
// history and the source's own log of membership changes.
//
// ?days (90, max 365): how long after a move a change counts; ?since (365, max
// 3650): how far back a move may lie; ?limit (50, max 200) patterns per direction;
// ?other: only the moves from (joiners) or to (leavers) that context.
// Not on a context owner's allow-list: analysts only, for now.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { useSql, UUID_RE } from './shared.js';
import { loadMovers } from '../../contexts/movers.js';
import { QUERY_CANCELED } from '../../contexts/resourceLinks.js';

const router = Router();

const named = (id) => (id ? db.queryOne(`SELECT id, "displayName" FROM "Contexts" WHERE id = $1`, [id]) : null);

router.get('/contexts/:id/movers', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.status(404).json({ error: 'SQL not configured' });
  try {
    const ctx = await db.queryOne(`SELECT id, "displayName", "targetType" FROM "Contexts" WHERE id = $1`, [req.params.id]);
    if (!ctx) return res.status(404).json({ error: 'Context not found' });
    if (ctx.targetType !== 'Identity') return res.status(400).json({ error: 'Movers are for a context of persons.' });
    const { error, rootId, other, ...out } = await loadMovers(db, ctx, req.query);
    if (error) return res.status(400).json({ error });
    const [tree, otherContext] = await Promise.all([named(rootId), named(other)]);
    if (other && !otherContext) return res.status(404).json({ error: 'The other context was not found' });
    res.json({
      context: { id: ctx.id, displayName: ctx.displayName },
      // Who the movers are compared with: everyone else under this root.
      tree: tree ? { id: tree.id, displayName: tree.displayName } : null,
      other: otherContext ? { id: otherContext.id, displayName: otherContext.displayName } : null,
      ...out,
    });
  } catch (err) {
    if (err.code === QUERY_CANCELED) return res.status(503).json({ error: 'Reading the movers of this context took too long. Try a shorter period.' });
    console.error('GET /contexts/:id/movers failed:', err.message);
    res.status(500).json({ error: 'Failed to load the movers' });
  }
});

export default router;
