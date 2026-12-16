// GET /api/resources/:id/context-links — which contexts explain a resource: the
// units of persons or accounts, in every tree, whose members hold it far more
// often than the rest of their tree (contexts/contextLinks.js). The reverse of
// GET /api/contexts/:id/resource-links; today's data only.
//
// ?limit (50, max 200) links, strongest first; ?minShare (0.1): the least share
// of a context's members that must hold the resource.
// Not on a context owner's allow-list: analysts only, for now.
//
// It lives with the contexts routes, beside its sibling, although the path starts
// with /resources: both are one documented surface (openapi.yaml), and the
// resources router is the read API the spec leaves out.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { useSql, UUID_RE } from './shared.js';
import { loadContextLinks } from '../../contexts/contextLinks.js';
import { QUERY_CANCELED } from '../../contexts/resourceLinks.js';

const router = Router();

router.get('/resources/:id/context-links', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.json({ resource: null, holders: { persons: 0, accounts: 0 }, total: 0, links: [], truncated: false, candidatesTruncated: false });
  try {
    const resource = await db.queryOne(
      `SELECT id, "displayName", "resourceType" FROM "Resources" WHERE id = $1 AND "deletedAt" IS NULL`, [req.params.id]);
    if (!resource) return res.status(404).json({ error: 'Resource not found' });
    res.json({ resource, ...(await loadContextLinks(db, resource.id, req.query)) });
  } catch (err) {
    if (err.code === QUERY_CANCELED) {
      return res.status(503).json({ error: 'Comparing this resource with the contexts took too long.' });
    }
    console.error('GET /resources/:id/context-links failed:', err.message);
    res.status(500).json({ error: 'Failed to load the context links' });
  }
});

export default router;
