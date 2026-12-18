// ─── entityGraphShape ────────────────────────────────────────────────
// Central description of the fanout graph: for every entity kind we
// care about (user, resource, access-package, identity, context), this
// module knows:
//
//   1. getRootNodes(core)        — the first-ring category nodes you
//                                  see when an entity is shown centered
//                                  in the graph. `core` is the payload
//                                  returned by fetchCore(...).
//
//   2. fetchCore(kind, id, authFetch)  — loads that entity's core
//                                  (attributes, counts) so getRootNodes
//                                  can be evaluated. Used when the user
//                                  drills into a satellite item and we
//                                  need to expand its own categories.
//
//   3. fetchItems(kind, id, categoryKey, authFetch, core)  — lists
//                                  the items under a given category
//                                  key. Used when the user clicks a
//                                  category node (root or fan-out) and
//                                  we show individual items as the
//                                  next ring.
//
// The detail pages drive expansion by storing a path of clicked nodes;
// each expansion step just asks this module what to fetch next.

// ─── Item shape ──────────────────────────────────────────────────────
// Items we fetch from the API come in many shapes (user rows, resource
// rows, AP rows, …). Each call site normalises them into a common node
// shape before handing them to the graph:
//
//   { key, label, kind: 'item', entityKind, entityId }
//
// So the caller can click an item node and recurse into getRootNodes
// for that entityKind. `kind: 'item'` suppresses the count badge in
// the graph and renders an initial letter instead.

export const MAX_ITEMS_PER_FANOUT = 10;

// Cap a fanout for the GRAPH ring only (too many orbiting nodes is unreadable):
// keep the first N-1 and append a non-clickable "+N more" marker. The list
// below the graph (ExpandedItemsList) receives the FULL, uncapped list, so the
// "+N more" in the graph is just a hint — the complete set is shown (and
// clickable) in the list.
// Historical (deleted) items never orbit in the graph — the ring shows current
// access only, matching the category count; history is in the list below.
export function capItems(items) {
  if (!items) return [];
  const current = items.some(it => it.deleted) ? items.filter(it => !it.deleted) : items;
  if (current.length <= MAX_ITEMS_PER_FANOUT) return current;
  const shown = current.slice(0, MAX_ITEMS_PER_FANOUT - 1);
  shown.push({
    key: '__overflow__',
    label: `+${current.length - (MAX_ITEMS_PER_FANOUT - 1)} more in the list below`,
    kind: 'item',
    overflow: true,
  });
  return shown;
}

// ─── User ────────────────────────────────────────────────────────────

function userRootNodes(core, identityInfo, manager) {
  const m = core.membershipByType || {};
  return [
    // A manager deleted in the source is history: listed, but not counted.
    { key: 'manager',         label: 'Manager',           count: manager && !manager.deleted ? 1 : 0, kind: 'category' },
    { key: 'reports',         label: 'Direct Reports',    count: core.directReportCount || 0, kind: 'category' },
    // v6: a Principal can belong to many Contexts (one row in ContextMembers
    // per membership). The count comes from /api/user/:id (contextCount);
    // the items are loaded lazily via /api/user/:id/contexts.
    { key: 'contexts',        label: 'Contexts',          count: core.contextCount || 0, kind: 'category' },
    // Access this principal holds, bucketed by the universal assignmentType.
    // Each bucket spans every resourceType held that way — Group, GroupOwnership,
    // AppRole, DelegatedPermission, ApplicationPermission, EntraDirectoryRole,
    // BusinessRole, … — with the resourceType shown per row in the list below.
    // (Owner and OAuth2Grant are retired assignmentTypes: ownership is now a
    // GroupOwnership resource, delegated consent a DelegatedPermission resource —
    // both surface here under Direct with their own resourceType.)
    { key: 'assignments-direct',   label: 'Direct',   count: m.Direct || 0,   kind: 'category' },
    { key: 'assignments-indirect', label: 'Indirect', count: m.Indirect || 0, kind: 'category' },
    { key: 'assignments-eligible', label: 'Eligible', count: m.Eligible || 0, kind: 'category' },
    // Governance resources held by this principal. The count behind it
    // (`accessPackageCount`) is source-agnostic — the API counts every
    // `governanceResource`, so an Entra access package, an Omada business role
    // and a SailPoint access profile all land here. The label must stay
    // source-neutral too; "Business Roles" is what the resource graph below
    // already calls the same bucket.
    { key: 'access-packages', label: 'Business Roles',    count: core.accessPackageCount || 0, kind: 'category' },
    { key: 'identity',        label: 'Identity',          count: identityInfo?.identity ? 1 : 0, kind: 'category' },
    ...principalRelationshipNodes(core),
  ];
}

// Principal→principal relationships (migration 057). Shown only when present,
// so a normal user's graph is unchanged. "Owners"/"Sponsors" appear on the
// subject (an AI agent / a guest); the reverse "Owned Agents"/"Sponsored
// Guests" on whoever is the owner/sponsor. "Linked Resource" is the agent's
// enterprise-app Resource (same id), bridging its Principal ↔ Resource views.
function principalRelationshipNodes(core) {
  return [
    ...(core.linkedResource ? [{ key: 'linked-resource',   label: 'Linked Resource',  count: 1, kind: 'category' }] : []),
    ...((core.ownerCount || 0) > 0          ? [{ key: 'owners',            label: 'Owners',            count: core.ownerCount,          kind: 'category' }] : []),
    ...((core.sponsorCount || 0) > 0        ? [{ key: 'sponsors',          label: 'Sponsors',          count: core.sponsorCount,        kind: 'category' }] : []),
    ...((core.ownedAgentCount || 0) > 0     ? [{ key: 'owned-agents',      label: 'Owned Agents',      count: core.ownedAgentCount,     kind: 'category' }] : []),
    ...((core.sponsoredGuestCount || 0) > 0 ? [{ key: 'sponsored-guests',  label: 'Sponsored Guests',  count: core.sponsoredGuestCount, kind: 'category' }] : []),
    // The same account in another directory (SyncedFrom, migration 126): on a copy
    // (an Entra account synced from AD) the account it comes from, on the source
    // the copies. Not access, and not a second account of the person.
    ...((core.syncedFromCount || 0) > 0     ? [{ key: 'synced-from',       label: 'Synced From',       count: core.syncedFromCount,     kind: 'category' }] : []),
    ...((core.syncedCopyCount || 0) > 0     ? [{ key: 'synced-copies',     label: 'Synced To',         count: core.syncedCopyCount,     kind: 'category' }] : []),
    // Resources this principal answers for as owner — the reverse of the
    // "Owners" node on a resource. Shown only when there are any.
    ...((core.ownedResourceCount || 0) > 0  ? [{ key: 'owned-resources',   label: 'Owned Resources',   count: core.ownedResourceCount,  kind: 'category' }] : []),
  ];
}

// "Recently Added" / "Recently Removed" pseudo-categories prepended
// when the entity has a non-zero recent-changes bucket. The fanout
// items come from the cached recent-changes payload, not from a
// separate API call, so clicking the node is instant.
function recentRootNodes(recent) {
  if (!recent) return [];
  const out = [];
  if ((recent.addedCount || 0) > 0) {
    out.push({ key: 'recently-added',   label: 'Recently Added',   count: recent.addedCount,   kind: 'category', recent: 'added' });
  }
  if ((recent.removedCount || 0) > 0) {
    out.push({ key: 'recently-removed', label: 'Recently Removed', count: recent.removedCount, kind: 'category', recent: 'removed' });
  }
  return out;
}

async function fetchUserItems(userId, categoryKey, authFetch, extras = {}) {
  const { manager, identityInfo } = extras;
  const get = (p) => authFetch(p).then(r => r.ok ? r.json() : []);

  if (categoryKey === 'manager') {
    return manager ? [toItem({ ...manager, ...hist(manager) }, 'user')] : [];
  }
  if (categoryKey === 'reports') {
    const d = await authFetch(`/api/org-chart/user/${encodeURIComponent(userId)}/reports`).then(r => r.ok ? r.json() : {});
    return (d.reports || []).map(r => toItem({ ...r, ...hist(r) }, 'user'));
  }
  if (categoryKey === 'contexts') {
    const rows = await get(`/api/user/${encodeURIComponent(userId)}/contexts`);
    return rows.map(c => toItem(c, 'context'));
  }
  if (categoryKey?.startsWith('assignments-')) {
    const all = await get(`/api/user/${encodeURIComponent(userId)}/memberships`);
    const want = { 'assignments-direct': 'Direct', 'assignments-indirect': 'Indirect', 'assignments-eligible': 'Eligible' }[categoryKey];
    // One row per resource held this way. Carry resourceType so the list shows what
    // KIND each assignment is (group / group-ownership / app-role / delegated- or
    // app-permission / directory-role / business-role …). A BusinessRole opens the
    // access-package detail page; everything else the resource page.
    return all.filter(m => m.membershipType === want).map(m => toItem(
      { id: m.resourceId, displayName: m.resourceDisplayName || m.groupDisplayName, ...hist(m) },
      resourceKind(m.resourceType),
      m.resourceType,
    ));
  }
  if (categoryKey === 'access-packages') {
    const rows = await get(`/api/user/${encodeURIComponent(userId)}/access-packages`);
    return rows.map(ap => toItem(
      { id: ap.resourceId, displayName: ap.accessPackageName, ...hist(ap) },
      'access-package',
    ));
  }
  if (categoryKey === 'identity') {
    return identityInfo?.identity ? [toItem(identityInfo.identity, 'identity')] : [];
  }
  if (categoryKey === 'owned-resources') {
    const rows = await get(`/api/user/${encodeURIComponent(userId)}/owned-resources`);
    return rows.map(r => toItem(
      { id: r.resourceId, displayName: r.displayName },
      resourceKind(r.resourceType),
      r.resourceType,
    ));
  }
  if (categoryKey === 'linked-resource') {
    return extras.linkedResource
      ? [toItem(extras.linkedResource, 'resource', extras.linkedResource.resourceType)]
      : [];
  }
  // Principal→principal relationships (migration 057). Each maps to one call of
  // the shared endpoint with the right type + direction; the counterparty is a
  // principal, so it opens the user detail page.
  const prMap = {
    'owners':           { type: 'Owner',   reverse: false },
    'sponsors':         { type: 'Sponsor', reverse: false },
    'owned-agents':     { type: 'Owner',   reverse: true },
    'sponsored-guests': { type: 'Sponsor', reverse: true },
    'synced-from':      { type: 'SyncedFrom', reverse: false },
    'synced-copies':    { type: 'SyncedFrom', reverse: true },
  };
  if (prMap[categoryKey]) {
    const { type, reverse } = prMap[categoryKey];
    const rows = await get(`/api/user/${encodeURIComponent(userId)}/principal-relationships?type=${type}&reverse=${reverse}`);
    // Both halves of a synced pair carry the same name: the directory tells them apart.
    const label = (p) => (type === 'SyncedFrom' && p.systemDisplayName ? `${p.displayName} (${p.systemDisplayName})` : p.displayName);
    return rows.map(p => toItem({ id: p.principalId, displayName: label(p), ...hist(p) }, 'user'));
  }
  return [];
}

// ─── Resource ────────────────────────────────────────────────────────

function resourceRootNodes(core) {
  const a = core.assignmentByType || {};
  return [
    // Principals assigned to this resource, bucketed by the universal assignmentType.
    // (Governed and Owner are no longer assignmentTypes — governed is a flag on a
    // Direct assignment, ownership its own GroupOwnership resource.)
    { key: 'members-direct',   label: 'Direct Members',   count: a.Direct || 0,   kind: 'category' },
    { key: 'members-indirect', label: 'Indirect Members', count: a.Indirect || 0, kind: 'category' },
    { key: 'members-eligible', label: 'Eligible',          count: a.Eligible || 0, kind: 'category' },
    { key: 'business-roles',   label: 'Business Roles',  count: core.accessPackageCount || 0, kind: 'category' },
    { key: 'parents',          label: 'Member Of',       count: core.parentResourceCount || 0, kind: 'category' },
    // v6: many-to-many context membership via ContextMembers, not a single
    // contextId column on Resources.
    { key: 'contexts',         label: 'Contexts',        count: core.contextCount || 0, kind: 'category' },
    // Who answers for this resource. The people come with the core payload
    // (`owners`), resolved by the API: the ownership link, else the owner the
    // source itself names. Shown only when there is one, like the principal
    // relationship nodes, so a resource without an owner keeps its graph.
    ...((core.owners?.length || 0) > 0 ? [{ key: 'owners', label: 'Owners', count: core.owners.length, kind: 'category' }] : []),
  ];
}

// An owner we hold an account for opens that account; one only the source names
// (no account matched) is listed but leads nowhere.
function ownerItem(owner) {
  return owner.principalId
    ? toItem({ id: owner.principalId, displayName: owner.displayName }, 'user')
    : toItem({ id: `source:${owner.displayName}`, displayName: owner.displayName }, 'leaf');
}

// A holder of the resource. Most are accounts, but a group can be a member of a
// group: the API then says the holder is a resource (`principalKind`) and which
// kind, so it is listed and opened as that group instead of as a nameless user.
function memberItem(a) {
  const row = { id: a.principalId, displayName: a.principalDisplayName, ...hist(a) };
  return a.principalKind === 'resource'
    ? toItem(row, resourceKind(a.principalResourceType), a.principalResourceType)
    : toItem(row, 'user');
}

async function fetchResourceItems(resourceId, categoryKey, authFetch, extras = {}) {
  const get = (p) => authFetch(p).then(r => r.ok ? r.json() : []);

  if (categoryKey?.startsWith('members-')) {
    const all = await get(`/api/resources/${encodeURIComponent(resourceId)}/assignments`);
    const want = { 'members-direct': 'Direct', 'members-indirect': 'Indirect', 'members-eligible': 'Eligible' }[categoryKey];
    // Nested groups lead, so they make the capped graph ring and the nesting
    // behind the Indirect count is visible there (sort is stable).
    return all.filter(a => a.assignmentType === want).map(memberItem)
      .sort((x, y) => (y.entityKind !== 'user') - (x.entityKind !== 'user'));
  }
  if (categoryKey === 'owners') {
    return (extras.owners || []).map(ownerItem);
  }
  if (categoryKey === 'business-roles') {
    const rows = await get(`/api/resources/${encodeURIComponent(resourceId)}/business-roles`);
    return rows.map(r => toItem({
      id: r.businessRoleId, displayName: r.businessRoleName || 'Unnamed', ...hist(r),
    }, 'access-package'));
  }
  if (categoryKey === 'parents') {
    const rows = await get(`/api/resources/${encodeURIComponent(resourceId)}/parent-resources`);
    return rows.map(p => toItem({
      id: p.parentResourceId, displayName: p.parentDisplayName, ...hist(p),
    }, resourceKind(p.parentResourceType)));
  }
  if (categoryKey === 'contexts') {
    const rows = await get(`/api/resources/${encodeURIComponent(resourceId)}/contexts`);
    return rows.map(c => toItem(c, 'context'));
  }
  return [];
}

// ─── Business Role ───────────────────────────────────────────────────
// `entityKind: 'access-package'` is the internal routing key for a
// `resourceType='BusinessRole'` resource (it names the /api/access-package/…
// endpoints and the #access-package: hash route). It is NOT a user-facing
// word: every label below stays source-neutral, because the same entity is an
// Entra access package, an Omada business role or a SailPoint access profile
// depending on which system it came from.

function accessPackageRootNodes(core) {
  const a = core.attributes || {};
  // Governance metadata (policies / reviews / requests) is shown on the
  // Attributes tab, not as graph nodes — the graph is for real relationships.
  return [
    { key: 'assignments', label: 'Assignments',      count: +core.assignmentCount || 0,    kind: 'category' },
    { key: 'resources',   label: 'Resources',        count: +core.groupCount || 0,         kind: 'category' },
    { key: 'catalog',     label: 'Role portfolio',   count: a.catalogId ? 1 : 0,           kind: 'category' },
  ];
}

async function fetchAccessPackageItems(apId, categoryKey, authFetch, extras = {}) {
  const { catalogId, catalogName } = extras;
  const get = (p) => authFetch(p).then(r => r.ok ? r.json() : []);

  if (categoryKey === 'assignments') {
    const rows = await get(`/api/access-package/${encodeURIComponent(apId)}/assignments`);
    return rows.map(a => toItem({ id: a.principalId, displayName: a.targetDisplayName, ...hist(a) }, 'user'));
  }
  if (categoryKey === 'resources') {
    const rows = await get(`/api/access-package/${encodeURIComponent(apId)}/resource-roles`);
    return rows.map(r => toItem({
      id: r.childResourceId,
      displayName: r.resourceDisplayName || r.scopeDisplayName || r.groupDisplayName || r.roleName,
      ...hist(r),
    }, 'resource'));
  }
  if (categoryKey === 'policies') {
    const rows = await get(`/api/access-package/${encodeURIComponent(apId)}/policies`);
    // Policies don't have a detail page to drill into, show them as leaves.
    return rows.map(p => toItem({ id: p.id, displayName: p.displayName || 'Policy' }, 'leaf'));
  }
  if (categoryKey === 'reviews') {
    const rows = await get(`/api/access-package/${encodeURIComponent(apId)}/reviews`);
    return rows.map(r => toItem({
      id: r.id, displayName: r.principalDisplayName || 'Review',
    }, 'leaf'));
  }
  if (categoryKey === 'requests') {
    const rows = await get(`/api/access-package/${encodeURIComponent(apId)}/requests`);
    return rows.map(r => toItem({
      id: r.id, displayName: r.requestorDisplayName || 'Request',
    }, 'leaf'));
  }
  if (categoryKey === 'catalog') {
    if (!catalogId) return [];
    // A catalog is a context (migration 117): open it like any other.
    return [toItem({ id: catalogId, displayName: catalogName || catalogId }, 'context')];
  }
  return [];
}

// ─── Identity ────────────────────────────────────────────────────────

function identityRootNodes(core) {
  // An identity holds no access of its own — its accounts do. So the identity's
  // direct relationships are only its Linked Accounts and any Contexts it
  // belongs to. The access categories (groups/oauth/etc.) hang off the Linked
  // Accounts node (see fetchIdentityItems 'accounts'), as roll-ups across the
  // accounts, with the per-account source shown in the list when you drill in.
  // The count is current accounts only; a deleted one stays in the list as history.
  return [
    { key: 'accounts', label: 'Linked Accounts', count: (core.members || []).filter(m => !m.deletedAt).length, kind: 'category' },
    { key: 'contexts', label: 'Contexts',        count: core.contextCount || 0, kind: 'category' },
  ];
}

async function fetchIdentityItems(identityId, categoryKey, authFetch, extras = {}) {
  const { members } = extras;
  if (categoryKey === 'accounts') {
    // Keep it simple: Linked Accounts lists the individual accounts. Click an
    // account to see that account's own relationships (groups/oauth/etc.) via
    // the normal user graph — no special aggregate treatment on the identity.
    return (members || []).map(m => toItem({ id: m.principalId, displayName: m.displayName, ...hist(m) }, 'user'));
  }
  if (categoryKey === 'contexts') {
    const rows = await authFetch(`/api/identities/${encodeURIComponent(identityId)}/contexts`)
      .then(r => r.ok ? r.json() : []);
    return rows.map(c => toItem(c, 'context'));
  }
  const typeMap = {
    'assignments-direct':   'Direct',
    'assignments-indirect': 'Indirect',
    'assignments-eligible': 'Eligible',
  };
  if (typeMap[categoryKey]) {
    const rows = await authFetch(`/api/identities/${encodeURIComponent(identityId)}/assignments?type=${typeMap[categoryKey]}`)
      .then(r => r.ok ? r.json() : []);
    // One row per (resource, account) — annotate each with the account it came
    // through so the list can show "via <account>". Keep keys unique per pair.
    return rows.map(r => {
      const base = toItem({ id: r.resourceId, displayName: r.resourceDisplayName, ...hist(r) },
        resourceKind(r.resourceType), r.resourceType);
      return {
        ...base,
        key: `${base.key}:${r.principalId || ''}`,
        via: r.principalDisplayName || r.userPrincipalName || null,
        viaType: r.accountType || null,
        viaPrimary: !!r.isPrimary,
      };
    });
  }
  return [];
}

// ─── Context ─────────────────────────────────────────────────────────

function contextRootNodes(core) {
  const members = core.members || [];
  const subs = core.subContexts || [];
  return [
    { key: 'members',     label: 'Members',     count: members.length, kind: 'category' },
    { key: 'subcontexts', label: 'Sub-contexts', count: subs.length,   kind: 'category' },
  ];
}

async function fetchContextItems(_contextId, categoryKey, _authFetch, extras = {}) {
  const { members, subContexts } = extras;
  if (categoryKey === 'members') {
    return (members || []).map(m => toItem({ id: m.id, displayName: m.displayName }, 'user'));
  }
  if (categoryKey === 'subcontexts') {
    return (subContexts || []).map(s => toItem({ id: s.id, displayName: s.displayName }, 'context'));
  }
  return [];
}

// ─── Public API ──────────────────────────────────────────────────────

// History fields from an API row. A relationship endpoint marks a row that no
// longer exists in the source with `deleted` + `deletedAt`; a principal/member
// row may carry only its own `deletedAt`. Either way toItem gets a boolean.
// Also carries the API's access flag: a context owner's responses mark a row
// they may not open with `accessible: false` (app/api/src/auth/ownerAccess).
function hist(row) {
  const out = { deleted: !!(row?.deleted || row?.deletedAt), deletedAt: row?.deletedAt || null };
  if (row?.accessible === false) out.accessible = false;
  return out;
}

// The routing kind of a resource row: a business role has its own detail page.
function resourceKind(resourceType) {
  return resourceType === 'BusinessRole' ? 'access-package' : 'resource';
}

function toItem(row, entityKind, resourceType = null) {
  const id = row?.id || '';
  const item = {
    key: `${entityKind}:${id}`,
    label: row?.displayName || id || '(unknown)',
    kind: 'item',
    entityKind,
    entityId: id,
  };
  // resourceType is the assignment's target kind (Group / GroupOwnership / AppRole /
  // …) so the list can show what KIND of thing this row is, distinct from the
  // counterparty's entityKind (which is always 'resource'/'access-package' here).
  if (resourceType) item.resourceType = resourceType;
  // Historical row: the assignment or its target was deleted in the source. The
  // graph ring leaves it out (capItems) and the list shows it apart, labelled.
  if (row?.deleted) {
    item.deleted = true;
    item.deletedAt = row.deletedAt || null;
  }
  // The API said this reader may not open it (a context owner): listed, not linked.
  if (row?.accessible === false) item.accessible = false;
  return item;
}

export function getRootNodes(entityKind, core, extras = {}) {
  let base;
  switch (entityKind) {
    case 'user':           base = userRootNodes(core, extras.identityInfo, extras.manager); break;
    case 'resource':       base = resourceRootNodes(core); break;
    case 'access-package': base = accessPackageRootNodes(core); break;
    case 'identity':       base = identityRootNodes(core); break;
    case 'context':        base = contextRootNodes(core); break;
    default:               return [];
  }
  // Recent-change pseudo-categories go first so they read as "see this
  // first when something just moved" rather than buried at the end.
  return [...recentRootNodes(extras.recent), ...base];
}

export async function fetchCategoryItems(entityKind, entityId, categoryKey, authFetch, extras = {}) {
  // Recently-added / Recently-removed don't hit an endpoint — we already
  // have the events on the root entity's recent-changes bundle. Each
  // event's counterparty becomes a satellite tagged with its recency
  // state so the graph colours them accordingly.
  if (categoryKey === 'recently-added' || categoryKey === 'recently-removed') {
    const bucket = extras.recent?.[categoryKey === 'recently-added' ? 'added' : 'removed'] || [];
    const items = bucket.map(evt => ({
      key: `${evt.counterpartyKind || 'leaf'}:${evt.counterpartyId || evt.at}`,
      label: evt.counterpartyLabel || evt.summary,
      kind: 'item',
      entityKind: evt.counterpartyKind || 'leaf',
      entityId: evt.counterpartyId,
      recent: categoryKey === 'recently-added' ? 'added' : 'removed',
      ...(evt.accessible === false ? { accessible: false } : {}),
    }));
    return items;
  }

  let items = [];
  switch (entityKind) {
    case 'user':           items = await fetchUserItems(entityId, categoryKey, authFetch, extras); break;
    case 'resource':       items = await fetchResourceItems(entityId, categoryKey, authFetch, extras); break;
    case 'access-package': items = await fetchAccessPackageItems(entityId, categoryKey, authFetch, extras); break;
    case 'identity':       items = await fetchIdentityItems(entityId, categoryKey, authFetch, extras); break;
    case 'context':        items = await fetchContextItems(entityId, categoryKey, authFetch, extras); break;
  }
  // Tag items that were added inside the recent window so the graph can
  // highlight them inside regular fanouts too.
  const addedIds = extras.recent?.addedIds;
  if (addedIds && addedIds.size > 0 && items.length > 0) {
    items = items.map(it => addedIds.has(it.entityId) ? { ...it, recent: 'added' } : it);
  }
  // Return the FULL list — the graph ring is capped in useExpandableGraph; the
  // list below shows everything.
  return items;
}

// Fetch the core payload for any entity kind — used when drilling into a
// non-root item so we can call getRootNodes on it.
export async function fetchEntityCore(entityKind, entityId, authFetch) {
  const url = {
    'user':           `/api/user/${encodeURIComponent(entityId)}`,
    'resource':       `/api/resources/${encodeURIComponent(entityId)}`,
    'access-package': `/api/access-package/${encodeURIComponent(entityId)}`,
    'identity':       `/api/identities/${encodeURIComponent(entityId)}`,
    'context':        `/api/contexts/${encodeURIComponent(entityId)}`,
  }[entityKind];
  if (!url) return null;
  const r = await authFetch(url);
  if (!r.ok) return null;
  return r.json();
}

// Some item kinds (leaf, policy row, review row) can't expand further —
// the graph should just open the detail tab on click or do nothing.
export function isExpandableItem(entityKind) {
  return ['user', 'resource', 'access-package', 'identity', 'context'].includes(entityKind);
}

// Pull the extras the fetchers need from a freshly-loaded core payload.
// Called after drilling into an item so we can populate the secondary
// fanouts without re-fetching the same endpoints.
export function extrasFromCore(entityKind, core) {
  if (!core) return {};
  // v6: Principals/Identities/Resources don't carry a contextId column any
  // more; the contexts category fetches its list lazily via the dedicated
  // endpoint, so no per-core extras are needed here for it.
  switch (entityKind) {
    case 'user':
      // So the "Linked Resource" node resolves when you drill into a user node
      // from another entity's graph (not just on the user's own detail page).
      return { linkedResource: core.linkedResource };
    case 'resource':
      // The owners travel with the core payload; no endpoint to ask again.
      return { owners: core.owners };
    case 'access-package':
      return { catalogId: core.attributes?.catalogId, catalogName: core.attributes?.catalogName };
    case 'identity':
      return { members: core.members, aggregateAssignments: core.aggregateAssignments, contextCount: core.contextCount };
    case 'context':
      return { members: core.members, subContexts: core.subContexts };
    default:
      return {};
  }
}
