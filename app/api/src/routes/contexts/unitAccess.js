// GET /api/contexts/:id/unit-access — what the people of a unit hold of the
// unit's own resources (contexts/unitAccess.js): the overview of a project, its
// people down with their role in it, its resources across, and per resource how
// many people outside the project hold it too. For a context owner the id must
// be in their scope (auth/contextOwnerScope.js), like the team overview.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { useSql, UUID_RE } from './shared.js';
import { loadUnitAccess } from '../../contexts/unitAccess.js';

const router = Router();

router.get('/contexts/:id/unit-access', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.json({ resourceContexts: [], people: [], resources: [], holdings: {}, others: {}, unheld: 0, truncated: false });
  try {
    res.json(await loadUnitAccess(db, req.params.id));
  } catch (err) {
    console.error('GET /contexts/:id/unit-access failed:', err.message);
    res.status(500).json({ error: 'Failed to load what the people hold of this unit\'s resources' });
  }
});

export default router;
