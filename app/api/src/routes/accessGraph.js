// GET /api/access-graph/:kind/:id — the access graph around one node.
//
// kind = resource | principal | identity. Returns the real nodes and typed
// relationships around it (src/accessGraph/), walked `depth` rings out:
//   ?depth=1..4       rings on each side (default 2)
//   ?direction=both|up|down   up = who ends up with it, down = what it gives
//   ?persons=true     also draw the person behind each account
// plus, for a resource, how many accounts hold it by assignment type, since the
// graph folds crowds into clusters and leaves derived Indirect rows out.
// Asked for an ownership record (GroupOwnership, …), it is centred on the
// resource the record is about and says so in `ownershipRecord`.
//
// Behind the experimental `accessGraph` flag (gated per route, not on the shared
// /api mount). Not open to context owners yet: the owner scope refuses paths it
// does not list, and their pages keep the relationship graph they have.

import { Router } from 'express';
import { UUID_RE } from './details/shared.js';
import { requireFeature } from '../featureFlags.js';
import * as db from '../db/connection.js';
import { buildAccessGraph, DIRECTIONS } from '../accessGraph/build.js';
import { nodeKey } from '../accessGraph/edges.js';
import { sqlLoaders } from '../accessGraph/queries.js';
import { fetchMemberBreakdown } from './resources/detail.js';

const router = Router();
const KINDS = new Set(['resource', 'principal', 'identity']);

// Validated query options, or an error string.
export function parseGraphQuery(query) {
  const depth = query.depth === undefined ? 2 : Number(query.depth);
  if (!Number.isInteger(depth) || depth < 1 || depth > 4) return { error: 'depth must be 1 to 4' };
  const direction = query.direction ?? 'both';
  if (!DIRECTIONS.includes(direction)) return { error: `direction must be one of ${DIRECTIONS.join(', ')}` };
  return { depth, direction, persons: query.persons === 'true' };
}

router.get('/access-graph/:kind/:id', requireFeature('accessGraph'), async (req, res) => {
  const { kind, id } = req.params;
  if (!KINDS.has(kind)) return res.status(400).json({ error: 'Unknown kind' });
  if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Invalid ID format' });
  const opts = parseGraphQuery(req.query);
  if (opts.error) return res.status(400).json({ error: opts.error });
  try {
    const graph = await buildAccessGraph({ focus: nodeKey(kind, id), ...opts }, sqlLoaders);
    if (!graph) return res.status(404).json({ error: 'Not found' });
    // The holders of the resource drawn at the centre: for an ownership record, the resource it is about.
    const centreId = graph.nodes.find(n => n.key === graph.focus).id;
    const summary = kind === 'resource'
      ? (await fetchMemberBreakdown(await db.getPool(), res, centreId)).assignmentByType
      : null;
    res.json({ ...graph, summary });
  } catch (err) {
    console.error('GET /access-graph failed:', err.message);
    res.status(500).json({ error: 'Failed to build the access graph' });
  }
});

export default router;
