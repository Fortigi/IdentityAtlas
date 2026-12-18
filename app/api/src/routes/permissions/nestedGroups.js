// Matrix nested-group expand endpoints — /api/groups-with-nested and
// /api/group/:groupId/nested-groups.
//
// Extracted from routes/permissions.js (audit finding C1). Mounted by
// routes/permissions.js via router.use(), so the public paths are unchanged.
//
// A group passes its members' access on along both forms of group nesting
// (lib/groupNesting.js): the resources it is a principal on, and the groups
// that contain it. AD nesting from the LDAP crawler is only the second form
// (Domain Admins inside Administrators), so following assignments alone left
// such a group with no expand at all.

import { Router } from 'express';
import { timedQuery } from '../../perf/sqlTimer.js';
import { createParams } from '../../db/sqlParams.js';
import { expandCapabilityDown } from '../../effectiveAccess/engine.js';
import { useSql, db } from './shared.js';
import { parseFilter, buildSubqueries } from '../matrix/shared.js';
import { GROUP_PRINCIPAL_TYPE } from '../../lib/principalTypes.js';
import { PARENTS_WITH_CHILDREN_SQL, expandChildren } from './childExpand.js';
import { groupContainsLinksSql } from '../../lib/groupNesting.js';

const router = Router();

// The resources group `ph` passes access on to: those it is a principal on
// (membership, app role, any future group-as-principal type, deliberately not
// filtered by assignmentType) and the groups that contain it. A UNION, so a
// nesting the Entra crawler states both ways counts once.
function parentsOfGroupSql(ph) {
  return `(
        SELECT ra."resourceId"
          FROM "ResourceAssignments" ra
         WHERE ra."principalId"::text = ${ph}
           AND ra."principalType" ILIKE '%group%'
           AND ra."deletedAt" IS NULL
        UNION
        SELECT rr."parentResourceId"${groupContainsLinksSql()}
           AND rr."childResourceId"::text = ${ph})`;
}

// Turn an optional matrix filter (in the request body) into the resource-scope
// SQL fragment + bindings the nesting queries constrain nested resources by.
// This is the SAME `filter.resource` block /matrix/data applies to the
// top-level grid (via buildSubqueries → buildEntitySubquery), so an expanded
// group only reveals nested resources of the types the matrix is filtered to —
// e.g. filtering to Groups no longer leaks AppRoles into the nesting.
// Returns { resourceSql: null, bindings: {} } when no filter is supplied (a
// plain GET), preserving the original "return every nested resource" behaviour.
async function resourceScopeFromBody(body) {
  const filter = parseFilter(body);
  if (!filter) return null;
  // Returns the built object; callers render `built.resource(bind).sql` per query.
  return await buildSubqueries(filter);
}

// GET /api/groups-with-nested - group IDs that are assigned to other resources
// (parent groups, app roles, etc.) so their members gain indirect access.
// The matrix UI uses this to decide which group rows should show an expand
// affordance.
router.get('/groups-with-nested', async (req, res) => {
  try {
    if (!useSql) return res.json({ groupIds: [] });
    const p = await db.getPool();
    // Two kinds of expandable rows:
    //  1. A group that appears as a principal in ResourceAssignments (membership /
    //     app-role / any future group-as-principal type) — expands UP via membership.
    //  2. A capability-resource (a capability @ a node, e.g. an Azure role at a
    //     subscription) whose node has propagating Contains children — expands DOWN
    //     the containment tree via the effective-access engine. This is generic:
    //     Azure RM, DevOps, FileShares, SharePoint all qualify with no per-source code.
    //  3. A resource with parts (an application's app roles and permissions, an
    //     ownership row) — expands to those parts (childExpand.js).
    //  4. A group contained in another group (AD nesting) — expands UP like 1.
    // All are current-state only: a soft-deleted ("deletedAt") assignment or
    // resource is history and must not offer an expand affordance.
    const result = await timedQuery(p, 'groups-with-nested', res, `
      SELECT DISTINCT "principalId"::text AS "groupId"
        FROM "ResourceAssignments"
       WHERE "principalType" ILIKE '%group%'
         AND "deletedAt" IS NULL
      UNION
      SELECT DISTINCT r.id::text AS "groupId"
        FROM "Resources" r
       WHERE r."capabilityId" IS NOT NULL
         AND r."targetNodeId" IS NOT NULL
         AND r."deletedAt" IS NULL
         AND EXISTS (
           SELECT 1 FROM "ResourceRelationships" rr
            WHERE rr."relationshipType" = 'Contains'
              AND rr."parentResourceId"::text = r."targetNodeId"
              AND COALESCE((rr."extendedAttributes"->>'propagates')::boolean, true) = true
         )
      UNION
      SELECT DISTINCT rr."childResourceId"::text AS "groupId"${groupContainsLinksSql()}
      UNION
      ${PARENTS_WITH_CHILDREN_SQL}
    `, []);
    return res.json({ groupIds: result.rows.map(r => r.groupId) });
  } catch (err) {
    console.error('groups-with-nested query failed:', err.message);
    return res.json({ groupIds: [] });
  }
});

// GET/POST /api/group/:groupId/nested-groups - the resources this group is a
// member of (parent groups, app roles, etc.) plus user memberships for those
// resources. Used by the matrix expand fanout: opening a group row reveals
// every resource its members inherit access to, with the same per-cell
// membership badges as the root matrix.
//
// POST carries the active matrix filter in the body (`{ filter }`) so the
// nesting honours the same resource-type scope as the grid; the legacy GET
// (no body) returns every nested resource, unchanged.
async function nestedGroupsHandler(req, res) {
  try {
    if (!useSql) return res.json({ groups: [], memberships: [] });

    // Scope / containment resources (a capability @ a node) fan DOWN the Contains tree via the
    // effective-access engine. Returns null for a plain group, which falls through to the
    // group-membership expansion below.
    const containment = await expandCapabilityDown(req.params.groupId);
    if (containment) return res.json({ groups: containment.groups, memberships: containment.memberships });

    const p = await db.getPool();

    // An application (or any resource with parts) opens to those parts. Not
    // scoped by the matrix's resource filter: the parts are what the row IS, so
    // a matrix filtered to Applications still shows each application's roles.
    const parts = await expandChildren(p, res, req.params.groupId);
    if (parts) return res.json(parts);

    // Constrain nested resources to the matrix's resource-type filter (if any),
    // reusing the exact subquery /matrix/data builds for the top-level grid.
    const built = await resourceScopeFromBody(req.body);

    // Every resource the group passes access on to, honouring the matrix's
    // resource-type filter so the nesting matches the grid, and only live (not
    // soft-deleted) links to live resources. Each query renders the resource
    // fragment through its own binder.
    const gp = createParams();
    const gChildPh = gp.bind(req.params.groupId);
    const gResourceSql = built ? built.resource(gp.bind).sql : null;
    const groupsResClause = gResourceSql ? `AND r.id IN ${gResourceSql}` : '';
    const groupsResult = await timedQuery(p, 'nested-groups-data', res, `
      SELECT DISTINCT
        r.id AS "groupId",
        r.id AS "resourceId",
        r."displayName",
        r."resourceType",
        r."resourceType" AS "groupTypeCalculated",
        r."description"
        FROM "Resources" r
       WHERE r.id IN ${parentsOfGroupSql(gChildPh)}
         AND r."deletedAt" IS NULL
         ${groupsResClause}
    `, gp.params);

    const mp = createParams();
    const mChildPh = mp.bind(req.params.groupId);
    const mResourceSql = built ? built.resource(mp.bind).sql : null;
    const membersResClause = mResourceSql ? `AND p."resourceId" IN ${mResourceSql}` : '';
    const membersResult = await timedQuery(p, 'nested-groups-members', res, `
      SELECT
        p."resourceId",
        p."resourceId" AS "groupId",
        p."principalId" AS "memberId",
        p."membershipType"
        FROM "vw_ResourceUserPermissionAssignments" p
       WHERE p."resourceId" IN ${parentsOfGroupSql(mChildPh)}
       ${membersResClause}
       AND (p."principalType" IS NULL OR p."principalType" != '${GROUP_PRINCIPAL_TYPE}')
    `, mp.params);

    return res.json({
      groups: groupsResult.rows || [],
      memberships: membersResult.rows || [],
    });
  } catch (err) {
    console.error('nested-groups query failed:', err.message);
    return res.json({ groups: [], memberships: [] });
  }
}

router.get('/group/:groupId/nested-groups', nestedGroupsHandler);
router.post('/group/:groupId/nested-groups', nestedGroupsHandler);

export default router;
