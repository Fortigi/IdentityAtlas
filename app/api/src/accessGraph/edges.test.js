import { describe, it, expect } from 'vitest';
import {
  syncedEdges, syncedResourceEdges, sameUnitEdges,
  REL, REL_TYPES, nodeKey, assignmentEdge, ownerEdge, accountEdge,
  relationshipEdge, dedupeEdges, isOwnershipResourceType, contextEdge, managerEdge,
  contextMemberEdge, childContextEdge, contextRoleEdge, systemKey, systemEdge,
} from './edges.js';

const G1 = 'AAAAAAAA-0000-0000-0000-000000000001';
const G2 = 'aaaaaaaa-0000-0000-0000-000000000002';

describe('nodeKey', () => {
  it('prefixes the kind and lower-cases the id, so one id can be two nodes', () => {
    expect(nodeKey('resource', G1)).toBe('resource:aaaaaaaa-0000-0000-0000-000000000001');
    expect(nodeKey('principal', G1)).not.toBe(nodeKey('resource', G1));
  });
});

describe('assignmentEdge — holder → resource', () => {
  const row = (over) => ({ principalId: 'p1', resourceId: 'r1', assignmentType: 'Direct', governed: false, holderKind: 'principal', ...over });

  it('a plain Direct assignment is direct', () => {
    expect(assignmentEdge(row())).toEqual({ from: 'principal:p1', to: 'resource:r1', rel: 'direct' });
  });
  it('a governed Direct assignment is governed', () => {
    expect(assignmentEdge(row({ governed: true })).rel).toBe(REL.governed);
  });
  it('a Direct row a business role delivers is governed', () => {
    expect(assignmentEdge(row({ viaRole: true })).rel).toBe(REL.governed);
    expect(assignmentEdge(row({ viaRole: true, assignmentType: 'Eligible' })).rel).toBe(REL.eligible);
  });
  it('Eligible wins over governed', () => {
    expect(assignmentEdge(row({ assignmentType: 'Eligible', governed: true })).rel).toBe(REL.eligible);
  });
  it('a nested group holder starts at the resource node', () => {
    expect(assignmentEdge(row({ holderKind: 'resource' })).from).toBe('resource:p1');
  });
});

describe('ownerEdge / accountEdge', () => {
  it('an owner points at what they own', () => {
    expect(ownerEdge({ ownerId: 'u1', ownerKind: 'principal', ownedId: 'g1' }))
      .toEqual({ from: 'principal:u1', to: 'resource:g1', rel: 'owner' });
  });
  it('a person points at their account', () => {
    expect(accountEdge({ identityId: 'i1', principalId: 'u1' }))
      .toEqual({ from: 'identity:i1', to: 'principal:u1', rel: 'account' });
  });
});

describe('relationshipEdge — which way a stored relationship points', () => {
  const rr = (over) => ({ parentResourceId: 'par', childResourceId: 'chi', relationshipType: 'Contains', parentType: 'BusinessRole', parentGovernance: false, childType: 'Group', ...over });

  it('a business role (governance resource) hands out what it contains', () => {
    expect(relationshipEdge(rr({ parentGovernance: true })))
      .toEqual({ from: 'resource:par', to: 'resource:chi', rel: 'contains' });
  });
  it('a group containing a group is nesting: the nested group gets the parent', () => {
    expect(relationshipEdge(rr({ parentType: 'Group' })))
      .toEqual({ from: 'resource:chi', to: 'resource:par', rel: 'direct' });
  });
  it('any other Contains (a scope tree) hands access down', () => {
    expect(relationshipEdge(rr({ parentType: 'AzureSubscription', childType: 'AzureResourceGroup' })))
      .toEqual({ from: 'resource:par', to: 'resource:chi', rel: 'contains' });
  });
  it.each(['HasAppRole', 'DelegatesScope', 'HasApplicationPermission'])('%s: the child is part of its parent', (t) => {
    expect(relationshipEdge(rr({ relationshipType: t })))
      .toEqual({ from: 'resource:chi', to: 'resource:par', rel: 'partOf' });
  });
  it('GrantsAccessTo runs parent → child', () => {
    expect(relationshipEdge(rr({ relationshipType: 'GrantsAccessTo' })))
      .toEqual({ from: 'resource:par', to: 'resource:chi', rel: 'grants' });
  });
  it.each(['HasOwnership', 'HasAppOwnership', 'SomethingNew'])('%s is not drawn as a relationship', (t) => {
    expect(relationshipEdge(rr({ relationshipType: t }))).toBeNull();
  });
});

describe('dedupeEdges', () => {
  it('keeps the first edge per (from, to) and drops self-loops and nulls', () => {
    const a = { from: 'resource:x', to: 'resource:y', rel: 'governed' };
    const b = { from: 'resource:x', to: 'resource:y', rel: 'direct' };
    const back = { from: 'resource:y', to: 'resource:x', rel: 'direct' };
    const loop = { from: 'resource:x', to: 'resource:x', rel: 'direct' };
    expect(dedupeEdges([a, null, b, loop, back])).toEqual([a, back]);
  });
  it('an owner who is also a member keeps both lines; a second owner line still goes', () => {
    const member = { from: 'principal:o', to: 'resource:g', rel: 'direct' };
    const owner = { from: 'principal:o', to: 'resource:g', rel: 'owner' };
    expect(dedupeEdges([member, owner, { ...owner }])).toEqual([member, owner]);
  });
});

describe('vocabulary', () => {
  it('lists every relation once', () => {
    expect(new Set(REL_TYPES).size).toBe(REL_TYPES.length);
    expect(REL_TYPES).toEqual(['direct', 'governed', 'eligible', 'contains', 'partOf', 'grants', 'owner', 'account', 'inContext', 'manager', 'accountable', 'responsible', 'synced', 'same', 'inSystem']);
  });
  it('recognises ownership records by type', () => {
    expect(isOwnershipResourceType('GroupOwnership')).toBe(true);
    expect(isOwnershipResourceType('Group')).toBe(false);
    expect(isOwnershipResourceType(null)).toBe(false);
  });
  it('keys ids case-insensitively', () => {
    expect(nodeKey('resource', G2)).toBe(nodeKey('resource', G2.toUpperCase()));
  });
});

describe('where the centre belongs', () => {
  it('a context membership runs from the centre to the context', () => {
    expect(contextEdge('principal:p1', 'C1')).toEqual({ from: 'principal:p1', to: 'context:c1', rel: 'inContext' });
  });
  it('a manager is of the same kind as the centre: an account for an account, a person for a person', () => {
    expect(managerEdge('principal:p1', 'M1')).toEqual({ from: 'principal:p1', to: 'principal:m1', rel: 'manager' });
    expect(managerEdge('identity:i1', 'M2').to).toBe('identity:m2');
  });
});

describe('the ring of a context', () => {
  it('a member points at its context, by its kind', () => {
    expect(contextMemberEdge({ contextId: 'C', memberType: 'Principal', memberId: 'U' })).toEqual({ from: 'principal:u', to: 'context:c', rel: 'inContext' });
    expect(contextMemberEdge({ contextId: 'C', memberType: 'Resource', memberId: 'R' }).from).toBe('resource:r');
    expect(contextMemberEdge({ contextId: 'C', memberType: 'Identity', memberId: 'I' }).from).toBe('identity:i');
  });
  it('a system member has no node and no edge', () => {
    expect(contextMemberEdge({ contextId: 'C', memberType: 'System', memberId: '1' })).toBeNull();
  });
  it('a child context points at its parent', () => {
    expect(childContextEdge({ id: 'K', parentContextId: 'P' })).toEqual({ from: 'context:k', to: 'context:p', rel: 'inContext' });
  });
  it('an account or a person answers for a context, as Accountable or Responsible', () => {
    expect(contextRoleEdge({ contextId: 'C', principalId: 'U', identityId: null, role: 'Accountable' })).toEqual({ from: 'principal:u', to: 'context:c', rel: 'accountable' });
    expect(contextRoleEdge({ contextId: 'C', principalId: null, identityId: 'I', role: 'Responsible' })).toEqual({ from: 'identity:i', to: 'context:c', rel: 'responsible' });
  });
  it('a member who also answers for it keeps both lines; the same role twice is one', () => {
    const member = { from: 'identity:i', to: 'context:c', rel: 'inContext' };
    const acc = { from: 'identity:i', to: 'context:c', rel: 'accountable' };
    const resp = { from: 'identity:i', to: 'context:c', rel: 'responsible' };
    expect(dedupeEdges([member, acc, resp, { ...resp }, { ...member }])).toEqual([member, acc, resp]);
  });
});

describe('sameUnitEdges — one unit held as two kinds of member', () => {
  const row = { contextId: 'res', relatedContextId: 'ppl', contextKind: 'Resource', relatedKind: 'Identity' };
  it('ends at the half on the frontier, with the people half on top', () => {
    expect(sameUnitEdges(row, new Set(['context:res']))).toEqual([{ from: 'context:ppl', to: 'context:res', rel: 'same', source: 'context:ppl' }]);
    expect(sameUnitEdges(row, new Set(['context:ppl']))).toEqual([{ from: 'context:res', to: 'context:ppl', rel: 'same', source: 'context:ppl' }]);
  });
  it('puts the side of the link on top when it ranks first', () => {
    const flipped = { ...row, contextKind: 'Principal', relatedKind: 'Resource' };
    expect(sameUnitEdges(flipped, new Set(['context:res']))[0].source).toBe('context:res');
  });
  it('ranks a kind it does not know last', () => {
    const odd = { ...row, contextKind: 'System', relatedKind: 'Resource' };
    expect(sameUnitEdges(odd, new Set(['context:res']))[0].source).toBe('context:ppl');
  });
  it('draws both lines when both halves are on the frontier, and none when neither is', () => {
    expect(sameUnitEdges(row, new Set(['context:res', 'context:ppl']))).toHaveLength(2);
    expect(sameUnitEdges(row, new Set(['context:x']))).toEqual([]);
  });
  it('dedupes to one line either way, apart from a synced line between the same two', () => {
    const a = 'context:a'; const b = 'context:b';
    const out = dedupeEdges([
      { from: a, to: b, rel: 'same' }, { from: b, to: a, rel: 'same' }, { from: a, to: b, rel: 'synced' },
    ]);
    expect(out).toEqual([{ from: a, to: b, rel: 'same' }, { from: a, to: b, rel: 'synced' }]);
  });
});

describe('syncedResourceEdges — one group in two systems', () => {
  const row = { parentResourceId: 'SRC', childResourceId: 'copy', relationshipType: 'SyncedFrom' };
  it('starts at whichever half is on the frontier, naming the parent as the source', () => {
    expect(syncedResourceEdges(row, new Set(['resource:copy']))).toEqual([{ from: 'resource:copy', to: 'resource:src', rel: 'synced', source: 'resource:src' }]);
    expect(syncedResourceEdges(row, new Set(['resource:src']))).toEqual([{ from: 'resource:src', to: 'resource:copy', rel: 'synced', source: 'resource:src' }]);
  });
  it('gives nothing for another relationship type', () => {
    expect(syncedResourceEdges({ ...row, relationshipType: 'GrantsAccessTo' }, new Set(['resource:copy']))).toEqual([]);
  });
  it('is no edge of its own in relationshipEdge', () => {
    expect(relationshipEdge(row)).toBeNull();
  });
});

describe('syncedEdges — one account in two directories', () => {
  const row = { principalId: 'COPY', relatedPrincipalId: 'src' };
  it('starts at whichever half is on the frontier', () => {
    expect(syncedEdges(row, new Set(['principal:copy']))).toEqual([{ from: 'principal:copy', to: 'principal:src', rel: 'synced', source: 'principal:src' }]);
    expect(syncedEdges(row, new Set(['principal:src']))).toEqual([{ from: 'principal:src', to: 'principal:copy', rel: 'synced', source: 'principal:src' }]);
  });
  it('gives nothing when neither half is on the frontier', () => {
    expect(syncedEdges(row, new Set(['principal:other']))).toEqual([]);
  });
  it('is one line whichever way it was reached, and does not hide another relation', () => {
    const a = 'principal:a', b = 'principal:b';
    const out = dedupeEdges([
      { from: a, to: b, rel: 'synced' }, { from: b, to: a, rel: 'synced' }, { from: a, to: b, rel: 'manager' },
    ]);
    expect(out).toEqual([{ from: a, to: b, rel: 'synced' }, { from: a, to: b, rel: 'manager' }]);
  });
});

describe('systemKey / systemEdge', () => {
  it('keys a system card by side, so one system can sit on both sides', () => {
    expect(systemKey('up', 'ABC')).toBe('system:up:abc');
    expect(systemKey('down', 'abc')).toBe('system:down:abc');
    // Anything that is not the left is the right (the centre, the belongs).
    expect(systemKey('focus', 'abc')).toBe('system:down:abc');
  });
  it('runs system → node on the left and node → system elsewhere', () => {
    expect(systemEdge('principal:u1', 'up', 'S')).toEqual({ from: 'system:up:s', to: 'principal:u1', rel: 'inSystem' });
    expect(systemEdge('resource:f', 'down', 'S')).toEqual({ from: 'resource:f', to: 'system:down:s', rel: 'inSystem' });
  });
});
