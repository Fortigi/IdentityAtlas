// Access graph — the edge vocabulary and how each stored row becomes an edge.
//
// Every edge points from the thing that GETS something to what it gets, so
// "who ends up with X" is the walk against the arrows and "what X gives" the
// walk along them. One rule for every source, so the client lays any graph out
// the same way (left = who has it, right = what it gives).
//
// Node keys are `<kind>:<id>` (kind = principal | resource | identity | context), because
// one id can be both an account and a resource (a service principal and its
// enterprise app share theirs).
//
// Pure: no I/O. The SQL that reads the rows is in ./queries.js.

export const REL = {
  direct: 'direct',     // a Direct assignment (incl. a group nested in a group)
  governed: 'governed', // a Direct assignment driven by a business role / access package
  eligible: 'eligible', // an Eligible (e.g. PIM) assignment
  contains: 'contains', // a business role (or scope) hands out what it contains
  partOf: 'partOf',     // an app role / permission / owned-resource record is part of its parent
  grants: 'grants',     // GrantsAccessTo: holding the parent implies the child
  owner: 'owner',       // an owner of the resource
  account: 'account',   // a person's account (IdentityMembers)
  inContext: 'inContext', // the centre is a member of a context (ContextMembers)
  manager: 'manager',   // the centre's manager (an account's, or a person's)
};
export const REL_TYPES = Object.values(REL);

// Relationship types that only say "this resource belongs to that one". The
// child is a facet of its parent, so the edge runs child → parent.
const PART_OF_TYPES = new Set(['HasAppRole', 'DelegatesScope', 'HasApplicationPermission']);

// Ownership is modelled as a resource of its own (GroupOwnership, …) linked to
// the owned resource. The graph folds that record away: an owner is drawn with
// one Owner edge straight to what they own.
export const OWNERSHIP_RELATIONSHIP_TYPES = ['HasOwnership', 'HasAppOwnership'];
export function isOwnershipResourceType(resourceType) {
  return typeof resourceType === 'string' && resourceType.endsWith('Ownership');
}

export const nodeKey = (kind, id) => `${kind}:${String(id).toLowerCase()}`;

// One ResourceAssignments row → an edge holder → resource. `holderKind` says
// whether the holder is an account or a resource (a nested group).
// A row a business role delivers (viaRole) is governed too, though Entra stores
// it as a plain Direct one.
export function assignmentEdge(row) {
  let rel = REL.direct;
  if (row.assignmentType === 'Eligible') rel = REL.eligible;
  else if (row.governed || row.viaRole) rel = REL.governed;
  return {
    from: nodeKey(row.holderKind, row.principalId),
    to: nodeKey('resource', row.resourceId),
    rel,
  };
}

// An owner → the resource they own (the ownership record folded away).
export function ownerEdge(row) {
  return { from: nodeKey(row.ownerKind, row.ownerId), to: nodeKey('resource', row.ownedId), rel: REL.owner };
}

// A person → one of their accounts.
export function accountEdge(row) {
  return { from: nodeKey('identity', row.identityId), to: nodeKey('principal', row.principalId), rel: REL.account };
}

// Where the centre belongs, not what it gets: drawn from the centre only, and
// never walked on (a manager's access is not the account's).
export function contextEdge(from, contextId) {
  return { from, to: nodeKey('context', contextId), rel: REL.inContext };
}
export function managerEdge(from, managerId) {
  return { from, to: nodeKey(from.slice(0, from.indexOf(':')), managerId), rel: REL.manager };
}

// One ResourceRelationships row → an edge, or null when it is not drawn.
//
// "Contains" means two different things in the data, told apart by the parent:
//   • a business role (a governance resource) Contains what it hands out, so its
//     holders get the child: parent → child;
//   • a group Contains a group nested in it, so the nested group's members get
//     the parent: child → parent. The nesting is usually also stored as an
//     assignment (the nested group as a holder); dedupeEdges keeps one of the two;
//   • anything else (a scope tree: a subscription Contains a resource group)
//     hands access down: parent → child.
export function relationshipEdge(row) {
  const parent = nodeKey('resource', row.parentResourceId);
  const child = nodeKey('resource', row.childResourceId);
  const type = row.relationshipType;
  if (OWNERSHIP_RELATIONSHIP_TYPES.includes(type)) return null;
  if (PART_OF_TYPES.has(type)) return { from: child, to: parent, rel: REL.partOf };
  if (type === 'GrantsAccessTo') return { from: parent, to: child, rel: REL.grants };
  if (type === 'Contains') {
    if (row.parentGovernance) return { from: parent, to: child, rel: REL.contains };
    if (row.parentType === 'Group' && row.childType === 'Group') return { from: child, to: parent, rel: REL.direct };
    return { from: parent, to: child, rel: REL.contains };
  }
  return null;
}

// One edge per (from, to): the first one seen wins, so callers put assignment
// edges (which carry governed / eligible) before relationship edges. Owning is
// not a way of holding, so an owner who is also a member keeps both lines.
export function dedupeEdges(edges) {
  const seen = new Set();
  const out = [];
  for (const e of edges) {
    if (!e || e.from === e.to) continue;
    const k = `${e.from}>${e.to}${e.rel === REL.owner ? '|owner' : ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}
