// GET /api/contexts/:id/resource-links — which resources belong to a unit of
// people: what its members hold far more often than everyone else in the same
// tree, each with a cautious link strength (contexts/resourceLinks.js). The
// "holding" signal of the correlation API; it reads today's data only.
//
// ?limit (50, max 200) links, strongest first; ?minShare (0.1): the least share
// of the members that must hold a resource before it is compared at all.
// Not on a context owner's allow-list: analysts only, for now.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { useSql, UUID_RE } from './shared.js';
import { loadResourceLinks, PEOPLE_TARGETS } from '../../contexts/resourceLinks.js';

const router = Router();

// PostgreSQL's "canceling statement due to statement timeout".
const QUERY_CANCELED = '57014';


router.get('/contexts/:id/resource-links', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.json({ context: null, tree: null, members: 0, others: 0, total: 0, links: [], truncated: false, candidatesTruncated: false });
  try {
    const ctx = await db.queryOne(`SELECT id, "displayName", "targetType" FROM "Contexts" WHERE id = $1`, [req.params.id]);
    if (!ctx) return res.status(404).json({ error: 'Context not found' });
    if (!PEOPLE_TARGETS.includes(ctx.targetType)) {
      return res.status(400).json({ error: 'Resource links are for a context of persons or accounts.' });
    }
    const { rootId, ...out } = await loadResourceLinks(db, ctx, req.query);
    const root = rootId ? await db.queryOne(`SELECT id, "displayName" FROM "Contexts" WHERE id = $1`, [rootId]) : null;
    res.json({
      context: { id: ctx.id, displayName: ctx.displayName, targetType: ctx.targetType },
      // Who the members are compared with: everyone else under this root.
      tree: root ? { id: root.id, displayName: root.displayName } : null,
      ...out,
    });
  } catch (err) {
    if (err.code === QUERY_CANCELED) {
      return res.status(503).json({ error: 'Comparing this context with its tree took too long. Try a smaller unit, or a higher minShare.' });
    }
    console.error('GET /contexts/:id/resource-links failed:', err.message);
    res.status(500).json({ error: 'Failed to load the resource links' });
  }
});

export default router;
