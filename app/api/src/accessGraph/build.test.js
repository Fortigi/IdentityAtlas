import { describe, it, expect } from 'vitest';
import { buildAccessGraph, clusterMembers, LIMITS } from './build.js';

// An in-memory tenant, read through the same loader interface as the SQL.
//   focus group F holds: user u1 (direct), nested group N (direct), owner o1,
//   business role BR Contains F, and BR is held by u2 (governed).
//   N holds 12 users (more than LIMITS.clusterAccountsAt) and u1.
//   F is a member of group P; app role AR is held by F and is part of app A.
//   Person i1 has accounts u1 and u9.
function tenant(over = {}) {
  const many = Array.from({ length: over.many ?? 12 }, (_, i) => `m${String(i).padStart(2, '0')}`);
  const assignments = [
    { principalId: 'u1', resourceId: 'f', assignmentType: 'Direct', governed: false, holderKind: 'principal' },
    { principalId: 'n', resourceId: 'f', assignmentType: 'Direct', governed: false, holderKind: 'resource' },
    { principalId: 'u2', resourceId: 'br', assignmentType: 'Direct', governed: true, holderKind: 'principal' },
    { principalId: 'u1', resourceId: 'n', assignmentType: 'Direct', governed: false, holderKind: 'principal' },
    ...many.map(m => ({ principalId: m, resourceId: 'n', assignmentType: 'Direct', governed: false, holderKind: 'principal' })),
    { principalId: 'f', resourceId: 'p', assignmentType: 'Direct', governed: false, holderKind: 'resource' },
    { principalId: 'f', resourceId: 'ar', assignmentType: 'Direct', governed: false, holderKind: 'resource' },
    ...(over.assignments || []),
  ];
  const owners = [{ ownerId: 'o1', ownerKind: 'principal', ownedId: 'f' }];
  const relationships = [
    { parentResourceId: 'br', childResourceId: 'f', relationshipType: 'Contains', parentType: 'BusinessRole', parentGovernance: true, childType: 'Group' },
    // The nesting is stored twice in Entra: as an assignment AND as Contains.
    { parentResourceId: 'f', childResourceId: 'n', relationshipType: 'Contains', parentType: 'Group', parentGovernance: false, childType: 'Group' },
    { parentResourceId: 'a', childResourceId: 'ar', relationshipType: 'HasAppRole', parentType: 'Application', parentGovernance: false, childType: 'AppRole' },
    ...(over.relationships || []),
  ];
  const accounts = [{ identityId: 'i1', principalId: 'u1' }, { identityId: 'i1', principalId: 'u9' }, ...(over.accounts || [])];
  // Synced pairs: copy (principalId) → its source in another directory.
  const synced = over.synced || [];
  // Context org: members u1, F and person i1 (and a system, which has no node),
  // child context team (holding u2), o1 Accountable, i1 Responsible. Context big
  // holds 12 accounts and 30 resources.
  const contextMembers = [
    { contextId: 'org', memberType: 'Principal', memberId: 'u1' },
    { contextId: 'org', memberType: 'Resource', memberId: 'f' },
    { contextId: 'org', memberType: 'Identity', memberId: 'i1' },
    { contextId: 'org', memberType: 'System', memberId: 's1' },
    { contextId: 'team', memberType: 'Principal', memberId: 'u2' },
    ...many.map(m => ({ contextId: 'big', memberType: 'Principal', memberId: m })),
    ...Array.from({ length: 30 }, (_, i) => ({ contextId: 'big', memberType: 'Resource', memberId: `r${String(i).padStart(2, '0')}` })),
    // orgres: the same unit as org, held as its resources.
    { contextId: 'orgres', memberType: 'Resource', memberId: 'p' },
  ];
  // org and orgres are one unit (SameUnitAs), stored from the resource side.
  const sameUnits = over.sameUnits ?? [{ contextId: 'orgres', relatedContextId: 'org', contextKind: 'Resource', relatedKind: 'Identity' }];
  const childContexts = [{ id: 'team', parentContextId: 'org' }];
  const contextRoles = [
    { contextId: 'org', principalId: 'o1', identityId: null, role: 'Accountable' },
    { contextId: 'org', principalId: null, identityId: 'i1', role: 'Responsible' },
  ];
  const labels = { f: 'Focus', n: 'Nested', br: 'Role', p: 'Parent', ar: 'Role.Read', a: 'App', i1: 'Ines' };
  // With over.systemRows every account and resource carries its system: Entra
  // ID (SYS-E, upper case as Postgres may hand a uuid back), owner o1 in AD.
  const systemOf = (id) => {
    if (!over.systemRows) return {};
    return id === 'o1'
      ? { system: 'Contoso AD', systemId: 'sys-ad', systemType: 'ActiveDirectory' }
      : { system: 'Entra ID', systemId: 'SYS-E', systemType: 'EntraID' };
  };
  const calls = [];
  const loaders = {
    loadAssignments: async (ids, side) => { calls.push(['assignments', side, ids]); return assignments.filter(r => ids.includes(side === 'up' ? r.resourceId : r.principalId)); },
    loadOwners: async (ids, side) => owners.filter(r => ids.includes(side === 'up' ? r.ownedId : r.ownerId)),
    // fo is F's ownership record (a GroupOwnership linked by HasOwnership).
    loadOwnedResource: async (id) => ({ fo: 'f' })[id] ?? null,
    loadRelationships: async (ids) => relationships.filter(r => ids.includes(r.parentResourceId) || ids.includes(r.childResourceId)),
    loadSynced: async (ids) => { calls.push(['synced', 'down', ids]); return synced.filter(r => ids.includes(r.principalId) || ids.includes(r.relatedPrincipalId)); },
    loadAccounts: async (ids, side) => accounts.filter(r => ids.includes(side === 'up' ? r.principalId : r.identityId)),
    // u1 sits in two contexts and reports to boss; F is in an application context.
    loadContextRing: async (ids) => ({
      members: contextMembers.filter(r => ids.includes(r.contextId)),
      children: childContexts.filter(r => ids.includes(r.parentContextId)),
      roles: contextRoles.filter(r => ids.includes(r.contextId)),
      same: sameUnits.filter(r => ids.includes(r.contextId) || ids.includes(r.relatedContextId)),
    }),
    loadBelongs: async (kind, id) => ({
      'principal:u1': { contexts: ['c1', 'c2'], manager: 'boss', reports: ['r2', 'r1'] },
      // boss manages twelve, itself included by a source that files it under itself.
      'principal:boss': { contexts: [], manager: null, reports: ['boss', ...Array.from({ length: 12 }, (_, i) => `d${String(i).padStart(2, '0')}`)] },
      'context:team': { contexts: ['org'], manager: null },
      'resource:f': { contexts: over.focusContexts ?? [], manager: null },
    })[`${kind}:${id}`] ?? { contexts: [], manager: null },
    loadNodes: async ({ resource, principal, identity, context = [] }) => ({
      resource: resource.filter(id => id !== (over.missing || '')).map(id => ({ id, label: labels[id] || id, type: 'Group', system: 'Entra ID', ...systemOf(id) })),
      principal: principal.map(id => ({ id, label: `User ${id}`, type: 'User', system: 'Entra ID', ...systemOf(id), ...(id === 'u1' ? { photo: 'data:image/jpeg;base64,AAA' } : {}) })),
      identity: identity.map(id => ({ id, label: labels[id] || id, ...(id === 'i1' ? { photo: 'data:image/jpeg;base64,III' } : {}) })),
      context: (over.noContextRows ? [] : context).map(id => ({ id, label: `Context ${id}`, type: 'Department', ...(id === 'c1' ? { category: 'OrganizationalUnit' } : {}), ...(id === 'orgres' ? { holds: 'Resource' } : {}) })),
    }),
  };
  return { loaders, calls };
}

const keys = (g) => g.nodes.map(n => n.key).sort();
const edge = (g, from, to) => g.edges.find(e => e.from === from && e.to === to);

describe('buildAccessGraph — direct reports', () => {
  it('draws each direct report with a Reports to line into the centre', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'principal:u1', depth: 1 }, loaders);
    expect(edge(g, 'principal:r1', 'principal:u1')?.rel).toBe('manager');
    expect(edge(g, 'principal:r2', 'principal:u1')?.rel).toBe('manager');
    // And the centre's own manager still: the other way round.
    expect(edge(g, 'principal:u1', 'principal:boss')?.rel).toBe('manager');
  });

  it('a crowd of reports folds into one stacked card, the centre itself left out', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'principal:boss', depth: 1 }, loaders);
    const card = g.nodes.find(n => n.kind === 'cluster');
    expect(card).toMatchObject({ side: 'up', anchor: 'principal:boss', rel: 'manager', memberKind: 'principal', count: 12 });
    expect(card.sample.map(s => s.key)).toEqual(['principal:d00', 'principal:d01', 'principal:d02', 'principal:d03', 'principal:d04']);
    expect(edge(g, card.key, 'principal:boss')?.rel).toBe('manager');
    expect(g.nodes.some(n => n.key === 'principal:d05')).toBe(false);
    expect(edge(g, 'principal:boss', 'principal:boss')).toBeUndefined();
  });

  it('the stacked card lists every report by name', async () => {
    const { loaders } = tenant();
    const list = await clusterMembers({ anchor: 'principal:boss', side: 'up', rel: 'manager' }, loaders);
    expect(list.members).toHaveLength(12);
    expect(list.members[0].label).toBe('User d00');
    expect(list.truncated).toBe(false);
    // Reports are accounts here: asking for persons lists none.
    expect((await clusterMembers({ anchor: 'principal:boss', side: 'up', rel: 'manager', kind: 'identity' }, loaders)).members).toEqual([]);
  });

  it('only "who has it" leaves them out, as it leaves out the manager', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'principal:u1', depth: 1, direction: 'up' }, loaders);
    expect(g.edges.some(e => e.rel === 'manager')).toBe(false);
  });

  it('a centre whose loader names no reports draws none', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1 }, loaders);
    expect(g.edges.some(e => e.rel === 'manager')).toBe(false);
  });
});

describe('buildAccessGraph — one ring', () => {
  it('draws who holds the focus and what it gives, with each relation typed', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1 }, loaders);
    expect(keys(g)).toEqual(['principal:o1', 'principal:u1', 'resource:ar', 'resource:br', 'resource:f', 'resource:n', 'resource:p']);
    expect(edge(g, 'principal:u1', 'resource:f').rel).toBe('direct');
    expect(edge(g, 'principal:o1', 'resource:f').rel).toBe('owner');
    expect(edge(g, 'resource:br', 'resource:f').rel).toBe('contains');
    expect(edge(g, 'resource:f', 'resource:p').rel).toBe('direct');
  });

  it('carries the profile photo of an account or person that has one, and none on the rest', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1 }, loaders);
    const node = (k) => g.nodes.find(n => n.key === k);
    expect(node('principal:u1').photo).toBe('data:image/jpeg;base64,AAA');
    expect(node('principal:o1')).not.toHaveProperty('photo');
    expect(node('resource:f')).not.toHaveProperty('photo');
    const persons = await buildAccessGraph({ focus: 'principal:u1', depth: 1, persons: true }, loaders);
    expect(persons.nodes.find(n => n.key === 'identity:i1').photo).toBe('data:image/jpeg;base64,III');
  });

  it('keeps one edge for a nesting stored both as an assignment and as Contains', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1 }, loaders);
    expect(g.edges.filter(e => e.from === 'resource:n' && e.to === 'resource:f')).toHaveLength(1);
  });

  it('direction=up reads only who has it; down only what it gives', async () => {
    const { loaders } = tenant();
    const up = await buildAccessGraph({ focus: 'resource:f', depth: 1, direction: 'up' }, loaders);
    expect(keys(up)).not.toContain('resource:p');
    expect(keys(up)).toContain('resource:n');
    const down = await buildAccessGraph({ focus: 'resource:f', depth: 1, direction: 'down' }, tenant().loaders);
    expect(keys(down)).toEqual(['resource:ar', 'resource:f', 'resource:p']);
  });
});

describe('buildAccessGraph — an ownership record', () => {
  it('is centred on the resource it is about: its owners, its members and what it gives', async () => {
    const g = await buildAccessGraph({ focus: 'resource:fo', depth: 1 }, tenant().loaders);
    expect(g.focus).toBe('resource:f');
    expect(g.ownershipRecord).toBe('resource:fo');
    expect(edge(g, 'principal:o1', 'resource:f').rel).toBe('owner');
    expect(edge(g, 'principal:u1', 'resource:f').rel).toBe('direct');
    expect(keys(g)).toContain('resource:p');
    expect(keys(g)).not.toContain('resource:fo');
  });

  it('any other resource, and an account sharing a record\'s id, stay where they are', async () => {
    const plain = await buildAccessGraph({ focus: 'resource:f', depth: 1 }, tenant().loaders);
    expect(plain.focus).toBe('resource:f');
    expect(plain).not.toHaveProperty('ownershipRecord');
    const account = await buildAccessGraph({ focus: 'principal:fo', depth: 1 }, tenant().loaders);
    expect(account.focus).toBe('principal:fo');
    expect(account).not.toHaveProperty('ownershipRecord');
  });
});

describe('buildAccessGraph — further rings and clusters', () => {
  it('ring 2 folds a crowd of accounts into one cluster with a named sample', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2 }, loaders);
    const c = g.nodes.find(n => n.kind === 'cluster');
    // u1 was already drawn in ring 1, so it is linked, not folded: 12 accounts.
    expect(c).toMatchObject({ side: 'up', anchor: 'resource:n', rel: 'direct', memberKind: 'principal', count: 12 });
    expect(c.sample.map(s => s.id)).toEqual(['m00', 'm01', 'm02', 'm03', 'm04']);
    expect(c.sample[0].label).toBe('User m00');
    expect(c.sample.every(s => s.kind === 'principal')).toBe(true); // a context owner's marks need the kind
    expect(edge(g, c.key, 'resource:n')).toBeTruthy();
    expect(keys(g)).not.toContain('principal:m00');
    expect(edge(g, 'principal:u1', 'resource:n').rel).toBe('direct');
  });

  it('draws accounts one by one up to the cluster limit, and folds them past it', async () => {
    expect(LIMITS.clusterAccountsAt).toBe(10);
    const at = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up' }, tenant({ many: 10 }).loaders);
    expect(at.nodes.filter(n => n.kind === 'cluster')).toHaveLength(0);
    expect(keys(at)).toContain('principal:m09');
    const past = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up' }, tenant({ many: 11 }).loaders);
    expect(past.nodes.filter(n => n.kind === 'cluster').map(n => n.count)).toEqual([11]);
  });

  it('ring 2 downstream finds the app the app role is part of', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'down' }, tenant().loaders);
    expect(edge(g, 'resource:ar', 'resource:a').rel).toBe('partOf');
  });

  it('the business role\'s governed holder is reached in ring 2', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up' }, tenant().loaders);
    expect(edge(g, 'principal:u2', 'resource:br').rel).toBe('governed');
  });

  it('clamps depth to 1..4', async () => {
    const { loaders, calls } = tenant();
    await buildAccessGraph({ focus: 'resource:f', depth: 99, direction: 'down' }, loaders);
    expect(calls.filter(c => c[0] === 'assignments').length).toBeLessThanOrEqual(LIMITS.maxDepth);
    const { loaders: l2, calls: c2 } = tenant();
    await buildAccessGraph({ focus: 'resource:f', depth: 0, direction: 'down' }, l2);
    expect(c2.filter(c => c[0] === 'assignments')).toHaveLength(1);
  });
});

describe('buildAccessGraph — persons', () => {
  it('leaves persons out unless asked', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up' }, tenant().loaders);
    expect(keys(g)).not.toContain('identity:i1');
  });

  it('with persons, an account leads to its person', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up', persons: true }, tenant().loaders);
    expect(edge(g, 'identity:i1', 'principal:u1').rel).toBe('account');
  });

  it('a person always opens to their accounts, then to what those hold', async () => {
    const g = await buildAccessGraph({ focus: 'identity:i1', depth: 2, direction: 'down' }, tenant().loaders);
    expect(keys(g)).toEqual(['identity:i1', 'principal:u1', 'principal:u9', 'resource:f', 'resource:n']);
  });
});

describe('buildAccessGraph — what is missing', () => {
  it('returns null when the focus itself does not exist', async () => {
    expect(await buildAccessGraph({ focus: 'resource:f' }, tenant({ missing: 'f' }).loaders)).toBeNull();
  });

  it('drops a node that did not load, and every edge to it', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1 }, tenant({ missing: 'p' }).loaders);
    expect(keys(g)).not.toContain('resource:p');
    expect(g.edges.some(e => e.to === 'resource:p')).toBe(false);
  });

  it('stops at the node cap and says so', async () => {
    // 24 nested groups (with N, just under a fold), each held by 10 accounts
    // directly and 10 more as eligible (just under a fold each): 500+ nodes, none folded.
    const groups = Array.from({ length: LIMITS.clusterResourcesAt - 1 }, (_, i) => `g${i}`);
    const lots = groups.flatMap(g => [
      { principalId: g, resourceId: 'f', assignmentType: 'Direct', governed: false, holderKind: 'resource' },
      ...Array.from({ length: 2 * LIMITS.clusterAccountsAt }, (_, j) => ({
        principalId: `${g}u${j}`, resourceId: g, assignmentType: j % 2 ? 'Eligible' : 'Direct', governed: false, holderKind: 'principal' })),
    ]);
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up' }, tenant({ assignments: lots }).loaders);
    expect(g.truncated).toBe(true);
    // The cap counts real nodes; stacked cards come on top of it.
    expect(g.nodes.filter(n => n.kind !== 'cluster').length).toBe(LIMITS.maxNodes);
  });

  it('is not truncated when everything fits', async () => {
    expect((await buildAccessGraph({ focus: 'resource:f', depth: 1 }, tenant().loaders)).truncated).toBe(false);
  });
});

describe('clusterMembers — the list behind a stacked card', () => {
  it('every account holding the anchor by that relation, by name', async () => {
    const { members, truncated } = await clusterMembers({ anchor: 'resource:n', side: 'up', rel: 'direct' }, tenant().loaders);
    expect(members).toHaveLength(13);
    expect(members[0]).toMatchObject({ key: 'principal:m00', kind: 'principal', id: 'm00', label: 'User m00', type: 'User' });
    expect(members.at(-1).key).toBe('principal:u1');
    expect(truncated).toBe(false);
  });

  it('another relation on the same anchor is another list; a nested group is not an account', async () => {
    const owners = await clusterMembers({ anchor: 'resource:f', side: 'up', rel: 'owner' }, tenant().loaders);
    expect(owners.members.map(m => m.key)).toEqual(['principal:o1']);
    const direct = await clusterMembers({ anchor: 'resource:f', side: 'up', rel: 'direct' }, tenant().loaders);
    expect(direct.members.map(m => m.key)).toEqual(['principal:u1']);
  });

  it('down: the resources the anchor holds by that relation', async () => {
    const { members } = await clusterMembers({ anchor: 'principal:u1', side: 'down', rel: 'direct' }, tenant().loaders);
    expect(members.map(m => m.key)).toEqual(['resource:f', 'resource:n']);
  });

  it('stops at listMax and says so', async () => {
    const was = LIMITS.listMax;
    LIMITS.listMax = 3;
    try {
      const { members, truncated } = await clusterMembers({ anchor: 'resource:n', side: 'up', rel: 'direct' }, tenant().loaders);
      expect(members).toHaveLength(3);
      expect(truncated).toBe(true);
    } finally {
      LIMITS.listMax = was;
    }
  });
});

describe('a grant a business role delivers', () => {
  // u2 holds Role (governed), Role Contains F, and Entra stored the membership
  // Role hands out as a plain Direct row on F: the same grant, twice.
  const delivered = { principalId: 'u2', resourceId: 'f', assignmentType: 'Direct', governed: false, holderKind: 'principal', viaRole: true };

  it('is drawn once, on the role\'s path, when the role\'s holders are drawn', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up' }, tenant({ assignments: [delivered] }).loaders);
    expect(edge(g, 'principal:u2', 'resource:f')).toBeUndefined();
    expect(edge(g, 'principal:u2', 'resource:br').rel).toBe('governed');
    expect(edge(g, 'resource:br', 'resource:f').rel).toBe('contains');
  });

  it('on the last ring, where the role\'s holders are not read, it stays, as Governed', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1, direction: 'up' }, tenant({ assignments: [delivered] }).loaders);
    expect(edge(g, 'principal:u2', 'resource:f').rel).toBe('governed');
  });

  it('seen from the account: the role, then what it contains — not the resource twice', async () => {
    const g = await buildAccessGraph({ focus: 'principal:u2', depth: 2, direction: 'down' }, tenant({ assignments: [delivered] }).loaders);
    expect(edge(g, 'principal:u2', 'resource:f')).toBeUndefined();
    expect(edge(g, 'resource:br', 'resource:f').rel).toBe('contains');
  });

  it('an Eligible row is never folded into the role', async () => {
    const eligible = { ...delivered, assignmentType: 'Eligible' };
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up' }, tenant({ assignments: [eligible] }).loaders);
    expect(edge(g, 'principal:u2', 'resource:f').rel).toBe('eligible');
  });

  it('the Direct list leaves it out; the Governed list has it', async () => {
    const { loaders } = tenant({ assignments: [delivered] });
    expect((await clusterMembers({ anchor: 'resource:f', side: 'up', rel: 'direct' }, loaders)).members.map(m => m.key)).toEqual(['principal:u1']);
    expect((await clusterMembers({ anchor: 'resource:f', side: 'up', rel: 'governed' }, loaders)).members.map(m => m.key)).toEqual(['principal:u2']);
  });
});

describe('where the centre belongs: contexts and manager', () => {
  it('an account: its contexts and its manager, as end points on the right', async () => {
    const g = await buildAccessGraph({ focus: 'principal:u1', depth: 2, direction: 'down' }, tenant().loaders);
    expect(edge(g, 'principal:u1', 'context:c1').rel).toBe('inContext');
    expect(edge(g, 'principal:u1', 'context:c2').rel).toBe('inContext');
    expect(edge(g, 'principal:u1', 'principal:boss').rel).toBe('manager');
    expect(g.nodes.find(n => n.key === 'context:c1')).toMatchObject({ kind: 'context', label: 'Context c1', type: 'Department' });
  });

  it('is never walked on: nothing the manager holds is drawn', async () => {
    const { loaders, calls } = tenant();
    await buildAccessGraph({ focus: 'principal:u1', depth: 4, direction: 'down' }, loaders);
    expect(calls.some(([, , ids]) => ids.includes('boss'))).toBe(false);
  });

  it('is read for the centre only, not for every node the walk reaches', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2 }, tenant({ focusContexts: ['app'] }).loaders);
    expect(edge(g, 'resource:f', 'context:app').rel).toBe('inContext');
    expect(keys(g).filter(k => k.startsWith('context:'))).toEqual(['context:app']);
  });

  it('only on the right: not when asked who has it', async () => {
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1, direction: 'up' }, tenant({ focusContexts: ['app'] }).loaders);
    expect(keys(g).some(k => k.startsWith('context:'))).toBe(false);
  });

  it('a context carries its template when it has one', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'principal:u1', depth: 1, direction: 'down' }, loaders);
    expect(g.nodes.find(n => n.key === 'context:c1').category).toBe('OrganizationalUnit');
    expect(g.nodes.find(n => n.key === 'context:c2')).not.toHaveProperty('category');
  });

  it('a node in very many contexts shows the first ones and says it was cut', async () => {
    const many = Array.from({ length: LIMITS.clusterResourcesAt + 1 }, (_, i) => `c${String(i).padStart(2, '0')}`);
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1, direction: 'down' }, tenant({ focusContexts: many }).loaders);
    expect(keys(g).filter(k => k.startsWith('context:'))).toHaveLength(LIMITS.clusterResourcesAt);
    expect(g.truncated).toBe(true);
  });
});

describe('a context at the centre', () => {
  it('draws its members, its child contexts and who answers for it on the left', async () => {
    const g = await buildAccessGraph({ focus: 'context:org', depth: 1 }, tenant().loaders);
    expect(edge(g, 'principal:u1', 'context:org').rel).toBe('inContext');
    expect(edge(g, 'resource:f', 'context:org').rel).toBe('inContext');
    expect(g.edges.some(e => e.from === 'identity:i1' && e.to === 'context:org' && e.rel === 'responsible')).toBe(true);
    expect(edge(g, 'context:team', 'context:org').rel).toBe('inContext');
    expect(edge(g, 'principal:o1', 'context:org').rel).toBe('accountable');
    expect(keys(g).some(k => k.includes('s1'))).toBe(false);
  });

  it('a person who is both member and Responsible keeps both lines', async () => {
    const g = await buildAccessGraph({ focus: 'context:org', depth: 1 }, tenant().loaders);
    const rels = g.edges.filter(e => e.from === 'identity:i1' && e.to === 'context:org').map(e => e.rel).sort();
    expect(rels).toEqual(['inContext', 'responsible']);
  });

  it('ring 2 opens the child context to its own members', async () => {
    const g = await buildAccessGraph({ focus: 'context:org', depth: 2, direction: 'up' }, tenant().loaders);
    expect(edge(g, 'principal:u2', 'context:team').rel).toBe('inContext');
  });

  it('its parent context is on the right; a top context has none', async () => {
    const team = await buildAccessGraph({ focus: 'context:team', depth: 1 }, tenant().loaders);
    expect(edge(team, 'context:team', 'context:org').rel).toBe('inContext');
    const org = await buildAccessGraph({ focus: 'context:org', depth: 1, direction: 'down' }, tenant().loaders);
    expect(org.edges).toEqual([]);
  });

  it('folds its accounts past 10 and its resources past 25, each in a card of its own kind', async () => {
    const g = await buildAccessGraph({ focus: 'context:big', depth: 1 }, tenant().loaders);
    const cards = g.nodes.filter(n => n.kind === 'cluster').map(n => [n.memberKind, n.count, n.key]).sort();
    expect(cards).toEqual([
      ['principal', 12, 'cluster:up:context:big:inContext:principal'],
      ['resource', 30, 'cluster:up:context:big:inContext:resource'],
    ]);
  });

  it('25 resources are still drawn one by one', async () => {
    const { loaders } = tenant();
    const ring = await loaders.loadContextRing(['big']);
    loaders.loadContextRing = async () => ({ ...ring, members: ring.members.filter(m => m.memberType === 'Resource').slice(0, LIMITS.clusterResourcesAt) });
    const g = await buildAccessGraph({ focus: 'context:big', depth: 1 }, loaders);
    expect(g.nodes.filter(n => n.kind === 'cluster')).toEqual([]);
    expect(g.edges).toHaveLength(LIMITS.clusterResourcesAt);
  });

  it('lists one crowd by kind: its accounts, or its resources', async () => {
    const { loaders } = tenant();
    const people = await clusterMembers({ anchor: 'context:big', side: 'up', rel: 'inContext', kind: 'principal' }, loaders);
    const things = await clusterMembers({ anchor: 'context:big', side: 'up', rel: 'inContext', kind: 'resource' }, loaders);
    expect(people.members).toHaveLength(12);
    expect(people.members[0]).toMatchObject({ kind: 'principal', id: 'm00' });
    expect(things.members).toHaveLength(30);
    expect(things.members.every(m => m.kind === 'resource')).toBe(true);
  });

  it('is not read on the right', async () => {
    const { loaders } = tenant();
    const asked = [];
    const inner = loaders.loadContextRing;
    loaders.loadContextRing = async (ids) => { asked.push(...ids); return inner(ids); };
    await buildAccessGraph({ focus: 'context:org', depth: 1, direction: 'down' }, loaders);
    expect(asked).toEqual([]);
  });
});

describe('one unit held as two kinds of member', () => {
  it('a context at the centre draws its twin, people first, and ring 2 opens the twin', async () => {
    const g = await buildAccessGraph({ focus: 'context:org', depth: 2 }, tenant().loaders);
    const line = edge(g, 'context:orgres', 'context:org');
    expect(line).toMatchObject({ rel: 'same', source: 'context:org' });
    expect(edge(g, 'resource:p', 'context:orgres').rel).toBe('inContext');
  });
  it('is one line, and depth 1 stops at the twin', async () => {
    const g = await buildAccessGraph({ focus: 'context:org', depth: 1 }, tenant().loaders);
    expect(g.edges.filter(e => e.rel === 'same')).toHaveLength(1);
    expect(keys(g)).not.toContain('resource:p');
  });
  it('says what each context holds, where the row names it', async () => {
    const g = await buildAccessGraph({ focus: 'context:org', depth: 1 }, tenant().loaders);
    expect(g.nodes.find(n => n.key === 'context:orgres').holds).toBe('Resource');
    expect(g.nodes.find(n => n.key === 'context:org')).not.toHaveProperty('holds');
  });
  it('a context with no twin draws no same-unit line', async () => {
    const g = await buildAccessGraph({ focus: 'context:org', depth: 2 }, tenant({ sameUnits: [] }).loaders);
    expect(g.edges.filter(e => e.rel === 'same')).toEqual([]);
  });
});

describe('who holds a resource, on the left', () => {
  it('folds more than 25 groups holding it into one card of groups', async () => {
    const lots = Array.from({ length: LIMITS.clusterResourcesAt + 1 }, (_, i) => ({ principalId: `g${i}`, resourceId: 'f', assignmentType: 'Direct', governed: false, holderKind: 'resource' }));
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1, direction: 'up' }, tenant({ assignments: lots }).loaders);
    expect(g.nodes.find(n => n.key === 'cluster:up:resource:f:direct:resource')).toMatchObject({ memberKind: 'resource', count: LIMITS.clusterResourcesAt + 2 });
  });
});

describe('an account kept in two directories', () => {
  // u1 is the Entra copy of AD account ad1; ad1 is in AD group adg.
  const pair = {
    synced: [{ principalId: 'u1', relatedPrincipalId: 'ad1' }],
    assignments: [{ principalId: 'ad1', resourceId: 'adg', assignmentType: 'Direct', governed: false, holderKind: 'principal' }],
  };

  it('from the copy, the walk crosses to the source and on to what the source holds', async () => {
    const { loaders } = tenant(pair);
    const g = await buildAccessGraph({ focus: 'principal:u1', depth: 2, direction: 'down' }, loaders);
    expect(edge(g, 'principal:u1', 'principal:ad1')).toEqual({ from: 'principal:u1', to: 'principal:ad1', rel: 'synced', source: 'principal:ad1' });
    expect(edge(g, 'principal:ad1', 'resource:adg')?.rel).toBe('direct');
    expect(edge(g, 'principal:u1', 'resource:f')?.rel).toBe('direct');
  });

  it('from the source, the line runs to the copy and on to what the copy holds', async () => {
    const { loaders } = tenant(pair);
    const g = await buildAccessGraph({ focus: 'principal:ad1', depth: 2, direction: 'down' }, loaders);
    expect(edge(g, 'principal:ad1', 'principal:u1')).toMatchObject({ rel: 'synced', source: 'principal:ad1' });
    expect(edge(g, 'principal:u1', 'resource:f')?.rel).toBe('direct');
    expect(edge(g, 'principal:u1', 'principal:ad1')).toBeUndefined();
  });

  it('when a person opens to both halves, the pair is one line', async () => {
    const { loaders } = tenant({ ...pair, accounts: [{ identityId: 'i1', principalId: 'ad1' }] });
    const g = await buildAccessGraph({ focus: 'identity:i1', depth: 2, direction: 'down' }, loaders);
    expect(g.edges.filter(e => e.rel === 'synced')).toHaveLength(1);
  });

  it('is not read on the left: a pair is not a way of getting the centre', async () => {
    const { loaders, calls } = tenant(pair);
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 2, direction: 'up' }, loaders);
    expect(g.edges.some(e => e.rel === 'synced')).toBe(false);
    expect(calls.filter(c => c[0] === 'synced')).toEqual([]);
  });
});

describe('a group provisioned into another system', () => {
  // ServiceNow group sng is a copy of Entra group eg; u1 is in sng; eg gives app role ar2.
  const pair = {
    relationships: [{ parentResourceId: 'eg', childResourceId: 'sng', relationshipType: 'SyncedFrom', parentType: 'Group', parentGovernance: false, childType: 'Group' }],
    assignments: [
      { principalId: 'u1', resourceId: 'sng', assignmentType: 'Direct', governed: false, holderKind: 'principal' },
      { principalId: 'eg', resourceId: 'ar2', assignmentType: 'Direct', governed: false, holderKind: 'resource' },
    ],
  };

  it('from the account, the copy pairs with its source group, and the source shows what it gives', async () => {
    const { loaders } = tenant(pair);
    const g = await buildAccessGraph({ focus: 'principal:u1', depth: 3, direction: 'down' }, loaders);
    expect(edge(g, 'principal:u1', 'resource:sng')?.rel).toBe('direct');
    expect(edge(g, 'resource:sng', 'resource:eg')).toEqual({ from: 'resource:sng', to: 'resource:eg', rel: 'synced', source: 'resource:eg' });
    expect(edge(g, 'resource:eg', 'resource:ar2')?.rel).toBe('direct');
  });

  it('from the source group, the line runs to the copy', async () => {
    const { loaders } = tenant(pair);
    const g = await buildAccessGraph({ focus: 'resource:eg', depth: 1, direction: 'down' }, loaders);
    expect(edge(g, 'resource:eg', 'resource:sng')).toMatchObject({ rel: 'synced', source: 'resource:eg' });
  });

  it('is not drawn on the left: the copy is not a way of getting the source', async () => {
    const { loaders } = tenant(pair);
    const g = await buildAccessGraph({ focus: 'resource:eg', depth: 2, direction: 'up' }, loaders);
    expect(g.edges.some(e => e.rel === 'synced')).toBe(false);
  });
});

describe('buildAccessGraph — systems', () => {
  const sys = (g) => g.nodes.filter(n => n.kind === 'system');

  it('draws no system unless asked, though every node knows its system', async () => {
    const { loaders } = tenant({ systemRows: true });
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1 }, loaders);
    expect(sys(g)).toEqual([]);
    expect(g.edges.some(e => e.rel === 'inSystem')).toBe(false);
    expect(g.nodes.find(n => n.key === 'principal:u1').systemId).toBe('sys-e');
  });

  it('puts one card per system on each side: system → node on the left, node → system on the right', async () => {
    const { loaders } = tenant({ systemRows: true });
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1, systems: true }, loaders);
    expect(sys(g).map(n => n.key).sort()).toEqual(['system:down:sys-e', 'system:up:sys-ad', 'system:up:sys-e']);
    expect(sys(g).find(n => n.key === 'system:up:sys-e')).toEqual({ key: 'system:up:sys-e', kind: 'system', id: 'sys-e', label: 'Entra ID', type: 'EntraID', system: null });
    expect(sys(g).find(n => n.key === 'system:up:sys-ad')).toMatchObject({ label: 'Contoso AD', type: 'ActiveDirectory' });
    // Left: who ends up with F (u1, nested group N, the business role) — and owner o1, in AD.
    expect(edge(g, 'system:up:sys-e', 'principal:u1')?.rel).toBe('inSystem');
    expect(edge(g, 'system:up:sys-e', 'resource:n')?.rel).toBe('inSystem');
    expect(edge(g, 'system:up:sys-ad', 'principal:o1')?.rel).toBe('inSystem');
    expect(edge(g, 'system:up:sys-e', 'principal:o1')).toBeUndefined();
    // Right: the centre itself and what it gives (P, the app role).
    expect(edge(g, 'resource:f', 'system:down:sys-e')?.rel).toBe('inSystem');
    expect(edge(g, 'resource:p', 'system:down:sys-e')?.rel).toBe('inSystem');
    expect(edge(g, 'resource:ar', 'system:down:sys-e')?.rel).toBe('inSystem');
    expect(edge(g, 'system:down:sys-e', 'resource:f')).toBeUndefined();
    // One line per node.
    expect(g.edges.filter(e => e.rel === 'inSystem' && (e.from === 'principal:u1' || e.to === 'principal:u1'))).toHaveLength(1);
  });

  it('a person, a context and a stacked card get no system line', async () => {
    const { loaders } = tenant({ systemRows: true });
    const g = await buildAccessGraph({ focus: 'principal:u1', depth: 1, persons: true, systems: true }, loaders);
    const ends = g.edges.filter(e => e.rel === 'inSystem').flatMap(e => [e.from, e.to]);
    expect(ends.some(k => k.startsWith('identity:') || k.startsWith('context:') || k.startsWith('cluster:'))).toBe(false);
    // The centre and the reports beside it: the reports were reached on the left.
    expect(edge(g, 'principal:u1', 'system:down:sys-e')?.rel).toBe('inSystem');
    expect(edge(g, 'system:up:sys-e', 'principal:r1')?.rel).toBe('inSystem');
  });

  it('a context\'s members are on its left, so their system is too', async () => {
    const { loaders } = tenant({ systemRows: true });
    const g = await buildAccessGraph({ focus: 'context:org', depth: 1, systems: true }, loaders);
    expect(edge(g, 'system:up:sys-e', 'principal:u1')?.rel).toBe('inSystem');
    expect(edge(g, 'system:up:sys-e', 'resource:f')?.rel).toBe('inSystem');
    // o1 is Accountable for org, and lives in AD.
    expect(sys(g).map(n => n.key).sort()).toEqual(['system:up:sys-ad', 'system:up:sys-e']);
  });

  it('a node whose system is not known gets no card', async () => {
    const { loaders } = tenant();
    const g = await buildAccessGraph({ focus: 'resource:f', depth: 1, systems: true }, loaders);
    expect(sys(g)).toEqual([]);
  });
});
