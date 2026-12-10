import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GROUP_RESOURCE_TYPES } from '../lib/groupResourceTypes.js';
import * as db from '../db/connection.js';

vi.mock('../db/connection.js');

const { membershipEdges, chainTo, buildRoutes, accessRoutes, mergeGrants, MEMBERSHIP_EDGES_SQL, CONTAINED_GROUP_GRANTS_SQL } = await import('./accessRoutes.js');

// Declared membership edges only: member -> [{ group, type, governed }].
// u1 is directly in gTeam and in gAdmins; gTeam is nested in gApp; gApp in gAll;
// gAll is nested back in gTeam (cycle). A derived Indirect row u1 -> gApp exists
// in real data but is filtered by the SQL, so it is NOT in this fixture: the
// query text is asserted separately.
const members = {
  u1: [{ g: 'gTeam', t: 'Direct', gov: false }, { g: 'gAdmins', t: 'Direct', gov: true }],
  gTeam: [{ g: 'gApp', t: 'Direct', gov: false }],
  gApp: [{ g: 'gAll', t: 'Eligible', gov: false }],
  gAll: [{ g: 'gTeam', t: 'Direct', gov: false }],
  gAdmins: [],
  // AD-shaped nesting (LDAP crawler): u2 is a direct member of gDA and gEA, and
  // both groups are CONTAINED in gAdm — no assignment on gAdm says so. The
  // membership query returns the Contains hops too (its SQL is asserted apart).
  u2: [{ g: 'gDA', t: 'Direct', gov: false }, { g: 'gEA', t: 'Direct', gov: false }],
  gDA: [{ g: 'gAdm', t: 'Direct', gov: false }],
  gEA: [{ g: 'gAdm', t: 'Direct', gov: false }],
  gAdm: [],
};
// 'Contains' between groups: parent group -> the groups it contains.
const contains = { gAdm: ['gDA', 'gEA'], gEntra: ['gTeam'] };
// Non-Indirect grants on resources: resourceId -> [{ holder, assignmentType, governed }]
const grants = {
  role: [
    { holder: 'gApp', assignmentType: 'Direct', governed: false },
    { holder: 'gAdmins', assignmentType: 'Direct', governed: false },
    { holder: 'u1', assignmentType: 'Direct', governed: true },
    { holder: 'gStranger', assignmentType: 'Direct', governed: false }, // not reachable from u1
  ],
  eligibleRole: [{ holder: 'gAll', assignmentType: 'Direct', governed: false }],
  // Entra writes nesting both ways: gTeam is contained in gEntra AND a member of it.
  gEntra: [{ holder: 'gTeam', assignmentType: 'Direct', governed: false }],
  none: [],
};
const names = { gTeam: 'Team', gApp: 'APP-RoleMiners', gAll: 'All staff', gAdmins: 'Admins', gDA: 'Domain Admins', gEA: 'Enterprise Admins' };

function wireDb() {
  db.query.mockImplementation((sql, params) => {
    if (sql.includes('AS gid')) {
      const rows = [];
      for (const pid of params[0]) for (const m of members[pid] || []) rows.push({ gid: m.g, pid, assignmentType: m.t, governed: m.gov });
      return Promise.resolve({ rows });
    }
    if (sql === CONTAINED_GROUP_GRANTS_SQL) {
      const [rid, groupIds] = params;
      return Promise.resolve({ rows: (contains[rid] || []).filter((c) => groupIds.includes(c)).map((holder) => ({ holder, assignmentType: 'Direct', governed: false })) });
    }
    if (sql.includes('AS holder')) {
      const [rid, holders] = params;
      return Promise.resolve({ rows: (grants[rid] || []).filter((g) => holders.includes(g.holder)) });
    }
    if (sql.includes('"displayName"')) {
      return Promise.resolve({ rows: params[0].filter((id) => names[id]).map((id) => ({ id, displayName: names[id] })) });
    }
    return Promise.reject(new Error(`unexpected query: ${sql}`));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  wireDb();
});

describe('membershipEdges', () => {
  it('walks only declared, live memberships on groups', async () => {
    await membershipEdges('u1');
    const sql = db.query.mock.calls[0][0];
    expect(sql).toMatch(/"assignmentType" <> 'Indirect'/);
    expect(sql).toMatch(/ra\."deletedAt" IS NULL/);
    expect(sql).toMatch(/r\."deletedAt" IS NULL/);
    expect(db.query.mock.calls[0][1][1]).toEqual(GROUP_RESOURCE_TYPES);
  });

  it('records the edge each group was first reached by and survives the cycle', async () => {
    const { edges, truncated } = await membershipEdges('u1');
    expect(truncated).toBe(false);
    expect([...edges.keys()].sort()).toEqual(['gAdmins', 'gAll', 'gApp', 'gTeam']);
    // gTeam is reached from u1 directly, not again from gAll through the cycle.
    expect(edges.get('gTeam')).toEqual({ from: 'u1', assignmentType: 'Direct', governed: false });
    expect(edges.get('gAll')).toEqual({ from: 'gApp', assignmentType: 'Eligible', governed: false });
    expect(edges.get('gAdmins').governed).toBe(true);
  });

  it('also climbs Contains between groups, and only between groups', () => {
    expect(MEMBERSHIP_EDGES_SQL).toMatch(/"ResourceRelationships" rr/);
    expect(MEMBERSHIP_EDGES_SQL).toMatch(/rr\."childResourceId" = ANY\(\$1\)/);
    expect(MEMBERSHIP_EDGES_SQL).toMatch(/rr\."relationshipType" = 'Contains'/);
    // Both ends must be groups: a business role containing a group is not climbed.
    expect(MEMBERSHIP_EDGES_SQL).toMatch(/pr\."resourceType" = ANY\(\$2\) AND cr\."resourceType" = ANY\(\$2\)/);
    expect(CONTAINED_GROUP_GRANTS_SQL).toMatch(/rr\."parentResourceId" = \$1/);
    expect(CONTAINED_GROUP_GRANTS_SQL).toMatch(/pr\."resourceType" = ANY\(\$3\) AND cr\."resourceType" = ANY\(\$3\)/);
  });

  it('stops and says so when the group set passes the cap', async () => {
    const { edges, truncated } = await membershipEdges('u1', { maxHolders: 2 });
    expect(truncated).toBe(true);
    expect(edges.size).toBe(2);
  });
});

describe('chainTo', () => {
  const edges = new Map([
    ['gTeam', { from: 'u1', assignmentType: 'Direct', governed: false }],
    ['gApp', { from: 'gTeam', assignmentType: 'Direct', governed: true }],
  ]);

  it('rebuilds the chain innermost first', () => {
    expect(chainTo('gApp', edges, 'u1')).toEqual([
      { id: 'gTeam', assignmentType: 'Direct', governed: false },
      { id: 'gApp', assignmentType: 'Direct', governed: true },
    ]);
  });

  it('returns null for a group the principal does not reach', () => {
    expect(chainTo('gOther', edges, 'u1')).toBeNull();
  });

  it('returns null instead of looping on a corrupt edge cycle', () => {
    const loop = new Map([
      ['a', { from: 'b', assignmentType: 'Direct', governed: false }],
      ['b', { from: 'a', assignmentType: 'Direct', governed: false }],
    ]);
    expect(chainTo('a', loop, 'u1')).toBeNull();
  });
});

describe('mergeGrants', () => {
  it('adds a contained group only when no assignment already names that holder the same way', () => {
    const assigned = [{ holder: 'g1', assignmentType: 'Direct', governed: true }];
    const contained = [{ holder: 'g1', assignmentType: 'Direct', governed: false }, { holder: 'g2', assignmentType: 'Direct', governed: false }];
    expect(mergeGrants(assigned, contained)).toEqual([assigned[0], contained[1]]);
    expect(mergeGrants([], contained)).toEqual(contained);
  });
});

describe('buildRoutes', () => {
  const edges = new Map([
    ['gTeam', { from: 'u1', assignmentType: 'Direct', governed: false }],
    ['gApp', { from: 'gTeam', assignmentType: 'Direct', governed: false }],
  ]);

  it('a governed grant makes its route governed even with plain hops', () => {
    const [r] = buildRoutes('u1', [{ holder: 'gApp', assignmentType: 'Direct', governed: true }], edges, new Map());
    expect(r.governed).toBe(true);
    expect(r.eligible).toBe(false);
    expect(r.groups.map((g) => g.displayName)).toEqual([null, null]);
  });

  it('an Eligible grant makes its route eligible', () => {
    const [r] = buildRoutes('u1', [{ holder: 'gTeam', assignmentType: 'Eligible', governed: false }], edges, new Map());
    expect(r.eligible).toBe(true);
    expect(r.governed).toBe(false);
  });
});

describe('accessRoutes', () => {
  it('lists the direct route first, then every group route shortest first, with names', async () => {
    const out = await accessRoutes('role', 'u1');
    expect(out.resourceId).toBe('role');
    expect(out.truncated).toBe(false);
    expect(out.routes.map((r) => [r.kind, r.groups.map((g) => g.id)])).toEqual([
      ['direct', []],
      ['group', ['gAdmins']],
      ['group', ['gTeam', 'gApp']],
    ]);
    const [direct, admins, nested] = out.routes;
    expect(direct.governed).toBe(true);
    // The grant on gAdmins is not governed, but u1's membership of gAdmins is.
    expect(admins.governed).toBe(true);
    expect(nested.governed).toBe(false);
    expect(nested.groups.map((g) => g.displayName)).toEqual(['Team', 'APP-RoleMiners']);
  });

  it('never offers a group the principal does not reach', async () => {
    const out = await accessRoutes('role', 'u1');
    expect(out.routes.flatMap((r) => r.groups.map((g) => g.id))).not.toContain('gStranger');
    const holders = db.query.mock.calls.find(([sql]) => sql.includes('AS holder'))[1][1];
    expect(holders).not.toContain('gStranger');
    expect(holders[0]).toBe('u1');
  });

  it('marks a route through an eligible membership as eligible', async () => {
    const { routes } = await accessRoutes('eligibleRole', 'u1');
    expect(routes).toHaveLength(1);
    expect(routes[0].groups.map((g) => g.id)).toEqual(['gTeam', 'gApp', 'gAll']);
    expect(routes[0].eligible).toBe(true);
  });

  it('explains access to a group through the groups it contains, one route each, by name', async () => {
    const out = await accessRoutes('gAdm', 'u2');
    expect(out.routes.map((r) => r.groups.map((g) => g.displayName))).toEqual([['Domain Admins'], ['Enterprise Admins']]);
    expect(out.routes.every((r) => r.kind === 'group' && r.grant.assignmentType === 'Direct' && !r.governed)).toBe(true);
    const call = db.query.mock.calls.find(([sql]) => sql === CONTAINED_GROUP_GRANTS_SQL);
    expect(call[1]).toEqual(['gAdm', ['gDA', 'gEA', 'gAdm'], GROUP_RESOURCE_TYPES]);
  });

  it('shows a nesting written both ways (Entra) as one route, not two', async () => {
    const { routes } = await accessRoutes('gEntra', 'u1');
    expect(routes.map((r) => r.groups.map((g) => g.id))).toEqual([['gTeam']]);
  });

  it('does not look for contained groups when the principal is in no group', async () => {
    await accessRoutes('gAdm', 'loner');
    expect(db.query.mock.calls.some(([sql]) => sql === CONTAINED_GROUP_GRANTS_SQL)).toBe(false);
  });

  it('skips the name lookup when nothing grants the resource', async () => {
    const out = await accessRoutes('none', 'u1');
    expect(out.routes).toEqual([]);
    expect(db.query.mock.calls.some(([sql]) => sql.includes('"displayName"'))).toBe(false);
  });

  it('skips the name lookup for a principal in no group', async () => {
    const out = await accessRoutes('role', 'loner');
    expect(out.routes).toEqual([]);
    expect(db.query.mock.calls.some(([sql]) => sql.includes('"displayName"'))).toBe(false);
  });
});
