// Access graph — the edge vocabulary and how each stored row becomes an edge.
//
// Every edge points from the thing that GETS something to what it gets, so
// "who ends up with X" is the walk against the arrows and "what X gives" the
// walk along them. One rule for every source, so the client lays any graph out
// the same way (left = who has it, right = what it gives).
//
// Node keys are `<kind>:<id>` (kind = principal | resource | identity | context; a system card is system:<side>:<id>), because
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
  accountable: 'accountable', // answers for a context (ContextRoles, at most one)
  responsible: 'responsible', // looks after a context (ContextRoles)
  synced: 'synced',     // the same account kept in a second directory (PrincipalRelationships SyncedFrom)
  same: 'same',         // the same unit held as another kind of member (ContextRelationships SameUnitAs)
  inSystem: 'inSystem', // an account or resource lives in a system (its systemId; only with ?systems=true)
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

// A synced pair (an AD account and its Entra copy) is one account in two
// directories: what either half holds, the account holds. So the walk crosses
// from whichever half it reached to the other, on the side of what the account
// gets. The pair has no "getter" end, so the edge always starts at the half on
// the frontier; dedupeEdges treats a→b and b→a as one line. `source` names the
// half the other is synced from (the AD original of an Entra copy), whichever
// way the walk crossed, so the picture can say which is which.
export function syncedEdges(row, frontier) {
  return pairEdges(nodeKey('principal', row.principalId), nodeKey('principal', row.relatedPrincipalId), frontier);
}

// The same for a group provisioned into another system (a ServiceNow group made
// from an Entra ID group): a ResourceRelationships SyncedFrom row, the copy the
// child and the source the parent. Walking on, the source shows what the group
// gives in its own system.
export function syncedResourceEdges(row, frontier) {
  if (row.relationshipType !== 'SyncedFrom') return [];
  return pairEdges(nodeKey('resource', row.childResourceId), nodeKey('resource', row.parentResourceId), frontier);
}

function pairEdges(copy, source, frontier) {
  const out = [];
  if (frontier.has(copy)) out.push({ from: copy, to: source, rel: REL.synced, source });
  if (frontier.has(source)) out.push({ from: source, to: copy, rel: REL.synced, source });
  return out;
}

// A unit held as two kinds of member (a project's people and its resources,
// linked SameUnitAs) is one unit: walking up to one, the walk crosses to the
// other, so who the project's people are and what its resources are show
// together. Like a synced pair the line has no getter end: it ends at the half
// on the frontier, and dedupeEdges keeps one line either way. `source` names the
// half drawn on top: people before accounts before resources.
const KIND_RANK = { Identity: 0, Principal: 1, Resource: 2 };
const rank = (kind) => KIND_RANK[kind] ?? 3;
export function sameUnitEdges(row, frontier) {
  const a = nodeKey('context', row.contextId);
  const b = nodeKey('context', row.relatedContextId);
  const source = rank(row.relatedKind) < rank(row.contextKind) ? b : a;
  const out = [];
  if (frontier.has(a)) out.push({ from: b, to: a, rel: REL.same, source });
  if (frontier.has(b)) out.push({ from: a, to: b, rel: REL.same, source });
  return out;
}

// The system an account or resource lives in: an end point, never walked on.
// One card per system on each side, so it sits beyond the nodes it holds: on
// the left (who ends up with the centre) the line runs system → node, on the
// right and from the centre node → system. The side is in the key
// (system:up:<id>, system:down:<id>) because one system can be on both sides.
export function systemKey(side, systemId) {
  return `system:${side === 'up' ? 'up' : 'down'}:${String(systemId).toLowerCase()}`;
}
export function systemEdge(nodeKeyOf, side, systemId) {
  const sys = systemKey(side, systemId);
  return side === 'up'
    ? { from: sys, to: nodeKeyOf, rel: REL.inSystem }
    : { from: nodeKeyOf, to: sys, rel: REL.inSystem };
}

// Where the centre belongs, not what it gets: drawn from the centre only, and
// never walked on (a manager's access is not the account's).
export function contextEdge(from, contextId) {
  return { from, to: nodeKey('context', contextId), rel: REL.inContext };
}
export function managerEdge(from, managerId) {
  return { from, to: nodeKey(from.slice(0, from.indexOf(':')), managerId), rel: REL.manager };
}

// A context's own ring: what sits in it, its child contexts, and who answers
// for it — all pointing at the context, so they are drawn on its left.
const MEMBER_KINDS = new Set(['principal', 'resource', 'identity']);
export function contextMemberEdge(row) {
  const kind = String(row.memberType).toLowerCase();
  if (!MEMBER_KINDS.has(kind)) return null; // a System member has no node
  return { from: nodeKey(kind, row.memberId), to: nodeKey('context', row.contextId), rel: REL.inContext };
}
export function childContextEdge(row) {
  return { from: nodeKey('context', row.id), to: nodeKey('context', row.parentContextId), rel: REL.inContext };
}
export function contextRoleEdge(row) {
  const from = row.principalId ? nodeKey('principal', row.principalId) : nodeKey('identity', row.identityId);
  return { from, to: nodeKey('context', row.contextId), rel: row.role === 'Accountable' ? REL.accountable : REL.responsible };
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
// not a way of holding, so an owner who is also a member keeps both lines; nor
// is answering for a context, so a member who is also Accountable or
// Responsible keeps both too. A synced pair, or one unit held as two kinds of
// member, is one line whichever half the walk reached first.
const OWN_LINE = new Set([REL.owner, REL.accountable, REL.responsible]);
const PAIR_LINE = new Set([REL.synced, REL.same]);
export function dedupeEdges(edges) {
  const seen = new Set();
  const out = [];
  for (const e of edges) {
    if (!e || e.from === e.to) continue;
    const k = PAIR_LINE.has(e.rel)
      ? `${[e.from, e.to].sort().join('=')}|${e.rel}`
      : `${e.from}>${e.to}${OWN_LINE.has(e.rel) ? `|${e.rel}` : ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}
