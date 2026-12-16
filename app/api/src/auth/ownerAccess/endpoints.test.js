import { describe, it, expect } from 'vitest';
import { entityEndpointFor, refsFor } from './endpoints.js';
import { annotateReferences } from './annotate.js';

const ID = '0a1b2c3d-0000-4000-8000-00000000abcd';

describe('entityEndpointFor — which object a detail path is about', () => {
  it.each([
    [`/api/user/${ID}`, 'principal'],
    [`/api/user/${ID}/memberships`, 'principal'],
    [`/api/user/${ID}/timeline`, 'principal'],
    [`/api/user/${ID}/recent-changes`, 'principal'],
    [`/api/user/${ID}/diff`, 'principal'],
    [`/api/identities/by-user/${ID}`, 'principal'],
    [`/api/org-chart/user/${ID}/manager`, 'principal'],
    [`/api/org-chart/user/${ID}/reports`, 'principal'],
    [`/api/identities/${ID}`, 'identity'],
    [`/api/identities/${ID}/assignments`, 'identity'],
    [`/api/identities/${ID}/diff`, 'identity'],
    [`/api/user/${ID}/snapshot`, 'principal'],
    [`/api/identities/${ID}/snapshot`, 'identity'],
    [`/api/resources/${ID}/snapshot`, 'resource'],
    [`/api/access-package/${ID}/snapshot`, 'resource'],
    [`/api/resources/${ID}`, 'resource'],
    [`/api/resources/${ID}/assignments`, 'resource'],
    [`/api/resources/${ID}/access-routes`, 'resource'],
    [`/api/access-package/${ID}/timeline`, 'resource'],
    [`/api/access-package/${ID}/reviews`, 'resource'],
    [`/api/group/${ID}/members`, 'resource'],
    [`/api/risk-scores/users/${ID}`, 'principal'],
    [`/api/risk-scores/identities/${ID}`, 'identity'],
    [`/api/risk-scores/groups/${ID}`, 'resource'],
    [`/api/risk-scores/business-roles/${ID}`, 'resource'],
  ])('%s → %s', (path, kind) => {
    expect(entityEndpointFor(path)).toMatchObject({ kind, id: ID });
  });

  it.each([
    `/api/user/${ID}/`,                         // trailing slash
    `/api/user/${ID}/memberships/extra`,        // extra segment
    `/api/user/${ID.slice(0, -1)}`,             // not a uuid
    `/api/users/${ID}`,                         // the list route's neighbour
    '/api/user/by-name',
    `/api/identities/${ID}/members/${ID}/override`, // a write path
    `/api/risk-scores/users/${ID}/override`,
    `/api/risk-scores/contexts/${ID}`,          // the context's own (allow-listed elsewhere)
    `/api/matrix/data`,
    `/api/access-package/${ID}/policies/x`,
  ])('%s is not a detail path', (path) => {
    expect(entityEndpointFor(path)).toBeNull();
  });
});

describe('refsFor — where a response names other objects', () => {
  it('the team matrix names the parent each row belongs to', () => {
    expect(refsFor('/api/matrix/data')).toEqual([{ at: 'resourceParents.parents', kind: 'resource', key: 'id' }]);
  });

  it('access routes name the principal and every group on every route', () => {
    expect(refsFor(`/api/resources/${ID}/access-routes`)).toEqual([
      { at: '', kind: 'principal', key: 'principalId' },
      { at: 'routes.groups', kind: 'resource', key: 'id' },
    ]);
  });

  it('a group\'s assignments name holders that carry their own kind (an account, or a nested group)', () => {
    expect(refsFor(`/api/resources/${ID}/assignments`)).toEqual([{ at: '', kindKey: 'principalKind', key: 'principalId' }]);
  });

  it('a timeline\'s events carry their own kind', () => {
    expect(refsFor(`/api/user/${ID}/timeline`)).toEqual([{ at: 'events', kindKey: 'counterpartyKind', key: 'counterpartyId' }]);
  });

  it('a diff marks both snapshots', () => {
    expect(refsFor(`/api/resources/${ID}/diff`).map(r => r.at)).toEqual(['before.relationships', 'after.relationships']);
  });

  it('a snapshot marks its one list of relationships', () => {
    expect(refsFor(`/api/user/${ID}/snapshot`)).toEqual([{ at: 'snapshot.relationships', kindKey: 'kind', key: 'id' }]);
  });

  it('a second ref on the same rows writes its own flag', () => {
    expect(refsFor(`/api/identities/${ID}/assignments`)).toEqual([
      { at: '', kind: 'resource', key: 'resourceId' },
      { at: '', kind: 'principal', key: 'principalId', flag: 'principalAccessible' },
    ]);
  });

  it('the owner\'s own context pages are marked too: members, people, roles, timeline', () => {
    expect(refsFor(`/api/contexts/${ID}/members`)).toEqual([
      { at: 'data', kind: 'member', key: 'id' },
      { at: 'data.businessRoles', kind: 'resource', key: 'id' },
    ]);
    expect(refsFor(`/api/contexts/${ID}/people`).map(r => r.kind)).toEqual(['principal', 'identity']);
    expect(refsFor(`/api/contexts/${ID}/team-overview`)).toEqual([
      { at: 'people', kindKey: 'kind', key: 'id' },
      { at: 'roles', kind: 'resource', key: 'id' },
      { at: 'changes', kindKey: 'personKind', key: 'personId' },
    ]);
    expect(refsFor(`/api/contexts/${ID}/team-overview/${ID}/ungoverned`)).toEqual([{ at: 'items', kind: 'resource', key: 'id' }]);
    expect(refsFor(`/api/contexts/${ID}/unit-access`)).toEqual([
      { at: 'people', kindKey: 'kind', key: 'id' },
      { at: 'resources', kind: 'resource', key: 'id' },
      { at: 'resourceContexts', kind: 'context', key: 'id' },
    ]);
    expect(refsFor(`/api/contexts/${ID}/roles`).map(r => r.at)).toEqual(['', '']);
    expect(refsFor(`/api/contexts/${ID}/timeline`)[0].at).toBe('events');
  });

  it('a path whose response names nothing has no refs', () => {
    expect(refsFor(`/api/resources/${ID}`)).toBeNull();
    expect(refsFor(`/api/risk-scores/users/${ID}`)).toBeNull();
    expect(refsFor(`/api/contexts/${ID}`)).toBeNull();
    expect(refsFor('/api/auth-me')).toBeNull();
  });
});

describe('the access graph for a context owner', () => {
  const OTHER = '0a1b2c3d-0000-4000-8000-00000000ffff';

  it.each([
    [`/api/access-graph/principal/${ID}`, 'principal'],
    [`/api/access-graph/principal/${ID}/cluster`, 'principal'],
    [`/api/access-graph/principal/${ID}/holdings`, 'principal'],
    [`/api/access-graph/identity/${ID}`, 'identity'],
    [`/api/access-graph/identity/${ID}/cluster`, 'identity'],
    [`/api/access-graph/resource/${ID}`, 'resource'],
    [`/api/access-graph/resource/${ID}/cluster`, 'resource'],
    [`/api/access-graph/context/${ID}`, 'context'],
    [`/api/access-graph/context/${ID}/cluster`, 'context'],
  ])('%s opens when the %s at its centre does', (path, kind) => {
    expect(entityEndpointFor(path)).toMatchObject({ kind, id: ID });
  });

  it.each([
    `/api/access-graph/resource/${ID}/holdings`, // holdings are an account's only
    `/api/access-graph/identity/${ID}/holdings`,
    `/api/access-graph/system/${ID}`,            // not a kind the graph centres on
    `/api/access-graph/principal/${ID}/cluster/x`,
  ])('%s is not opened', (path) => {
    expect(entityEndpointFor(path)).toBeNull();
  });

  // Only ID may be opened: every reference to OTHER must come back false, whatever its kind.
  const access = { accessibleIds: async (_kind, ids) => new Set(ids.filter(i => i === ID)) };

  it('marks every node of the graph and every member of an opened card, and leaves the stacked card itself alone', async () => {
    const body = {
      nodes: [
        { key: `principal:${ID}`, kind: 'principal', id: ID },
        { key: `resource:${OTHER}`, kind: 'resource', id: OTHER },
        { key: `context:${OTHER}`, kind: 'context', id: OTHER },
        { key: 'cluster:up:x', kind: 'cluster', sample: [{ kind: 'principal', id: OTHER }, { kind: 'principal', id: ID }] },
      ],
    };
    await annotateReferences(body, refsFor(`/api/access-graph/principal/${ID}`), access);
    expect(body.nodes.map(n => n.accessible)).toEqual([true, false, false, undefined]);
    expect(body.nodes[3].sample.map(s => s.accessible)).toEqual([false, true]);
  });

  it('marks the members of a stacked card and the holdings of an account', async () => {
    const cluster = { members: [{ kind: 'resource', id: OTHER }, { kind: 'resource', id: ID }] };
    await annotateReferences(cluster, refsFor(`/api/access-graph/resource/${ID}/cluster`), access);
    expect(cluster.members.map(m => m.accessible)).toEqual([false, true]);

    const holdings = { holdings: [{ id: ID, how: 'direct' }, { id: OTHER, how: 'owner' }] };
    await annotateReferences(holdings, refsFor(`/api/access-graph/principal/${ID}/holdings`), access);
    expect(holdings.holdings.map(h => h.accessible)).toEqual([true, false]);
  });

  it('opens who holds access at a resource and marks the place, each holder, its permission and where that is set', async () => {
    const path = `/api/resources/${ID}/holder-usage`;
    expect(entityEndpointFor(path)).toMatchObject({ kind: 'resource', id: ID });
    const body = {
      place: { id: ID },
      holders: [
        { principalId: OTHER, grantId: ID, setOnId: null },
        { principalId: ID, grantId: OTHER, setOnId: OTHER },
        { principalId: ID, grantId: OTHER, setOnId: ID },
      ],
    };
    await annotateReferences(body, refsFor(path), access);
    expect(body.place.accessible).toBe(true);
    expect(body.holders.map(h => h.accessible)).toEqual([false, true, true]);
    expect(body.holders.map(h => h.grantAccessible)).toEqual([true, false, false]);
    // No flag where the permission is set on the place itself: there is nothing to open.
    expect(body.holders.map(h => h.setOnAccessible)).toEqual([undefined, false, true]);
  });
});
