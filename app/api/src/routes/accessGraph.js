// GET /api/access-graph/:kind/:id — the access graph around one node.
//
// kind = resource | principal | identity | context. Returns the real nodes and typed
// relationships around it (src/accessGraph/), walked `depth` rings out:
//   ?depth=1..4       rings on each side (default 2; a context owner 1..2)
//   ?direction=both|up|down   up = who ends up with it, down = what it gives
//   ?persons=true     also draw the person behind each account
// plus, for a resource, how many accounts hold it by assignment type, since the
// graph folds crowds into clusters and leaves derived Indirect rows out.
// Asked for an ownership record (GroupOwnership, …), it is centred on the
// resource the record is about and says so in `ownershipRecord`.
//
// Behind the experimental `accessGraph` flag (gated per route, not on the shared
// /api mount). A context owner may read the graph of an object they may open
// (auth/ownerAccess/endpoints.js lists these paths): every node, card member and
// holding in the answer is marked with whether they may open it, as on their
// other detail pages.
//
// GET /api/access-graph/:kind/:id/cluster lists every member of one stacked card.
// GET /api/access-graph/principal/:id/holdings lists everything one account holds.

import { Router } from 'express';
import { UUID_RE } from './details/shared.js';
import { requireFeature } from '../featureFlags.js';
import * as db from '../db/connection.js';
import { buildAccessGraph, clusterMembers, DIRECTIONS } from '../accessGraph/build.js';
import { nodeKey, REL_TYPES } from '../accessGraph/edges.js';
import { sqlLoaders, loadHoldingRows } from '../accessGraph/queries.js';
import { accountHoldings } from '../accessGraph/holdings.js';
import { loadGrantUsage } from '../usage/grantUsage.js';
import { fetchMemberBreakdown } from './resources/detail.js';

const router = Router();
const KINDS = new Set(['resource', 'principal', 'identity', 'context']);
const MEMBER_KINDS = new Set(['resource', 'principal', 'identity', 'context']);

// The kind and id in the path, or a 400 message.
function nodeError({ kind, id }) {
  if (!KINDS.has(kind)) return 'Unknown kind';
  if (!UUID_RE.test(id)) return 'Invalid ID format';
  return null;
}

// The deepest graph a reader may ask for. A context owner stops at two rings:
// further out it would name more objects outside their scope than any of their
// other pages do (their pages show one step from what they may open).
export const MAX_DEPTH = 4;
export const OWNER_MAX_DEPTH = 2;

// Validated query options, or an error string.
export function parseGraphQuery(query, { maxDepth = MAX_DEPTH } = {}) {
  const depth = query.depth === undefined ? 2 : Number(query.depth);
  if (!Number.isInteger(depth) || depth < 1 || depth > maxDepth) return { error: `depth must be 1 to ${maxDepth}` };
  const direction = query.direction ?? 'both';
  if (!DIRECTIONS.includes(direction)) return { error: `direction must be one of ${DIRECTIONS.join(', ')}` };
  return { depth, direction, persons: query.persons === 'true' };
}

router.get('/access-graph/:kind/:id', requireFeature('accessGraph'), async (req, res) => {
  const { kind, id } = req.params;
  const bad = nodeError(req.params);
  if (bad) return res.status(400).json({ error: bad });
  const opts = parseGraphQuery(req.query, { maxDepth: req.user?.contextOwner ? OWNER_MAX_DEPTH : MAX_DEPTH });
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

// GET /api/access-graph/:kind/:id/cluster?side=up|down&rel=<relation>[&kind=<member kind>]
// Every member of the stacked card on this node: the accounts that hold it by
// `rel` (side=up) or the resources it holds by `rel` (side=down), by name, for
// the list and CSV export under the graph. `kind` picks the members' kind where
// one node has several crowds on one relation (a context's accounts and resources).
router.get('/access-graph/:kind/:id/cluster', requireFeature('accessGraph'), async (req, res) => {
  const bad = nodeError(req.params);
  if (bad) return res.status(400).json({ error: bad });
  const { side, rel, kind } = req.query;
  if (side !== 'up' && side !== 'down') return res.status(400).json({ error: 'side must be up or down' });
  if (!REL_TYPES.includes(rel)) return res.status(400).json({ error: 'Unknown relation' });
  if (kind !== undefined && !MEMBER_KINDS.has(kind)) return res.status(400).json({ error: 'Unknown member kind' });
  try {
    res.json(await clusterMembers({ anchor: nodeKey(req.params.kind, req.params.id), side, rel, kind }, sqlLoaders));
  } catch (err) {
    console.error('GET /access-graph cluster failed:', err.message);
    res.status(500).json({ error: 'Failed to list the cluster' });
  }
});

// GET /api/access-graph/principal/:id/holdings
// Everything one account holds, each with how she has it (direct, via a
// business role, through a nested group, eligible, owner) and through what:
// the list, its filters and the CSV export under the graph. A permission also
// says whether it is used (usage/grantUsage.js): the one piece of usage a context
// owner may see, the conclusion per grant and not a colleague's activity.
router.get('/access-graph/principal/:id/holdings', requireFeature('accessGraph'), async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  try {
    res.json(await accountHoldings(req.params.id, loadHoldingRows, loadGrantUsage));
  } catch (err) {
    console.error('GET /access-graph holdings failed:', err.message);
    res.status(500).json({ error: 'Failed to list what the account holds' });
  }
});

export default router;
