// GET /api/contexts/:id/role-names — the role names the members of a context
// have there (ContextMembers.roleNames, migration 125), with how many members
// have each: [{ name, members }], most used first. ?includeChildren=true counts
// the whole subtree, a member counted once per name. Backs the matrix's
// "as role" choice on a context condition: "every Project manager of the
// running projects". For a context owner the id must be in their scope
// (auth/contextOwnerScope.js), like the members read it summarises.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { useSql, UUID_RE } from './shared.js';

const router = Router();
export const MAX_ROLE_NAMES_LISTED = 200;

// The context alone, or it and every descendant (CYCLE guard as in read.js).
export function roleNamesSql(includeChildren) {
  const scope = includeChildren
    ? `WITH RECURSIVE subtree AS (
         SELECT id FROM "Contexts" WHERE id = $1
         UNION ALL
         SELECT c.id FROM "Contexts" c JOIN subtree s ON c."parentContextId" = s.id
       ) CYCLE id SET "isCycle" USING "cyclePath"
       SELECT id FROM subtree`
    : 'SELECT $1::uuid';
  return `
    SELECT r.name, COUNT(DISTINCT cm."memberId")::int AS members
      FROM "ContextMembers" cm
     CROSS JOIN LATERAL jsonb_array_elements_text(cm."roleNames") AS r(name)
     WHERE cm."contextId" IN (${scope})
       AND jsonb_typeof(cm."roleNames") = 'array'
     GROUP BY r.name
     ORDER BY members DESC, r.name
     LIMIT ${MAX_ROLE_NAMES_LISTED}`;
}

router.get('/contexts/:id/role-names', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.json({ data: [] });
  try {
    const { rows } = await db.query(roleNamesSql(req.query.includeChildren === 'true'), [req.params.id]);
    res.json({ data: rows });
  } catch (err) {
    console.error('GET /contexts/:id/role-names failed:', err.message);
    res.status(500).json({ error: 'Failed to load the role names' });
  }
});

export default router;
