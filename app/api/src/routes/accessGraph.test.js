// Unit tests for routes/accessGraph.js — input checks, the flag gate, the
// summary and the error paths. The walk itself is tested in
// src/accessGraph/build.test.js against in-memory rows, and the SQL against
// real PostgreSQL in contract-tests/accessGraph.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter, mountRouterAs } from '../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

const flagState = { on: true };
vi.mock('../featureFlags.js', async (importOriginal) => ({
  ...(await importOriginal()),
  requireFeature: vi.fn((name) => (_req, res, next) => (flagState.on && name === 'accessGraph'
    ? next()
    : res.status(404).json({ error: 'This feature is not enabled' }))),
}));
vi.mock('../accessGraph/build.js', async (importOriginal) => ({
  ...(await importOriginal()),
  buildAccessGraph: vi.fn(),
  clusterMembers: vi.fn(),
}));
vi.mock('./resources/detail.js', () => ({ fetchMemberBreakdown: vi.fn() }));
vi.mock('../db/connection.js');

const { buildAccessGraph, clusterMembers } = await import('../accessGraph/build.js');
const { fetchMemberBreakdown } = await import('./resources/detail.js');
const { default: router, parseGraphQuery } = await import('./accessGraph.js');
const app = mountRouter(router);

const ID = '11111111-2222-3333-4444-555555555555';
const GRAPH = { focus: `resource:${ID}`, nodes: [{ key: `resource:${ID}`, id: ID }], edges: [], truncated: false };

beforeEach(() => {
  flagState.on = true;
  buildAccessGraph.mockReset().mockResolvedValue(GRAPH);
  clusterMembers.mockReset().mockResolvedValue({ members: [{ key: 'principal:a', label: 'Ada' }], truncated: false });
  fetchMemberBreakdown.mockReset().mockResolvedValue({ memberCount: 9, assignmentByType: { Direct: 5, Indirect: 3, Eligible: 1 } });
});

describe('parseGraphQuery', () => {
  it('defaults to two rings, both directions, no persons', () => {
    expect(parseGraphQuery({})).toEqual({ depth: 2, direction: 'both', persons: false });
  });
  it('reads every option', () => {
    expect(parseGraphQuery({ depth: '4', direction: 'up', persons: 'true' })).toEqual({ depth: 4, direction: 'up', persons: true });
  });
  it.each([['0'], ['5'], ['1.5'], ['x']])('refuses depth %s', (depth) => {
    expect(parseGraphQuery({ depth }).error).toMatch(/depth/);
  });
  it('a lower ceiling refuses what lies above it, and says so', () => {
    expect(parseGraphQuery({ depth: '2' }, { maxDepth: 2 }).depth).toBe(2);
    expect(parseGraphQuery({ depth: '3' }, { maxDepth: 2 }).error).toBe('depth must be 1 to 2');
    expect(parseGraphQuery({ depth: '5' }).error).toBe('depth must be 1 to 4');
  });
  it('refuses an unknown direction', () => {
    expect(parseGraphQuery({ direction: 'sideways' }).error).toMatch(/direction/);
  });
  it('persons is only on for the exact string true', () => {
    expect(parseGraphQuery({ persons: '1' }).persons).toBe(false);
  });
});

describe('GET /api/access-graph/:kind/:id', () => {
  it('walks from the node key of the kind and id asked for, with the parsed options', async () => {
    const res = await request(app).get(`/api/access-graph/resource/${ID}?depth=3&direction=down&persons=true`);
    expect(res.status).toBe(200);
    expect(buildAccessGraph).toHaveBeenCalledWith(
      { focus: `resource:${ID}`, depth: 3, direction: 'down', persons: true }, expect.any(Object));
  });

  it('a resource carries how many accounts hold it, by assignment type', async () => {
    const res = await request(app).get(`/api/access-graph/resource/${ID}`);
    expect(res.body).toEqual({ ...GRAPH, summary: { Direct: 5, Indirect: 3, Eligible: 1 } });
  });

  it('for an ownership record, counts the holders of the resource drawn at the centre', async () => {
    const GROUP = '99999999-8888-7777-6666-555555555555';
    buildAccessGraph.mockResolvedValue({ ...GRAPH, focus: `resource:${GROUP}`, nodes: [{ key: `resource:${GROUP}`, id: GROUP }], ownershipRecord: `resource:${ID}` });
    const res = await request(app).get(`/api/access-graph/resource/${ID}`);
    expect(res.body.ownershipRecord).toBe(`resource:${ID}`);
    expect(fetchMemberBreakdown.mock.calls[0][2]).toBe(GROUP);
  });

  it('an account or a person carries no summary', async () => {
    const res = await request(app).get(`/api/access-graph/principal/${ID}`);
    expect(res.body.summary).toBeNull();
    expect(fetchMemberBreakdown).not.toHaveBeenCalled();
    expect(buildAccessGraph.mock.calls[0][0].focus).toBe(`principal:${ID}`);
  });

  it.each([
    [`/api/access-graph/system/${ID}`, /kind/i],
    ['/api/access-graph/resource/not-a-uuid', /ID/],
    [`/api/access-graph/resource/${ID}?depth=9`, /depth/],
  ])('400 for %s', async (path, msg) => {
    const res = await request(app).get(path);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(msg);
    expect(buildAccessGraph).not.toHaveBeenCalled();
  });

  it('a context is a centre too, without a summary', async () => {
    const res = await request(app).get(`/api/access-graph/context/${ID}`);
    expect(res.status).toBe(200);
    expect(buildAccessGraph.mock.calls[0][0].focus).toBe(`context:${ID}`);
    expect(res.body.summary).toBeNull();
  });

  it('404 when the node does not exist', async () => {
    buildAccessGraph.mockResolvedValue(null);
    expect((await request(app).get(`/api/access-graph/identity/${ID}`)).status).toBe(404);
  });

  it('404 while the accessGraph flag is off', async () => {
    flagState.on = false;
    expect((await request(app).get(`/api/access-graph/resource/${ID}`)).status).toBe(404);
    expect(buildAccessGraph).not.toHaveBeenCalled();
  });

  it('500 with a generic message when the walk fails', async () => {
    buildAccessGraph.mockRejectedValue(new Error('relation "x" does not exist'));
    const res = await request(app).get(`/api/access-graph/resource/${ID}`);
    expect(res.status).toBe(500);
    expect(res.body.error).not.toMatch(/relation/);
  });
});

describe('GET /api/access-graph/:kind/:id/cluster', () => {
  const url = (q) => `/api/access-graph/resource/${ID}/cluster${q}`;

  it('lists the members on the side and relation asked for', async () => {
    const res = await request(app).get(url('?side=up&rel=owner'));
    expect(res.status).toBe(200);
    expect(res.body.members).toEqual([{ key: 'principal:a', label: 'Ada' }]);
    expect(clusterMembers).toHaveBeenCalledWith({ anchor: `resource:${ID}`, side: 'up', rel: 'owner', kind: undefined }, expect.any(Object));
  });

  it('passes the member kind on, for a context with several crowds', async () => {
    await request(app).get(`/api/access-graph/context/${ID}/cluster?side=up&rel=inContext&kind=resource`);
    expect(clusterMembers).toHaveBeenCalledWith({ anchor: `context:${ID}`, side: 'up', rel: 'inContext', kind: 'resource' }, expect.any(Object));
  });

  it.each([
    ['?side=left&rel=direct', /side/],
    ['?side=up&rel=friendOf', /relation/],
    ['?side=up', /relation/],
    ['?side=up&rel=direct&kind=system', /member kind/],
  ])('400 for %s', async (q, msg) => {
    const res = await request(app).get(url(q));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(msg);
    expect(clusterMembers).not.toHaveBeenCalled();
  });

  it('400 for a bad kind or id before anything is read', async () => {
    expect((await request(app).get(`/api/access-graph/system/${ID}/cluster?side=up&rel=direct`)).body.error).toMatch(/kind/i);
    expect((await request(app).get('/api/access-graph/resource/x/cluster?side=up&rel=direct')).body.error).toMatch(/ID/);
    expect(clusterMembers).not.toHaveBeenCalled();
  });

  it('404 while the flag is off, 500 with a generic message when it fails', async () => {
    flagState.on = false;
    expect((await request(app).get(url('?side=up&rel=direct'))).status).toBe(404);
    flagState.on = true;
    clusterMembers.mockRejectedValue(new Error('relation "x" does not exist'));
    const res = await request(app).get(url('?side=up&rel=direct'));
    expect(res.status).toBe(500);
    expect(res.body.error).not.toMatch(/relation "x"/);
  });
});

describe('GET /api/access-graph/principal/:id/holdings', () => {
  const url = `/api/access-graph/principal/${ID}/holdings`;
  let db;
  beforeEach(async () => {
    db = await import('../db/connection.js');
    db.query.mockReset();
  });

  // The three reads of the list, told apart by what they read (they run side by side).
  const HOLDING_ROWS = [
    { id: 'g1', label: 'Sales', type: 'Group', system: 'Entra ID', assignmentType: 'Direct', roles: ['Role A'] },
    { id: 'a1', label: 'Reader', type: 'AppRole', system: 'Entra ID', assignmentType: 'Indirect', through: ['Sales'] },
  ];
  const LINK_ROWS = [
    { parent: 'g1', child: 'x1', parentLabel: 'Sales' },
    { parent: 'x1', child: 'a1', parentLabel: 'itil' },
  ];
  function serve({ usage = [], usageFails = false } = {}) {
    db.query.mockImplementation(async (sql) => {
      if (/"ActivityObservations"/.test(sql)) { if (usageFails) throw new Error('no such table'); return { rows: usage }; }
      if (/WITH RECURSIVE held/.test(sql)) return { rows: LINK_ROWS };
      return { rows: HOLDING_ROWS };
    });
  }

  it('lists what the account holds, shaped, for the account asked for', async () => {
    serve();
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ truncated: false, holdings: [
      { id: 'g1', label: 'Sales', type: 'Group', system: 'Entra ID', how: 'role', through: ['Role A'] },
      { id: 'a1', label: 'Reader', type: 'AppRole', system: 'Entra ID', how: 'nested', through: ['Sales', 'Sales → itil'] },
    ] });
    expect(db.query.mock.calls.map(c => c[1])).toEqual([[ID], [ID], [ID]]);
  });

  it('says whether a permission is used, on the row of that permission only', async () => {
    serve({ usage: [{ grantId: 'a1', activityType: 'Read', lastSeen: '2026-12-14T10:00:00.000Z', events: 3, coveredFrom: '2026-11-12T00:00:00.000Z' }] });
    const res = await request(app).get(url);
    expect(res.body.holdings.map(h => [h.id, h.usage?.status])).toEqual([['g1', undefined], ['a1', 'used']]);
    expect(res.body.holdings[1].usage).toMatchObject({ lastSeen: '2026-12-14T10:00:00.000Z', events: 3, usedTypes: ['Read'] });
  });

  it('still lists everything when usage cannot be read', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    serve({ usageFails: true });
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.body.holdings.map(h => h.id)).toEqual(['g1', 'a1']);
    expect(res.body.holdings.some(h => 'usage' in h)).toBe(false);
    expect(quiet).toHaveBeenCalledWith('holdings: usage per grant failed:', 'no such table');
    quiet.mockRestore();
  });

  it('400 for a bad id, before anything is read', async () => {
    const res = await request(app).get('/api/access-graph/principal/nope/holdings');
    expect(res.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('404 while the flag is off, 500 with a generic message when the read fails', async () => {
    flagState.on = false;
    expect((await request(app).get(url)).status).toBe(404);
    flagState.on = true;
    db.query.mockRejectedValue(new Error('relation "x" does not exist'));
    const res = await request(app).get(url);
    expect(res.status).toBe(500);
    expect(res.body.error).not.toMatch(/relation/);
  });
});

describe('a context owner stops two steps out', () => {
  const owner = mountRouterAs(router, () => ({ oid: 'carla', contextOwner: { contextIds: new Set() } }));
  const analyst = mountRouterAs(router, () => ({ oid: 'ann' }));

  it('an owner may ask for two rings, not three or all', async () => {
    expect((await request(owner).get(`/api/access-graph/principal/${ID}?depth=2`)).status).toBe(200);
    for (const depth of ['3', '4']) {
      const res = await request(owner).get(`/api/access-graph/principal/${ID}?depth=${depth}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('depth must be 1 to 2');
    }
    expect(buildAccessGraph).toHaveBeenCalledTimes(1);
  });

  it('anyone else may ask for all four', async () => {
    expect((await request(analyst).get(`/api/access-graph/principal/${ID}?depth=4`)).status).toBe(200);
    expect(buildAccessGraph).toHaveBeenCalledWith(expect.objectContaining({ depth: 4 }), expect.anything());
  });
});
