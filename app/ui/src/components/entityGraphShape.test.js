import { describe, it, expect } from 'vitest';
import {
  MAX_ITEMS_PER_FANOUT,
  capItems,
  getRootNodes,
  fetchCategoryItems,
  fetchEntityCore,
  isExpandableItem,
  extrasFromCore,
} from '@ui/components/entityGraphShape';

// A minimal authFetch stub: keys are URL substrings → body. Returns a
// fetch-Response-shaped object. Unmatched URLs resolve as { ok: false }.
function stub(map = {}) {
  return async (url) => {
    const key = Object.keys(map).find((k) => String(url).includes(k));
    if (key == null) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => map[key] };
  };
}

describe('capItems', () => {
  it('returns [] for null/undefined', () => {
    expect(capItems(null)).toEqual([]);
    expect(capItems(undefined)).toEqual([]);
  });

  it('returns the list unchanged when at or below the cap', () => {
    const items = Array.from({ length: MAX_ITEMS_PER_FANOUT }, (_, i) => ({ key: `k${i}` }));
    expect(capItems(items)).toBe(items);
  });

  it('caps and appends a non-clickable overflow marker when over the cap', () => {
    const items = Array.from({ length: MAX_ITEMS_PER_FANOUT + 5 }, (_, i) => ({ key: `k${i}` }));
    const out = capItems(items);
    expect(out).toHaveLength(MAX_ITEMS_PER_FANOUT);
    const overflow = out[out.length - 1];
    expect(overflow.overflow).toBe(true);
    expect(overflow.key).toBe('__overflow__');
    // 15 total, keep first 9, marker counts the remaining 6.
    expect(overflow.label).toContain('+6 more');
    // The first N-1 originals are preserved.
    expect(out.slice(0, MAX_ITEMS_PER_FANOUT - 1)).toEqual(items.slice(0, MAX_ITEMS_PER_FANOUT - 1));
  });

  // The graph ring shows current access only — it must agree with the category
  // count, which excludes deleted-in-source rows.
  it('leaves historical (deleted) items out of the graph ring', () => {
    const items = [{ key: 'live' }, { key: 'old', deleted: true }];
    expect(capItems(items)).toEqual([{ key: 'live' }]);
  });

  it('caps on the current items, not on current + history', () => {
    // 10 current + 3 historical: exactly at the cap once history is dropped.
    const current = Array.from({ length: MAX_ITEMS_PER_FANOUT }, (_, i) => ({ key: `c${i}` }));
    const items = [...current, { key: 'h1', deleted: true }, { key: 'h2', deleted: true }, { key: 'h3', deleted: true }];
    const out = capItems(items);
    expect(out).toEqual(current);
    expect(out.some((n) => n.overflow)).toBe(false);
  });

  it('counts only current items in the overflow marker', () => {
    const current = Array.from({ length: MAX_ITEMS_PER_FANOUT + 2 }, (_, i) => ({ key: `c${i}` }));
    const out = capItems([...current, { key: 'h', deleted: true }]);
    expect(out[out.length - 1].label).toContain('+3 more');
  });
});

describe('getRootNodes', () => {
  it('returns [] for an unknown entity kind', () => {
    expect(getRootNodes('nope', {})).toEqual([]);
  });

  it('builds user root nodes from core counts/extras', () => {
    const core = {
      membershipByType: { Direct: 3, Indirect: 2, Eligible: 4 },
      directReportCount: 5,
      contextCount: 7,
      accessPackageCount: 2,
    };
    const nodes = getRootNodes('user', core, {
      manager: { id: 'm1', displayName: 'Boss' },
      identityInfo: { identity: { id: 'i1' } },
    });
    const by = Object.fromEntries(nodes.map((n) => [n.key, n]));
    expect(by.manager.count).toBe(1);
    expect(by.reports.count).toBe(5);
    expect(by.contexts.count).toBe(7);
    // Buckets are the universal assignmentTypes now, not "Groups (…)".
    expect(by['assignments-direct'].count).toBe(3);
    expect(by['assignments-indirect'].count).toBe(2);
    expect(by['assignments-eligible'].count).toBe(4);
    expect(by['access-packages'].count).toBe(2);
    expect(by.identity.count).toBe(1);
    // Retired buckets are gone.
    expect(by['groups-owner']).toBeUndefined();
    expect(by['oauth2-grants']).toBeUndefined();
    // Every root node is a category.
    expect(nodes.every((n) => n.kind === 'category')).toBe(true);
  });

  it('defaults user counts to 0 when core fields are missing', () => {
    const nodes = getRootNodes('user', {});
    expect(nodes.every((n) => n.count === 0)).toBe(true);
    const manager = nodes.find((n) => n.key === 'manager');
    expect(manager.count).toBe(0); // no manager extra
  });

  it('builds resource root nodes from assignmentByType', () => {
    const core = {
      assignmentByType: { Direct: 4, Indirect: 3, Eligible: 1 },
      accessPackageCount: 6,
      parentResourceCount: 9,
      contextCount: 8,
    };
    const by = Object.fromEntries(getRootNodes('resource', core).map((n) => [n.key, n]));
    expect(by['members-direct'].count).toBe(4);
    expect(by['members-indirect'].count).toBe(3);
    expect(by['members-eligible'].count).toBe(1);
    expect(by['members-governed']).toBeUndefined();
    expect(by['members-owner']).toBeUndefined();
    expect(by['business-roles'].count).toBe(6);
    expect(by.parents.count).toBe(9);
    expect(by.contexts.count).toBe(8);
  });

  it('adds an Owners node to a resource only when it has owners', () => {
    const keys = (core) => getRootNodes('resource', core).map((n) => n.key);
    expect(keys({})).not.toContain('owners');
    expect(keys({ owners: [] })).not.toContain('owners');
    const nodes = getRootNodes('resource', { owners: [{ principalId: 'p1' }, { principalId: null }] });
    expect(nodes.find((n) => n.key === 'owners')).toEqual({ key: 'owners', label: 'Owners', count: 2, kind: 'category' });
  });

  it('adds an Owned Resources node to a user only when they own something', () => {
    const keys = (core) => getRootNodes('user', core).map((n) => n.key);
    expect(keys({})).not.toContain('owned-resources');
    expect(keys({ ownedResourceCount: 0 })).not.toContain('owned-resources');
    const nodes = getRootNodes('user', { ownedResourceCount: 3 });
    expect(nodes.find((n) => n.key === 'owned-resources'))
      .toEqual({ key: 'owned-resources', label: 'Owned Resources', count: 3, kind: 'category' });
  });

  it('builds access-package root nodes and coerces string counts', () => {
    const core = {
      assignmentCount: '12',
      groupCount: '3',
      attributes: { catalogId: 'cat1' },
    };
    const by = Object.fromEntries(getRootNodes('access-package', core).map((n) => [n.key, n]));
    expect(by.assignments.count).toBe(12);
    expect(by.resources.count).toBe(3);
    expect(by.catalog.count).toBe(1);
  });

  it('access-package catalog count is 0 without a catalogId', () => {
    const by = Object.fromEntries(getRootNodes('access-package', { attributes: {} }).map((n) => [n.key, n]));
    expect(by.catalog.count).toBe(0);
  });

  it('builds identity root nodes from members length + contextCount', () => {
    const core = { members: [{ principalId: 'p1' }, { principalId: 'p2' }], contextCount: 4 };
    const by = Object.fromEntries(getRootNodes('identity', core).map((n) => [n.key, n]));
    expect(by.accounts).toMatchObject({ label: 'Linked Accounts', count: 2, kind: 'category' });
    expect(by.contexts.count).toBe(4);
  });

  it('identity counts default to 0 when fields missing', () => {
    const by = Object.fromEntries(getRootNodes('identity', {}).map((n) => [n.key, n]));
    expect(by.accounts.count).toBe(0);
    expect(by.contexts.count).toBe(0);
  });

  it('builds context root nodes from members + subContexts lengths', () => {
    const core = { members: [{}, {}, {}], subContexts: [{}] };
    const by = Object.fromEntries(getRootNodes('context', core).map((n) => [n.key, n]));
    expect(by.members.count).toBe(3);
    expect(by.subcontexts.count).toBe(1);
  });

  it('prepends recent pseudo-categories ahead of the base nodes', () => {
    const nodes = getRootNodes('user', {}, {
      recent: { addedCount: 2, removedCount: 1 },
    });
    expect(nodes[0].key).toBe('recently-added');
    expect(nodes[0].recent).toBe('added');
    expect(nodes[1].key).toBe('recently-removed');
    expect(nodes[1].recent).toBe('removed');
  });

  it('omits a recent bucket whose count is zero', () => {
    const nodes = getRootNodes('user', {}, { recent: { addedCount: 0, removedCount: 3 } });
    const keys = nodes.map((n) => n.key);
    expect(keys).toContain('recently-removed');
    expect(keys).not.toContain('recently-added');
  });
});

describe('fetchCategoryItems — recent buckets (no API call)', () => {
  it('maps the cached added/removed events into item nodes', async () => {
    const recent = {
      added: [
        { counterpartyKind: 'user', counterpartyId: 'u1', counterpartyLabel: 'Alice' },
        { summary: 'something', at: '2026-01-01' },
      ],
      removed: [{ counterpartyKind: 'resource', counterpartyId: 'r1', counterpartyLabel: 'Grp' }],
    };
    const added = await fetchCategoryItems('user', 'u', 'recently-added', stub(), { recent });
    expect(added).toHaveLength(2);
    expect(added[0]).toMatchObject({ key: 'user:u1', label: 'Alice', recent: 'added', entityKind: 'user' });
    // Event without a counterpartyId falls back to leaf + at-keyed.
    expect(added[1].entityKind).toBe('leaf');
    expect(added[1].key).toBe('leaf:2026-01-01');

    const removed = await fetchCategoryItems('user', 'u', 'recently-removed', stub(), { recent });
    expect(removed[0].recent).toBe('removed');
  });

  it('returns [] when the recent bucket is empty/absent', async () => {
    const out = await fetchCategoryItems('user', 'u', 'recently-added', stub(), {});
    expect(out).toEqual([]);
  });
});

describe('fetchCategoryItems — user categories', () => {
  it('manager from extras, no fetch', async () => {
    const out = await fetchCategoryItems('user', 'u1', 'manager', stub(), {
      manager: { id: 'm1', displayName: 'Boss' },
    });
    expect(out).toEqual([
      { key: 'user:m1', label: 'Boss', kind: 'item', entityKind: 'user', entityId: 'm1' },
    ]);
  });

  it('manager returns [] when no manager extra', async () => {
    expect(await fetchCategoryItems('user', 'u1', 'manager', stub(), {})).toEqual([]);
  });

  it('reports via org-chart endpoint', async () => {
    const af = stub({ '/api/org-chart/user/': { reports: [{ id: 'r1', displayName: 'Rep' }] } });
    const out = await fetchCategoryItems('user', 'u1', 'reports', af, {});
    expect(out).toEqual([
      { key: 'user:r1', label: 'Rep', kind: 'item', entityKind: 'user', entityId: 'r1' },
    ]);
  });

  it('contexts mapped to context items', async () => {
    const af = stub({ '/contexts': [{ id: 'c1', displayName: 'Ctx' }] });
    const out = await fetchCategoryItems('user', 'u1', 'contexts', af, {});
    expect(out[0]).toMatchObject({ key: 'context:c1', entityKind: 'context' });
  });

  it('assignments-direct filters memberships by type and carries resourceType', async () => {
    const af = stub({
      '/memberships': [
        { resourceId: 'g1', resourceDisplayName: 'G1', resourceType: 'Group', membershipType: 'Direct' },
        { resourceId: 'o1', resourceDisplayName: 'O1', resourceType: 'GroupOwnership', membershipType: 'Direct' },
        { resourceId: 'br1', resourceDisplayName: 'BR', resourceType: 'BusinessRole', membershipType: 'Direct' },
        { resourceId: 'g2', groupDisplayName: 'G2', resourceType: 'Group', membershipType: 'Indirect' },
      ],
    });
    const out = await fetchCategoryItems('user', 'u1', 'assignments-direct', af, {});
    expect(out).toHaveLength(3);
    // resourceType rides along so the list can show what KIND each row is.
    expect(out[0]).toMatchObject({ key: 'resource:g1', label: 'G1', entityKind: 'resource', resourceType: 'Group' });
    expect(out[1]).toMatchObject({ resourceType: 'GroupOwnership' });
    // A BusinessRole assignment opens the access-package detail page.
    expect(out[2]).toMatchObject({ entityKind: 'access-package', resourceType: 'BusinessRole' });
  });

  it('assignments-indirect falls back to groupDisplayName', async () => {
    const af = stub({
      '/memberships': [{ resourceId: 'g2', groupDisplayName: 'G2', membershipType: 'Indirect' }],
    });
    const out = await fetchCategoryItems('user', 'u1', 'assignments-indirect', af, {});
    expect(out[0].label).toBe('G2');
  });

  it('access-packages mapped with accessPackageName', async () => {
    const af = stub({ '/access-packages': [{ resourceId: 'ap1', accessPackageName: 'AP' }] });
    const out = await fetchCategoryItems('user', 'u1', 'access-packages', af, {});
    expect(out[0]).toMatchObject({ key: 'access-package:ap1', label: 'AP', entityKind: 'access-package' });
    expect(out[0]).not.toHaveProperty('deleted');
  });

  // A role deleted in the source and its re-created twin share a name; only
  // the flag tells the list which one is history.
  it('access-packages carry the historical flag and deletion time', async () => {
    const af = stub({
      '/access-packages': [
        { resourceId: 'new', accessPackageName: 'Head of Finance', deleted: false, deletedAt: null },
        { resourceId: 'old', accessPackageName: 'Head of Finance', deleted: true, deletedAt: '2026-09-08T14:32:00Z' },
      ],
    });
    const out = await fetchCategoryItems('user', 'u1', 'access-packages', af, {});
    expect(out[0]).not.toHaveProperty('deleted');
    expect(out[1]).toMatchObject({ entityId: 'old', deleted: true, deletedAt: '2026-09-08T14:32:00Z' });
  });

  it('assignment buckets carry the historical flag from /memberships', async () => {
    const af = stub({
      '/memberships': [
        { resourceId: 'g1', resourceDisplayName: 'G1', resourceType: 'Group', membershipType: 'Direct', deleted: true },
      ],
    });
    const out = await fetchCategoryItems('user', 'u1', 'assignments-direct', af, {});
    // No deletion time from the API → null, never undefined.
    expect(out[0]).toMatchObject({ deleted: true, deletedAt: null });
  });

  it('identity from extras', async () => {
    const out = await fetchCategoryItems('user', 'u1', 'identity', stub(), {
      identityInfo: { identity: { id: 'i1', displayName: 'Person' } },
    });
    expect(out[0]).toMatchObject({ key: 'identity:i1', entityKind: 'identity' });
    expect(await fetchCategoryItems('user', 'u1', 'identity', stub(), {})).toEqual([]);
  });

  it('owned-resources map to resource items carrying their type; a business role opens its own page', async () => {
    const af = stub({
      '/api/user/u1/owned-resources': [
        { resourceId: 'r1', displayName: 'ENT_A', resourceType: 'Entitlement', via: 'link' },
        { resourceId: 'b1', displayName: 'Clerk', resourceType: 'BusinessRole', via: 'reference' },
      ],
    });
    const out = await fetchCategoryItems('user', 'u1', 'owned-resources', af, {});
    expect(out).toEqual([
      { key: 'resource:r1', label: 'ENT_A', kind: 'item', entityKind: 'resource', entityId: 'r1', resourceType: 'Entitlement' },
      { key: 'access-package:b1', label: 'Clerk', kind: 'item', entityKind: 'access-package', entityId: 'b1', resourceType: 'BusinessRole' },
    ]);
  });

  it('unknown user category returns []', async () => {
    expect(await fetchCategoryItems('user', 'u1', 'nope', stub(), {})).toEqual([]);
  });
});

describe('fetchCategoryItems — resource categories', () => {
  it('members-direct filters assignments by assignmentType', async () => {
    const af = stub({
      '/assignments': [
        { principalId: 'p1', principalDisplayName: 'A', assignmentType: 'Direct' },
        { principalId: 'p2', principalDisplayName: 'B', assignmentType: 'Owner' },
      ],
    });
    const out = await fetchCategoryItems('resource', 'r1', 'members-direct', af, {});
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ key: 'user:p1', label: 'A', entityKind: 'user' });
  });

  it('business-roles map to access-package items with fallback name', async () => {
    const af = stub({
      '/business-roles': [
        { businessRoleId: 'b1', businessRoleName: 'BR' },
        { businessRoleId: 'b2' },
      ],
    });
    const out = await fetchCategoryItems('resource', 'r1', 'business-roles', af, {});
    expect(out[0]).toMatchObject({ key: 'access-package:b1', label: 'BR', entityKind: 'access-package' });
    expect(out[1].label).toBe('Unnamed');
  });

  it('parents pick access-package vs resource kind by parentResourceType', async () => {
    const af = stub({
      '/parent-resources': [
        { parentResourceId: 'x1', parentDisplayName: 'Role', parentResourceType: 'BusinessRole' },
        { parentResourceId: 'x2', parentDisplayName: 'Grp', parentResourceType: 'Group' },
      ],
    });
    const out = await fetchCategoryItems('resource', 'r1', 'parents', af, {});
    expect(out[0].entityKind).toBe('access-package');
    expect(out[1].entityKind).toBe('resource');
  });

  it('contexts map to context items', async () => {
    const af = stub({ '/contexts': [{ id: 'c1', displayName: 'Ctx' }] });
    const out = await fetchCategoryItems('resource', 'r1', 'contexts', af, {});
    expect(out[0].entityKind).toBe('context');
  });

  it('owners come from the core payload: an account opens, a source-only name is a leaf', async () => {
    const owners = [
      { principalId: 'p1', displayName: 'Ada', via: 'link' },
      { principalId: null, displayName: 'Gone Person', via: 'source' },
    ];
    const out = await fetchCategoryItems('resource', 'r1', 'owners', stub(), { owners });
    expect(out).toEqual([
      { key: 'user:p1', label: 'Ada', kind: 'item', entityKind: 'user', entityId: 'p1' },
      { key: 'leaf:source:Gone Person', label: 'Gone Person', kind: 'item', entityKind: 'leaf', entityId: 'source:Gone Person' },
    ]);
    expect(await fetchCategoryItems('resource', 'r1', 'owners', stub(), {})).toEqual([]);
  });

  it('unknown resource category returns []', async () => {
    expect(await fetchCategoryItems('resource', 'r1', 'nope', stub(), {})).toEqual([]);
  });
});

describe('fetchCategoryItems — a group nested in a group', () => {
  const rows = [
    { principalId: 'u1', principalKind: 'principal', principalDisplayName: 'Ada', assignmentType: 'Direct' },
    { principalId: 'g7', principalKind: 'resource', principalResourceType: 'Group', principalDisplayName: 'Nested', assignmentType: 'Direct' },
    { principalId: 'u2', principalKind: 'principal', principalDisplayName: 'Bob', assignmentType: 'Direct' },
    { principalId: 'br', principalKind: 'resource', principalResourceType: 'BusinessRole', principalDisplayName: 'Role', assignmentType: 'Direct' },
  ];

  it('a member that is a group is a resource item carrying its type, not a user', async () => {
    const out = await fetchCategoryItems('resource', 'r1', 'members-direct', stub({ '/assignments': rows }), {});
    const nested = out.find((i) => i.entityId === 'g7');
    expect(nested).toEqual({ key: 'resource:g7', label: 'Nested', kind: 'item', entityKind: 'resource', entityId: 'g7', resourceType: 'Group' });
    // A business role opens its own page.
    expect(out.find((i) => i.entityId === 'br')).toMatchObject({ key: 'access-package:br', entityKind: 'access-package', resourceType: 'BusinessRole' });
    // An account stays a user, with no resource type.
    expect(out.find((i) => i.entityId === 'u1')).toEqual({ key: 'user:u1', label: 'Ada', kind: 'item', entityKind: 'user', entityId: 'u1' });
  });

  it('lists the nested groups before the accounts, each in the order the API gave', async () => {
    const out = await fetchCategoryItems('resource', 'r1', 'members-direct', stub({ '/assignments': rows }), {});
    expect(out.map((i) => i.entityId)).toEqual(['g7', 'br', 'u1', 'u2']);
  });
});

describe('fetchCategoryItems — access-package categories', () => {
  it('assignments map principals to user items', async () => {
    const af = stub({ '/assignments': [{ principalId: 'p1', targetDisplayName: 'User One' }] });
    const out = await fetchCategoryItems('access-package', 'ap1', 'assignments', af, {});
    expect(out[0]).toMatchObject({ key: 'user:p1', label: 'User One', entityKind: 'user' });
  });

  it('resources use the first available display name fallback', async () => {
    const af = stub({
      '/resource-roles': [
        { childResourceId: 'c1', resourceDisplayName: 'R1' },
        { childResourceId: 'c2', roleName: 'RoleOnly' },
      ],
    });
    const out = await fetchCategoryItems('access-package', 'ap1', 'resources', af, {});
    expect(out[0].label).toBe('R1');
    expect(out[1].label).toBe('RoleOnly');
  });

  it('policies/reviews/requests map to leaf items', async () => {
    const af = stub({
      '/policies': [{ id: 'pol1', displayName: 'Pol' }],
      '/reviews': [{ id: 'rev1', principalDisplayName: 'Rev' }],
      '/requests': [{ id: 'req1', requestorDisplayName: 'Req' }],
    });
    const pol = await fetchCategoryItems('access-package', 'ap1', 'policies', af, {});
    expect(pol[0]).toMatchObject({ key: 'leaf:pol1', entityKind: 'leaf', label: 'Pol' });
    const rev = await fetchCategoryItems('access-package', 'ap1', 'reviews', af, {});
    expect(rev[0].label).toBe('Rev');
    const req = await fetchCategoryItems('access-package', 'ap1', 'requests', af, {});
    expect(req[0].label).toBe('Req');
  });

  it('catalog uses extras and opens as a context, [] without catalogId', async () => {
    const out = await fetchCategoryItems('access-package', 'ap1', 'catalog', stub(), {
      catalogId: 'cat1', catalogName: 'Catalog One',
    });
    expect(out[0]).toMatchObject({ key: 'context:cat1', label: 'Catalog One', entityKind: 'context' });
    expect(await fetchCategoryItems('access-package', 'ap1', 'catalog', stub(), {})).toEqual([]);
  });
});

describe('fetchCategoryItems — identity categories', () => {
  it('accounts come from extras.members, no fetch', async () => {
    const out = await fetchCategoryItems('identity', 'i1', 'accounts', stub(), {
      members: [{ principalId: 'p1', displayName: 'Acct' }],
    });
    expect(out[0]).toMatchObject({ key: 'user:p1', label: 'Acct', entityKind: 'user' });
    expect(await fetchCategoryItems('identity', 'i1', 'accounts', stub(), {})).toEqual([]);
  });

  it('contexts fetched via endpoint', async () => {
    const af = stub({ '/contexts': [{ id: 'c1', displayName: 'Ctx' }] });
    const out = await fetchCategoryItems('identity', 'i1', 'contexts', af, {});
    expect(out[0].entityKind).toBe('context');
  });

  it('assignment categories annotate items with via/viaType/viaPrimary and unique keys', async () => {
    const af = stub({
      '/assignments': [
        {
          resourceId: 'r1', resourceDisplayName: 'Res1', resourceType: 'Group',
          principalId: 'p1', principalDisplayName: 'Acct A', accountType: 'cloud', isPrimary: true,
        },
        {
          resourceId: 'r2', resourceDisplayName: 'BR', resourceType: 'BusinessRole',
          userPrincipalName: 'upn@x', accountType: 'onprem', isPrimary: false,
        },
      ],
    });
    const out = await fetchCategoryItems('identity', 'i1', 'assignments-direct', af, {});
    expect(out[0]).toMatchObject({
      key: 'resource:r1:p1', entityKind: 'resource', resourceType: 'Group', via: 'Acct A', viaType: 'cloud', viaPrimary: true,
    });
    // BusinessRole resourceType → access-package kind; via falls back to UPN; no principalId in key.
    expect(out[1]).toMatchObject({
      key: 'access-package:r2:', entityKind: 'access-package', resourceType: 'BusinessRole', via: 'upn@x', viaPrimary: false,
    });
  });

  it('unknown identity category returns []', async () => {
    expect(await fetchCategoryItems('identity', 'i1', 'nope', stub(), {})).toEqual([]);
  });
});

describe('fetchCategoryItems — context categories', () => {
  it('members and subcontexts come from extras', async () => {
    const extras = {
      members: [{ id: 'm1', displayName: 'M1' }],
      subContexts: [{ id: 's1', displayName: 'S1' }],
    };
    const members = await fetchCategoryItems('context', 'c1', 'members', stub(), extras);
    expect(members[0]).toMatchObject({ key: 'user:m1', entityKind: 'user' });
    const subs = await fetchCategoryItems('context', 'c1', 'subcontexts', stub(), extras);
    expect(subs[0]).toMatchObject({ key: 'context:s1', entityKind: 'context' });
  });
});

describe('fetchCategoryItems — recent tagging of regular fanouts', () => {
  it('tags items whose entityId is in recent.addedIds', async () => {
    const af = stub({
      '/assignments': [
        { principalId: 'p1', principalDisplayName: 'A', assignmentType: 'Direct' },
        { principalId: 'p2', principalDisplayName: 'B', assignmentType: 'Direct' },
      ],
    });
    const out = await fetchCategoryItems('resource', 'r1', 'members-direct', af, {
      recent: { addedIds: new Set(['p1']) },
    });
    expect(out.find((i) => i.entityId === 'p1').recent).toBe('added');
    expect(out.find((i) => i.entityId === 'p2').recent).toBeUndefined();
  });
});

describe('fetchEntityCore', () => {
  it('returns the parsed core for a known kind', async () => {
    const af = stub({ '/api/user/': { id: 'u1', contextCount: 2 } });
    expect(await fetchEntityCore('user', 'u1', af)).toEqual({ id: 'u1', contextCount: 2 });
  });

  it('returns null for an unknown kind (no URL)', async () => {
    expect(await fetchEntityCore('nope', 'x', stub())).toBeNull();
  });

  it('returns null when the response is not ok', async () => {
    const af = async () => ({ ok: false, status: 500, json: async () => ({}) });
    expect(await fetchEntityCore('user', 'u1', af)).toBeNull();
  });
});

describe('isExpandableItem', () => {
  it('true for drillable kinds, false otherwise', () => {
    for (const k of ['user', 'resource', 'access-package', 'identity', 'context']) {
      expect(isExpandableItem(k)).toBe(true);
    }
    expect(isExpandableItem('leaf')).toBe(false);
    expect(isExpandableItem('policy')).toBe(false);
    expect(isExpandableItem(undefined)).toBe(false);
  });
});

describe('extrasFromCore', () => {
  it('returns {} for null core', () => {
    expect(extrasFromCore('user', null)).toEqual({});
  });

  it('resource pulls the owners that came with the core payload', () => {
    const owners = [{ principalId: 'p1', displayName: 'Ada' }];
    expect(extrasFromCore('resource', { owners })).toEqual({ owners });
  });

  it('access-package pulls catalog id/name from attributes', () => {
    expect(extrasFromCore('access-package', { attributes: { catalogId: 'c', catalogName: 'N' } }))
      .toEqual({ catalogId: 'c', catalogName: 'N' });
  });

  it('identity pulls members/aggregateAssignments/contextCount', () => {
    const core = { members: [{ id: 'p' }], aggregateAssignments: [1], contextCount: 3 };
    expect(extrasFromCore('identity', core)).toEqual({
      members: [{ id: 'p' }], aggregateAssignments: [1], contextCount: 3,
    });
  });

  it('context pulls members/subContexts', () => {
    expect(extrasFromCore('context', { members: [1], subContexts: [2] }))
      .toEqual({ members: [1], subContexts: [2] });
  });

  it('user carries linkedResource; resource gets no extras', () => {
    expect(extrasFromCore('user', { foo: 1 })).toEqual({ linkedResource: undefined });
    expect(extrasFromCore('user', { linkedResource: { id: 'r1' } })).toEqual({ linkedResource: { id: 'r1' } });
    expect(extrasFromCore('resource', { foo: 1 })).toEqual({});
  });
});

describe('principal→principal relationship nodes (owners / sponsors / linked resource)', () => {
  it('adds owner/sponsor/reverse + linked-resource nodes only when present', () => {
    const core = {
      ownerCount: 2, sponsorCount: 1, ownedAgentCount: 3, sponsoredGuestCount: 4,
      linkedResource: { id: 'app1', displayName: 'HR Copilot', resourceType: 'Application' },
    };
    const by = Object.fromEntries(getRootNodes('user', core).map((n) => [n.key, n]));
    expect(by.owners.count).toBe(2);
    expect(by.sponsors.count).toBe(1);
    expect(by['owned-agents'].count).toBe(3);
    expect(by['sponsored-guests'].count).toBe(4);
    expect(by['linked-resource'].count).toBe(1);
  });

  it('omits every relationship node when the counts are zero / absent', () => {
    const by = Object.fromEntries(getRootNodes('user', {}).map((n) => [n.key, n]));
    for (const k of ['owners', 'sponsors', 'owned-agents', 'sponsored-guests', 'linked-resource']) {
      expect(by[k]).toBeUndefined();
    }
  });

  it('linked-resource item comes from extras and opens the resource page', async () => {
    const out = await fetchCategoryItems('user', 'u1', 'linked-resource', stub(), {
      linkedResource: { id: 'app1', displayName: 'HR Copilot', resourceType: 'Application' },
    });
    expect(out[0]).toMatchObject({ key: 'resource:app1', entityKind: 'resource', resourceType: 'Application' });
    expect(await fetchCategoryItems('user', 'u1', 'linked-resource', stub(), {})).toEqual([]);
  });

  it.each([
    ['owners', 'type=Owner&reverse=false'],
    ['sponsors', 'type=Sponsor&reverse=false'],
    ['owned-agents', 'type=Owner&reverse=true'],
    ['sponsored-guests', 'type=Sponsor&reverse=true'],
  ])('%s hits the principal-relationships endpoint with %s', async (categoryKey, query) => {
    let calledUrl = '';
    const af = async (url) => {
      calledUrl = String(url);
      return { ok: true, status: 200, json: async () => [{ principalId: 'p9', displayName: 'Counterparty' }] };
    };
    const out = await fetchCategoryItems('user', 'u1', categoryKey, af, {});
    expect(calledUrl).toContain('/api/user/u1/principal-relationships?');
    expect(calledUrl).toContain(query);
    expect(out[0]).toMatchObject({ key: 'user:p9', label: 'Counterparty', entityKind: 'user' });
  });

  it('shows the synced source on a copy and the copies on a source, only when there are any', () => {
    const copy = Object.fromEntries(getRootNodes('user', { syncedFromCount: 1 }).map((n) => [n.key, n]));
    expect(copy['synced-from']).toMatchObject({ label: 'Synced From', count: 1 });
    expect(copy['synced-copies']).toBeUndefined();
    const source = Object.fromEntries(getRootNodes('user', { syncedCopyCount: 2 }).map((n) => [n.key, n]));
    expect(source['synced-copies']).toMatchObject({ label: 'Synced To', count: 2 });
    expect(source['synced-from']).toBeUndefined();
  });

  it.each([
    ['synced-from', 'type=SyncedFrom&reverse=false'],
    ['synced-copies', 'type=SyncedFrom&reverse=true'],
  ])('%s asks for %s and names the directory, because both halves share one name', async (categoryKey, query) => {
    let calledUrl = '';
    const af = async (url) => {
      calledUrl = String(url);
      return { ok: true, status: 200, json: async () => [
        { principalId: 'p9', displayName: 'Ann Lee', systemDisplayName: 'Active Directory (corp)' },
        { principalId: 'p8', displayName: 'Ann Lee' },
      ] };
    };
    const out = await fetchCategoryItems('user', 'u1', categoryKey, af, {});
    expect(calledUrl).toContain(query);
    expect(out.map((i) => i.label)).toEqual(['Ann Lee (Active Directory (corp))', 'Ann Lee']);
  });

  it('keeps an owner name as it is, even when the row names a directory', async () => {
    const af = async () => ({ ok: true, status: 200, json: async () => [{ principalId: 'p9', displayName: 'Bo', systemDisplayName: 'Entra' }] });
    expect((await fetchCategoryItems('user', 'u1', 'owners', af, {}))[0].label).toBe('Bo');
  });
});

// Every relationship list keeps history apart from current access: whatever the
// endpoint marks as deleted must reach the item as `deleted` + `deletedAt`, and
// nothing else may. Each case returns one live row and one historical row.
describe('fetchCategoryItems — history flag on every relationship list', () => {
  const AT = '2026-09-08T14:32:00Z';
  const flagged = (out) => out.map((i) => [i.entityId, !!i.deleted, i.deletedAt ?? null]);

  it.each([
    ['resource', 'members-direct', '/assignments', [
      { principalId: 'p1', principalDisplayName: 'A', assignmentType: 'Direct', deleted: false, deletedAt: null },
      { principalId: 'p2', principalDisplayName: 'B', assignmentType: 'Direct', deleted: true, deletedAt: AT },
    ]],
    ['resource', 'business-roles', '/business-roles', [
      { businessRoleId: 'p1', businessRoleName: 'A', deleted: false },
      { businessRoleId: 'p2', businessRoleName: 'A', deleted: true, deletedAt: AT },
    ]],
    ['resource', 'parents', '/parent-resources', [
      { parentResourceId: 'p1', parentDisplayName: 'A', parentResourceType: 'Group' },
      { parentResourceId: 'p2', parentDisplayName: 'B', parentResourceType: 'Group', deleted: true, deletedAt: AT },
    ]],
    ['access-package', 'assignments', '/assignments', [
      { principalId: 'p1', targetDisplayName: 'A' },
      { principalId: 'p2', targetDisplayName: 'B', deleted: true, deletedAt: AT },
    ]],
    ['access-package', 'resources', '/resource-roles', [
      { childResourceId: 'p1', resourceDisplayName: 'A' },
      { childResourceId: 'p2', resourceDisplayName: 'B', deleted: true, deletedAt: AT },
    ]],
    ['identity', 'assignments-direct', '/assignments', [
      { resourceId: 'p1', resourceDisplayName: 'A', resourceType: 'Group', principalId: 'acc' },
      { resourceId: 'p2', resourceDisplayName: 'B', resourceType: 'Group', principalId: 'acc', deleted: true, deletedAt: AT },
    ]],
    ['user', 'owners', '/principal-relationships', [
      { principalId: 'p1', displayName: 'A' },
      { principalId: 'p2', displayName: 'B', deleted: true, deletedAt: AT },
    ]],
  ])('%s → %s carries the flag from %s', async (kind, category, path, rows) => {
    const out = await fetchCategoryItems(kind, 'x', category, stub({ [path]: rows }), {});
    expect(flagged(out)).toEqual([['p1', false, null], ['p2', true, AT]]);
  });

  it('a deleted manager is listed as history and not counted', async () => {
    const manager = { id: 'm1', displayName: 'Boss', deleted: true, deletedAt: AT };
    const out = await fetchCategoryItems('user', 'u1', 'manager', stub(), { manager });
    expect(flagged(out)).toEqual([['m1', true, AT]]);
    const node = getRootNodes('user', {}, { manager }).find((n) => n.key === 'manager');
    expect(node.count).toBe(0);
    const live = getRootNodes('user', {}, { manager: { id: 'm2' } }).find((n) => n.key === 'manager');
    expect(live.count).toBe(1);
  });

  it('a direct report with only its own deletedAt is history too', async () => {
    const af = stub({ '/api/org-chart/user/': { reports: [{ id: 'r1', displayName: 'Rep' }, { id: 'r2', displayName: 'Gone', deletedAt: AT }] } });
    const out = await fetchCategoryItems('user', 'u1', 'reports', af, {});
    expect(flagged(out)).toEqual([['r1', false, null], ['r2', true, AT]]);
  });

  it('a deleted linked account is history in the list and left out of the count', async () => {
    const members = [{ principalId: 'a1', displayName: 'Live' }, { principalId: 'a2', displayName: 'Gone', deletedAt: AT }];
    const out = await fetchCategoryItems('identity', 'i1', 'accounts', stub(), { members });
    expect(flagged(out)).toEqual([['a1', false, null], ['a2', true, AT]]);
    const accounts = getRootNodes('identity', { members }).find((n) => n.key === 'accounts');
    expect(accounts.count).toBe(1);
  });
});

describe('toItem behaviour via item shapes', () => {
  it('falls back label to id then (unknown), and uses empty id when missing', async () => {
    // A member with no id/displayName exercises the `(unknown)` + '' id path.
    const out = await fetchCategoryItems('context', 'c1', 'members', stub(), {
      members: [{}],
    });
    expect(out[0]).toMatchObject({ key: 'user:', label: '(unknown)', entityId: '' });
  });
});
