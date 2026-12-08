// Turning a tag into an organizational unit or a logical application.
//
//   GET  /api/tags/:id/conversion   what this tag can become, and what uses it
//   POST /api/tags/:id/convert      { to, parentContextId?, name? }
//
// The rules live in contexts/tagConversion.js; this file reads the rows, writes
// the one UPDATE and keeps the member counts of both trees right. One way: no
// route turns a unit or an application back into a tag.

import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.js';
import { recalcMemberCountsForChain } from '../../contexts/memberCounts.js';
import { recordContextChange } from '../../contexts/activity.js';
import { conversionOptions, planConversion } from '../../contexts/tagConversion.js';
import { userOf } from '../../lib/userOf.js';
import { NOT_TAG_ROOT_SQL } from '../../lib/tagRoot.js';
import { WRITE_CONTEXT_PERMISSIONS } from '../contexts/shared.js';
import { useSql, db, UUID_RE } from './shared.js';
import { tagReferences } from './references.js';

const router = Router();
// The result is a context with people who answer for it, so this takes the
// right to build contexts — managing tags alone is not enough.
const writeContexts = requirePermission(...WRITE_CONTEXT_PERMISSIONS);

const TAG_SQL = `
  SELECT c.id, c."displayName", c."targetType", c."parentContextId", c."directMemberCount",
         EXISTS (SELECT 1 FROM "Contexts" k WHERE k."parentContextId" = c.id) AS "hasChildren"
    FROM "Contexts" c
   WHERE c.id = $1 AND c."contextType" = 'Tag' AND c.variant = 'manual' AND ${NOT_TAG_ROOT_SQL}`;

// The parent with its template: its own, or the nearest one up its tree (a
// child need not repeat its root's template). CYCLE stops a corrupt chain.
const PARENT_SQL = `
  WITH RECURSIVE up AS (
    SELECT id, "parentContextId", "contextCategory", 0 AS depth FROM "Contexts" WHERE id = $1
    UNION ALL
    SELECT p.id, p."parentContextId", p."contextCategory", up.depth + 1
      FROM "Contexts" p JOIN up ON p.id = up."parentContextId"
  ) CYCLE id SET "isCycle" USING "cyclePath"
  SELECT c.id, c."targetType", c."contextType",
         (SELECT "contextCategory" FROM up WHERE "contextCategory" IS NOT NULL ORDER BY depth LIMIT 1) AS category
    FROM "Contexts" c WHERE c.id = $1`;

function validId(req, res) {
  if (!useSql) { res.status(400).json({ error: 'SQL mode required' }); return null; }
  if (!UUID_RE.test(req.params.id)) { res.status(400).json({ error: 'Invalid tag ID' }); return null; }
  return req.params.id;
}

router.get('/tags/:id/conversion', async (req, res) => {
  try {
    const id = validId(req, res);
    if (id === null) return;
    const tag = await db.queryOne(TAG_SQL, [id]);
    if (!tag) return res.status(404).json({ error: 'Tag not found' });
    const references = await tagReferences([id]);
    res.json({
      id: tag.id,
      name: tag.displayName,
      targetType: tag.targetType,
      memberCount: tag.directMemberCount,
      hasChildren: tag.hasChildren,
      options: conversionOptions(tag.targetType),
      usedIn: references.get(id.toLowerCase()) || [],
    });
  } catch (err) {
    console.error('GET /tags/:id/conversion failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// The parent named in the body: null for the top level, the row, or an error.
async function readParent(parentContextId, tagId) {
  if (parentContextId === undefined || parentContextId === null) return { parent: null };
  if (typeof parentContextId !== 'string' || !UUID_RE.test(parentContextId)) return { error: { status: 400, message: 'Invalid parentContextId' } };
  if (parentContextId.toLowerCase() === tagId.toLowerCase()) return { error: { status: 400, message: 'A context cannot be its own parent' } };
  const parent = await db.queryOne(PARENT_SQL, [parentContextId]);
  if (!parent) return { error: { status: 400, message: 'Parent context not found' } };
  return { parent };
}

router.post('/tags/:id/convert', writeContexts, async (req, res) => {
  try {
    const id = validId(req, res);
    if (id === null) return;
    const body = req.body || {};
    const tag = await db.queryOne(TAG_SQL, [id]);
    if (!tag) return res.status(404).json({ error: 'Tag not found' });

    const read = await readParent(body.parentContextId, id);
    if (read.error) return res.status(read.error.status).json({ error: read.error.message });
    const plan = planConversion(tag, body, read.parent, tag.hasChildren);
    if (plan.error) return res.status(plan.error.status).json({ error: plan.error.message });

    const who = userOf(req);
    // Still a tag in the WHERE: two people converting the same tag at once
    // cannot both win. The colour was the tag's; the provenance stays readable.
    const { rows } = await db.query(
      `UPDATE "Contexts"
          SET "contextType" = $2, "contextCategory" = $3, "parentContextId" = $4, "displayName" = $5,
              "extendedAttributes" = (COALESCE("extendedAttributes", '{}'::jsonb) - 'tagColor')
                || jsonb_build_object('convertedFromTag', jsonb_build_object('by', $6::text, 'at', now()))
        WHERE id = $1 AND "contextType" = 'Tag'
        RETURNING id, "displayName", "targetType", "contextType", "contextCategory", "parentContextId"`,
      [id, plan.contextType, plan.contextCategory, plan.parentContextId, plan.displayName, who]);
    if (rows.length === 0) return res.status(409).json({ error: 'This tag was changed by someone else; reload and try again' });

    // The tag left the Tags tree and may have joined another: both chains recount.
    if (tag.parentContextId) await recalcMemberCountsForChain(tag.parentContextId);
    await recalcMemberCountsForChain(id);
    await recordContextChange(id, who);
    res.json(rows[0]);
  } catch (err) {
    console.error('POST /tags/:id/convert failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
