// Group nesting is stored two ways, and every reader of it must follow both:
//   * a group-as-principal assignment — the inner group is a member of the
//     outer one (the Entra crawler; the file share crawler's NTFS grants);
//   * a `Contains` relationship between two groups (the core model, and the
//     LDAP crawler's AD nesting: Domain Admins inside Administrators).
// The Entra crawler writes both, so readers must de-duplicate.
//
// This is the ONE definition of the second form, shared by the access-route
// walk (effectiveAccess/accessRoutes.js) and the matrix group expand
// (routes/permissions/nestedGroups.js), so the two cannot disagree on what
// counts as nesting. `pr` is the containing group, `cr` the contained one.

import { GROUP_RESOURCE_TYPES } from './groupResourceTypes.js';
import { sqlInList } from './ownershipTypes.js';

export const GROUP_TYPES_SQL = sqlInList(GROUP_RESOURCE_TYPES);

/**
 * FROM/WHERE of every live `Contains` link whose two ends are groups.
 * `groupTypeTest` is the SQL test applied to both ends' resourceType: a bound
 * array (`= ANY($2)`) or the literal list (the default). Callers add their own
 * AND clauses after it.
 */
export function groupContainsLinksSql(groupTypeTest = `IN ${GROUP_TYPES_SQL}`) {
  return `
      FROM "ResourceRelationships" rr
      JOIN "Resources" pr ON pr.id = rr."parentResourceId"
      JOIN "Resources" cr ON cr.id = rr."childResourceId"
     WHERE rr."relationshipType" = 'Contains'
       AND pr."resourceType" ${groupTypeTest} AND cr."resourceType" ${groupTypeTest}
       AND pr."deletedAt" IS NULL AND cr."deletedAt" IS NULL`;
}
