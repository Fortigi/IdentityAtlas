// The relationship types that make a resource a PART of another one, in ONE
// place: an application's app roles, its delegated and application permissions,
// and the ownership row of anything that has owners.
//
// A parent here grants nothing by itself (an `Application` is the parent of the
// AppRole / DelegatedPermission / ApplicationPermission resources that do, see
// CLAUDE.md → Resource types). So "who has access to this application" is read
// off its children, and the matrix lets an application row expand to them
// (routes/permissions/childExpand.js).
//
// Deliberately NOT here:
//   * `Contains`      — a business role wrapping a group, or an Azure scope
//                       containing a narrower one; both have their own expand.
//   * `GrantsAccessTo` — holding the parent implies access to the child; that
//                       is inheritance, not a part-of link.
// app/api/src/lib/childResources.guard.test.js fails when a value here is not a
// known relationship type or when a new relationship type is left undecided.

import { OWNERSHIP_RELATIONSHIP_TYPES, sqlInList } from './ownershipTypes.js';

export const CHILD_RELATIONSHIP_TYPES = [
  'HasAppRole',
  'DelegatesScope',
  'HasApplicationPermission',
  ...OWNERSHIP_RELATIONSHIP_TYPES,
];

// Relationship types that are not part-of links, with the reason.
export const NOT_CHILD_RELATIONSHIP_TYPES = {
  Contains: 'business role → group and scope → narrower scope; expanded by the containment / group expand',
  GrantsAccessTo: 'inheritance (holding the parent implies the child), not a part-of link',
  SyncedFrom: 'the child is a copy of the parent in another system (a provisioned group), not a part of it',
};

export const CHILD_RELATIONSHIP_TYPES_SQL = sqlInList(CHILD_RELATIONSHIP_TYPES);
