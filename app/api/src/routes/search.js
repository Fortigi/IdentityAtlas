// GET /api/search?q=… — the "Search anything" box on the Home page.
//
// Everything a reader can open, in one answer grouped by kind (see
// search/globalSearch.js). Read data is enough; a context owner, whose
// requests go through their own allow-list, does not reach this route.

import { Router } from 'express';
import * as db from '../db/connection.js';
import { requirePermission } from '../middleware/auth.js';
import { listAllReports } from '../reports/registry.js';
import { globalSearch, normalizeTerm } from '../search/globalSearch.js';

const router = Router();

router.get('/search', requirePermission('data.read'), async (req, res) => {
  const term = normalizeTerm(req.query.q);
  if (!term) return res.status(400).json({ error: 'Type at least two characters to search' });
  if (process.env.USE_SQL !== 'true') return res.status(503).json({ error: 'SQL not configured' });
  try {
    const result = await globalSearch(db.query, term, { listReports: listAllReports });
    res.json({ q: term, ...result });
  } catch (err) {
    console.error('GET /search failed:', err.message);
    res.status(500).json({ error: 'Search failed' });
  }
});

export default router;
