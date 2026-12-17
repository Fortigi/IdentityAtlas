// GET /api/contexts/:id/grouped-units — the units under a grouping of an
// uploaded list ("Active › Quality Assurance", a context whose
// extendedAttributes.groupedBy names the column it groups by;
// contexts/upload/levels.js). A grouping has no members of its own: its page
// lists the units under it instead, each with how many members it has, who is
// Accountable and Responsible for it, and the role names its members have
// there (ContextMembers.roleNames), most used first. Groupings deeper down are
// passed through, not listed. For a context owner the id must be in their scope
// (auth/contextOwnerScope.js), like the other reads of one context.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { useSql, UUID_RE } from './shared.js';

const router = Router();
export const MAX_GROUPED_UNITS = 500;

// Every descendant (CYCLE guard as in read.js) that is not itself a grouping.
export const GROUPED_UNITS_SQL = `
  WITH RECURSIVE subtree AS (
    SELECT id FROM "Contexts" WHERE id = $1
    UNION ALL
    SELECT c.id FROM "Contexts" c JOIN subtree s ON c."parentContextId" = s.id
  ) CYCLE id SET "isCycle" USING "cyclePath"
  SELECT c.id, c."displayName", c."directMemberCount"::int AS "members",
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object('role', r.role, 'name', COALESCE(p."displayName", i."displayName"))
                            ORDER BY r.role, COALESCE(p."displayName", i."displayName"))
             FROM "ContextRoles" r
             LEFT JOIN "Principals" p ON p.id = r."principalId"
             LEFT JOIN "Identities" i ON i.id = r."identityId"
            WHERE r."contextId" = c.id
         ), '[]'::jsonb) AS "answers",
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object('name', x.name, 'members', x.n) ORDER BY x.n DESC, x.name)
             FROM (SELECT rn.name, COUNT(DISTINCT cm."memberId")::int AS n
                     FROM "ContextMembers" cm
                    CROSS JOIN LATERAL jsonb_array_elements_text(cm."roleNames") AS rn(name)
                    WHERE cm."contextId" = c.id AND jsonb_typeof(cm."roleNames") = 'array'
                    GROUP BY rn.name) x
         ), '[]'::jsonb) AS "roles"
    FROM "Contexts" c
    JOIN (SELECT DISTINCT id FROM subtree) s ON s.id = c.id
   WHERE c.id <> $1
     AND c."extendedAttributes"->>'groupedBy' IS NULL
   ORDER BY c."displayName", c.id
   LIMIT ${MAX_GROUPED_UNITS + 1}`;

// The rows as the page reads them: Accountable and Responsible apart, and
// whether the list was cut.
export function shapeGroupedUnits(rows) {
  const names = (answers, role) => answers.filter(a => a.role === role).map(a => a.name);
  return {
    data: rows.slice(0, MAX_GROUPED_UNITS).map(r => ({
      id: r.id, displayName: r.displayName, members: r.members ?? 0,
      accountable: names(r.answers ?? [], 'Accountable'), responsible: names(r.answers ?? [], 'Responsible'),
      roles: r.roles ?? [],
    })),
    truncated: rows.length > MAX_GROUPED_UNITS,
  };
}

router.get('/contexts/:id/grouped-units', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.json({ data: [], truncated: false });
  try {
    const { rows } = await db.query(GROUPED_UNITS_SQL, [req.params.id]);
    res.json(shapeGroupedUnits(rows));
  } catch (err) {
    console.error('GET /contexts/:id/grouped-units failed:', err.message);
    res.status(500).json({ error: 'Failed to load the units in this group' });
  }
});

export default router;
