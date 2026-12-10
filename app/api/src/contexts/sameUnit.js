// The contexts linked SameUnitAs to each of a set of contexts — the same unit
// held as another kind of member (a project's people, its accounts, its
// resources). Read for the left pane, which draws one tree per unit: the roots
// list and a subtree carry, per context, `sameUnitAs: [{ id, targetType,
// displayName, totalMemberCount }]` (empty when none).
//
// One query for the whole set, either direction of the link.

export const SAME_UNIT_SQL = `
  SELECT x.of, o.id, o."targetType", o."displayName", o."totalMemberCount"
    FROM (
      SELECT r."contextId" AS of, r."relatedContextId" AS other FROM "ContextRelationships" r
       WHERE r."relationshipType" = 'SameUnitAs' AND r."contextId" = ANY($1::uuid[])
      UNION
      SELECT r."relatedContextId", r."contextId" FROM "ContextRelationships" r
       WHERE r."relationshipType" = 'SameUnitAs' AND r."relatedContextId" = ANY($1::uuid[])
    ) x
    JOIN "Contexts" o ON o.id = x.other
   ORDER BY o."targetType", o.id`;

/** Sets row.sameUnitAs on every row (mutates; returns the rows). */
export async function withSameUnit(db, rows) {
  if (!rows?.length) return rows;
  const linked = new Map();
  const r = await db.query(SAME_UNIT_SQL, [rows.map(row => row.id)]);
  for (const { of, ...other } of r.rows) {
    if (!linked.has(of)) linked.set(of, []);
    linked.get(of).push(other);
  }
  for (const row of rows) row.sameUnitAs = linked.get(row.id) ?? [];
  return rows;
}
