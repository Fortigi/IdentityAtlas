// Expanding a resource to its PARTS in the matrix: an application row opens to
// its app roles, delegated and application permissions and its ownership row,
// each with the same per-cell badges as the grid. An application grants nothing
// by itself, so an owner reads who has access to it here rather than on its own
// (always empty) row. Which links count as part-of is declared once in
// lib/childResources.js.
//
// Groups are left to the group-membership expand (nestedGroups.js): a group's
// ownership row is a child too, but opening a group has always meant "what do
// its members inherit", and that stays as it was.

import { timedQuery } from '../../perf/sqlTimer.js';
import { CHILD_RELATIONSHIP_TYPES_SQL } from '../../lib/childResources.js';
import { sqlInList } from '../../lib/ownershipTypes.js';
import { GROUP_RESOURCE_TYPES } from '../../lib/groupResourceTypes.js';
import { GROUP_PRINCIPAL_TYPE } from '../../lib/principalTypes.js';

const GROUP_TYPES_SQL = sqlInList(GROUP_RESOURCE_TYPES);

// The live part-of links whose parent is not a group. Shared by the "which rows
// can expand" list and the expand itself, so the two cannot disagree.
const LIVE_CHILD_LINKS = `
      FROM "ResourceRelationships" rr
      JOIN "Resources" pr ON pr.id = rr."parentResourceId"
      JOIN "Resources" cr ON cr.id = rr."childResourceId"
     WHERE rr."relationshipType" IN ${CHILD_RELATIONSHIP_TYPES_SQL}
       AND pr."resourceType" NOT IN ${GROUP_TYPES_SQL}
       AND pr."deletedAt" IS NULL
       AND cr."deletedAt" IS NULL`;

// For /api/groups-with-nested: every resource that can expand to its parts.
export const PARENTS_WITH_CHILDREN_SQL = `
    SELECT DISTINCT rr."parentResourceId"::text AS "groupId"${LIVE_CHILD_LINKS}`;

/**
 * The parts of `parentId` in the nested-groups response shape, or null when it
 * has none (the caller then falls through to the group-membership expand).
 */
export async function expandChildren(p, res, parentId) {
  const children = await timedQuery(p, 'nested-children', res, `
    SELECT DISTINCT
      cr.id AS "groupId",
      cr.id AS "resourceId",
      cr."displayName",
      cr."resourceType",
      cr."resourceType" AS "groupTypeCalculated",
      cr."description"${LIVE_CHILD_LINKS}
       AND rr."parentResourceId"::text = $1
     ORDER BY cr."displayName"`, [String(parentId)]);
  const groups = children.rows || [];
  if (groups.length === 0) return null;

  const members = await timedQuery(p, 'nested-children-members', res, `
    SELECT p."resourceId", p."resourceId" AS "groupId", p."principalId" AS "memberId", p."membershipType"
      FROM "vw_ResourceUserPermissionAssignments" p
     WHERE p."resourceId"::text = ANY($1)
       AND (p."principalType" IS NULL OR p."principalType" != '${GROUP_PRINCIPAL_TYPE}')`,
  [groups.map((g) => String(g.resourceId))]);
  return { groups, memberships: members.rows || [] };
}
