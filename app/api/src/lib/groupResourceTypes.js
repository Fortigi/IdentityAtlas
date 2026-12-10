// Resource types that can act as principals — i.e. a member "belongs to" them. A membership
// edge is a ResourceAssignment whose resourceId is one of these and whose principalId is the
// member. Extend as more group-like sources land (Azure AD groups, Omada usergroups, ...).
// NOTE (P1): this list is the current interpretation of "group"; the nested-group parity tests
// (slice 6) validate it against the legacy endpoint's behavior.
//
// Lives here rather than in effectiveAccess/engine.js so a route can read it without importing
// the engine (route tests mock the engine module whole); the engine re-exports it.
export const GROUP_RESOURCE_TYPES = ['Group', 'SharePointGroup'];
