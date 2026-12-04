// Widen the matrix's resource axis along group grants.
//
// The resource filter ANDs its include conditions, so it can name a set of
// resources ("every Azure role") but not "those resources AND the groups that
// give access to them": filtering on the Azure types drops the groups, and
// filtering on groups lists every group in the tenant. Yet a group that holds
// an Azure role is exactly the row that shows WHO gets that role through it —
// a group is never a matrix column, so its members only appear on its own row.
//
// Two opt-in directions, each followed through any depth of group nesting:
//
//   includeGrantingGroups   (up)   — the groups that hold an in-scope resource,
//                                    and the groups nested inside those.
//   includeGrantedResources (down) — the resources an in-scope group holds, and
//                                    what the groups it is a member of hold.
//
// A grant held BY a resource is a ResourceAssignments row whose principalId is
// that resource's id (a group as the principal). The holder is matched on the
// Resources row rather than on principalType, because sources spell a group
// principal differently ('#microsoft.graph.group' from Entra, 'Group' from
// Azure RM). UNION in the recursive terms makes cycles in group nesting safe:
// a row already found is never produced again, so the walk ends.
//
// Both directions start from the analyst's own scope only — "down" is not run
// from what "up" found, which would pull in every other grant of every holder
// group. Excludes are applied to the widened set as well, so excluding a group
// still removes it after it was reached, and the default-hidden resource types
// stay hidden.

const LIVE = '"deletedAt" IS NULL';

// Which directions a (parsed) matrix filter asks for. Strict `=== true`, like
// the matrix's other content flags: a stray truthy value must not widen the
// axis while the wizard shows the box unticked.
export function relatedAccessOf(filter) {
  return {
    up: filter?.includeGrantingGroups === true,
    down: filter?.includeGrantedResources === true,
  };
}

export function wantsRelatedAccess(filter) {
  const { up, down } = relatedAccessOf(filter);
  return up || down;
}

// The recursive walk for one direction. `from` is the column of the edge row
// that points at a resource already in the set, `to` the one that is added.
// `requireHolderResource` keeps only principals that are resources themselves
// (groups) — every user who holds the resource is a principal too, and must not
// be mistaken for a row.
function walkCte(name, { from, to, requireHolderResource }) {
  const holder = requireHolderResource
    ? `JOIN "Resources" h ON h.id = ra."${to}" AND h.${LIVE}`
    : '';
  return `${name}(id) AS (
      SELECT ra."${to}" FROM "ResourceAssignments" ra ${holder}
       WHERE ra.${LIVE} AND ra."${from}" IN (SELECT id FROM base)
      UNION
      SELECT ra."${to}" FROM "ResourceAssignments" ra ${holder}
        JOIN ${name} w ON ra."${from}" = w.id
       WHERE ra.${LIVE}
    )`;
}

/**
 * Wrap a rendered resource fragment so it also covers the related resources.
 *
 * @param {string} baseSql    the analyst's resource fragment — `(SELECT id FROM "Resources" WHERE …)`
 * @param {string|null} keepSql  a fragment every widened row must also be in
 *                               (the excludes + default visibility), or null
 * @param {{up: boolean, down: boolean}} directions
 * @returns {string} a fragment of the same shape, usable as `id IN <fragment>`
 */
export function relatedAccessSql(baseSql, keepSql, { up, down }) {
  const ctes = [`base AS ${baseSql}`];
  const sets = ['SELECT id FROM base'];
  if (up) {
    ctes.push(walkCte('granting', { from: 'resourceId', to: 'principalId', requireHolderResource: true }));
    sets.push('SELECT id FROM granting');
  }
  if (down) {
    ctes.push(walkCte('granted', { from: 'principalId', to: 'resourceId', requireHolderResource: false }));
    sets.push('SELECT id FROM granted');
  }
  const keep = keepSql ? ` AND r.id IN ${keepSql}` : '';
  return `(WITH RECURSIVE ${ctes.join(',\n    ')}
    SELECT r.id FROM "Resources" r
     WHERE r.${LIVE} AND r.id IN (${sets.join(' UNION ')})${keep})`;
}
