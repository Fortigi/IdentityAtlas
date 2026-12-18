/**
 * Coverage unit tests for routes/identities.js — DB mocked.
 *
 * Exercises the list / detail / by-user / contexts / assignments / columns
 * handlers and their error paths. Override + account-matrix + enrichMembers
 * are covered by identities.override.test.js / identities.enrich.test.js, so
 * we don't repeat those here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const VALID_ID  = '11111111-1111-1111-1111-111111111111';
const VALID_ID2 = '22222222-2222-2222-2222-222222222222';

// Hoisted so the mocks are in place before the router module initialises.
const { mockReq } = vi.hoisted(() => {
  process.env.USE_SQL = 'true';
  const mockReq = {
    input: vi.fn().mockReturnThis(),
    query: vi.fn().mockResolvedValue({ recordset: [] }),
  };
  return { mockReq };
});

// getPool() returns a native pool whose .query() forwards to the shared mockReq
// stage. identities.js is pg-native (#663) — it drives queries through timedQuery
// and db.query; the pool itself is only handed to timedQuery.
vi.mock('../db/connection.js', () => ({
  getPool: vi.fn().mockResolvedValue({ query: (...a) => mockReq.query(...a) }),
  queryOne: vi.fn().mockResolvedValue({ t: 'Identities' }),
  query: vi.fn().mockResolvedValue({ rows: [] }),
}));

// timedQuery (native #663 path) routes to the same mockReq staging, normalising
// so a handler reading .rows gets the staged array whether the test staged
// .recordset or .rows.
vi.mock('../perf/sqlTimer.js', () => ({
  timedQuery: async (_pool, _label, _res, text, params) => {
    const r = await mockReq.query(text, params);
    if (r == null) return r;
    const arr = r.rows ?? r.recordset ?? [];
    return { ...r, rows: arr, recordset: arr };
  },
  getQueryTimings: () => [],
}));

// Permission middleware is a no-op so the write routes are reachable without auth.
vi.mock('../middleware/auth.js', () => ({
  requirePermission: () => (_req, _res, next) => next(),
}));

const { default: router } = await import('./identities.js');
const connection = await import('../db/connection.js');
const app = express().use(express.json()).use(router);

beforeEach(() => {
  vi.clearAllMocks();
  mockReq.input.mockReturnThis();
  mockReq.query.mockResolvedValue({ recordset: [] });
  connection.query.mockReset();
  connection.query.mockResolvedValue({ rows: [] });
  connection.queryOne.mockResolvedValue({ t: 'Identities' });
});

// ── GET /identities (list + summary) ─────────────────────────────────────────

describe('GET /identities', () => {
  it('returns available:false when the Identities table is missing', async () => {
    connection.queryOne.mockResolvedValueOnce({ t: null });
    const res = await request(app).get('/identities');
    expect(res.status).toBe(200);
    expect(res.body.available).toBe(false);
  });

  it('returns a summary + paginated data on the happy path', async () => {
    // colCheck (information_schema) is now a native db.query; the timed reads
    // (summary → typeDist → count → data) route through the mockReq staging.
    connection.query.mockResolvedValueOnce({ rows: [{ COLUMN_NAME: 'isHrAnchored' }, { COLUMN_NAME: 'orphanStatus' }] }); // colCheck (hasHrCols)
    mockReq.query
      .mockResolvedValueOnce({ recordset: [{ totalIdentities: 3, multiAccountIdentities: 1 }] })                // summary
      .mockResolvedValueOnce({ recordset: [{ accountType: 'admin', cnt: 2 }] })                                 // typeDist
      .mockResolvedValueOnce({ recordset: [{ total: 1 }] })                                                      // count
      .mockResolvedValueOnce({ recordset: [{ id: VALID_ID, displayName: 'Alice', tagString: '5:VIP:#fff' }] });  // data

    const res = await request(app).get('/identities?search=ali&minAccounts=2&confidence=50&sort=accountCount');
    expect(res.status).toBe(200);
    expect(res.body.available).toBe(true);
    expect(res.body.total).toBe(1);
    expect(res.body.data[0].displayName).toBe('Alice');
    expect(res.body.data[0].tags).toEqual([{ id: 5, name: 'VIP', color: '#fff' }]);
    expect(res.body.hasHrColumns).toBe(true);
  });

  it('applies hr/orphan/tag/attribute filters without error', async () => {
    connection.query.mockResolvedValueOnce({ rows: [{ COLUMN_NAME: 'isHrAnchored' }, { COLUMN_NAME: 'orphanStatus' }] }); // colCheck
    mockReq.query
      .mockResolvedValueOnce({ recordset: [{ totalIdentities: 0 }] })
      .mockResolvedValueOnce({ recordset: [] })
      .mockResolvedValueOnce({ recordset: [{ total: 0 }] })
      .mockResolvedValueOnce({ recordset: [] });

    const filters = JSON.stringify({ __identityTag: 'VIP', department: 'IT', bogusCol: 'x' });
    const res = await request(app).get(
      `/identities?hrAnchored=true&orphanStatus=any&filters=${encodeURIComponent(filters)}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.available).toBe(true);
  });

  it('?columns= adds a filter column but never a system (identities have none)', async () => {
    connection.query.mockResolvedValueOnce({ rows: [] }); // colCheck: no HR columns
    mockReq.query
      .mockResolvedValueOnce({ recordset: [{ totalIdentities: 1 }] })
      .mockResolvedValueOnce({ recordset: [] })
      .mockResolvedValueOnce({ recordset: [{ total: 1 }] })
      .mockResolvedValueOnce({ recordset: [{ id: VALID_ID, displayName: 'Alice', tagString: null, _lc0: 'Utrecht' }] });
    const cols = encodeURIComponent(JSON.stringify(['__system', 'city', 'extendedAttributes']));
    const res = await request(app).get(`/identities?columns=${cols}`);
    expect(res.status).toBe(200);
    const dataSql = mockReq.query.mock.calls[3][0];
    expect(dataSql).toContain('i."city" AS "_lc0"');
    expect(dataSql).not.toContain('"Systems"');
    expect(dataSql).not.toContain('"_lc1"');
    expect(res.body.data[0].columns).toEqual({ city: 'Utrecht' });
  });

  it('?sort= on an added column orders by its alias; an own sort key keeps its own order', async () => {
    connection.query.mockResolvedValueOnce({ rows: [] });
    mockReq.query
      .mockResolvedValueOnce({ recordset: [{ totalIdentities: 1 }] })
      .mockResolvedValueOnce({ recordset: [] })
      .mockResolvedValueOnce({ recordset: [{ total: 1 }] })
      .mockResolvedValueOnce({ recordset: [{ id: VALID_ID, displayName: 'Alice', tagString: null, _lc0: 'Utrecht' }] });
    const cols = encodeURIComponent(JSON.stringify(['city']));
    const res = await request(app).get(`/identities?columns=${cols}&sort=city&dir=asc`);
    expect(res.status).toBe(200);
    const dataSql = mockReq.query.mock.calls[3][0];
    expect(dataSql).not.toContain('"_lc1"'); // city was already asked for
    expect(dataSql.match(/ORDER BY "_lc0" ASC NULLS LAST, "id" ASC/g)).toHaveLength(2);
  });


  it('?sort=tags orders identities by their tag names and does not answer them', async () => {
    connection.query.mockResolvedValueOnce({ rows: [] });
    mockReq.query
      .mockResolvedValueOnce({ recordset: [{ totalIdentities: 1 }] })
      .mockResolvedValueOnce({ recordset: [] })
      .mockResolvedValueOnce({ recordset: [{ total: 1 }] })
      .mockResolvedValueOnce({ recordset: [{ id: VALID_ID, displayName: 'Alice', tagString: null, _tagSort: 'VIP' }] });
    const res = await request(app).get('/identities?sort=tags&dir=desc');
    expect(res.status).toBe(200);
    const dataSql = mockReq.query.mock.calls[3][0];
    expect(dataSql).toMatch(/tcm\."memberType" = 'Identity' AND tcm\."memberId" = i\.id\) AS "_tagSort"/);
    expect(dataSql.match(/ORDER BY "_tagSort" DESC NULLS LAST, "id" ASC/g)).toHaveLength(2);
    expect(res.body.data[0]).not.toHaveProperty('_tagSort');
  });

  it('returns 500 when a query rejects', async () => {
    mockReq.query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/identities');
    expect(res.status).toBe(500);
    expect(res.body.error).toMatch(/failed to fetch identities/i);
  });
});

// ── GET /identities/:id (detail) ─────────────────────────────────────────────

describe('GET /identities/:id', () => {
  it('returns 400 for a malformed id', async () => {
    const res = await request(app).get('/identities/not-a-uuid');
    expect(res.status).toBe(400);
  });

  it('returns 404 when the identity row does not exist', async () => {
    mockReq.query.mockResolvedValueOnce({ recordset: [] }); // identity lookup empty
    const res = await request(app).get(`/identities/${VALID_ID}`);
    expect(res.status).toBe(404);
  });

  it('returns identity + members + aggregate + contextCount', async () => {
    mockReq.query
      .mockResolvedValueOnce({ recordset: [{ id: VALID_ID, displayName: 'Bob' }] })          // identity
      .mockResolvedValueOnce({ recordset: [{
        principalId: VALID_ID2, displayName: 'acc',
        systemId: 7, systemDisplayName: 'Entra ID',
        userAccountEnabled: false, accountEnabled: true,
      }] })                                                                                   // members
      .mockResolvedValueOnce({ recordset: [{ principalId: VALID_ID2, riskScore: 10, riskTier: 'Low' }] }) // risks
      .mockResolvedValueOnce({ recordset: [{ principalId: VALID_ID2, groupCount: 4 }] })      // group counts
      .mockResolvedValueOnce({ recordset: [{ assignmentType: 'Direct', cnt: 4 }] })           // aggregate
      .mockResolvedValueOnce({ recordset: [{ cnt: 2 }] });                                    // context count

    const res = await request(app).get(`/identities/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.identity.displayName).toBe('Bob');
    expect(res.body.members[0].groupCount).toBe(4);
    expect(res.body.members[0].riskScore).toBe(10);
    // Source system + both enabled values reach the client (Linked Accounts
    // System / Enabled columns); enrichMembers must not clobber them.
    expect(res.body.members[0].systemId).toBe(7);
    expect(res.body.members[0].systemDisplayName).toBe('Entra ID');
    expect(res.body.members[0].userAccountEnabled).toBe(false);
    expect(res.body.members[0].accountEnabled).toBe(true);
    expect(res.body.aggregateAssignments.Direct).toBe(4);
    expect(res.body.contextCount).toBe(2);
  });

  it('swallows missing optional tables (42P01) and still returns the core detail', async () => {
    const missing = Object.assign(new Error('undefined table'), { code: '42P01' });
    mockReq.query
      .mockResolvedValueOnce({ recordset: [{ id: VALID_ID, displayName: 'Bob' }] })          // identity
      .mockResolvedValueOnce({ recordset: [{ principalId: VALID_ID2, displayName: 'acc' }] }) // members
      .mockRejectedValueOnce(missing)   // risks
      .mockRejectedValueOnce(missing)   // group counts
      .mockRejectedValueOnce(missing)   // aggregate
      .mockRejectedValueOnce(missing);  // context count
    const res = await request(app).get(`/identities/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.identity.displayName).toBe('Bob');
    expect(res.body.contextCount).toBe(0);
    expect(res.body.aggregateAssignments).toEqual({ Direct: 0, Indirect: 0, Governed: 0, Owner: 0, Eligible: 0, OAuth2Grant: 0 });
  });

  it('returns 500 when the detail query rejects', async () => {
    mockReq.query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get(`/identities/${VALID_ID}`);
    expect(res.status).toBe(500);
  });
});

// ── GET /identities/:id/contexts ─────────────────────────────────────────────

describe('GET /identities/:id/contexts', () => {
  it('returns the context rows', async () => {
    mockReq.query.mockResolvedValueOnce({ recordset: [{ id: 1, displayName: 'Dept' }] });
    const res = await request(app).get(`/identities/${VALID_ID}/contexts`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 1, displayName: 'Dept' }]);
  });

  it('returns 500 on query failure', async () => {
    mockReq.query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get(`/identities/${VALID_ID}/contexts`);
    expect(res.status).toBe(500);
  });
});

// ── GET /identities/:id/assignments ──────────────────────────────────────────

describe('GET /identities/:id/assignments', () => {
  it('returns 400 for a malformed id', async () => {
    const res = await request(app).get('/identities/bad/assignments?type=Direct');
    expect(res.status).toBe(400);
  });

  it('returns 400 for an invalid assignment type', async () => {
    const res = await request(app).get(`/identities/${VALID_ID}/assignments?type=Nope`);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/invalid assignment type/i);
  });

  it('returns assignment rows for a valid type', async () => {
    mockReq.query.mockResolvedValueOnce({ recordset: [{ resourceId: VALID_ID2 }] });
    const res = await request(app).get(`/identities/${VALID_ID}/assignments?type=Direct`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  it('returns 500 when the query rejects', async () => {
    mockReq.query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get(`/identities/${VALID_ID}/assignments?type=Direct`);
    expect(res.status).toBe(500);
  });
});

// ── GET /identities/by-user/:userId ──────────────────────────────────────────

describe('GET /identities/by-user/:userId', () => {
  it('returns 400 for a malformed user id', async () => {
    const res = await request(app).get('/identities/by-user/not-a-uuid');
    expect(res.status).toBe(400);
  });

  it('returns nulls when the Identities table is missing', async () => {
    connection.queryOne.mockResolvedValueOnce({ t: null });
    const res = await request(app).get(`/identities/by-user/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ identity: null, memberInfo: null });
  });

  it('returns nulls when the user is not a member of any identity', async () => {
    mockReq.query.mockResolvedValueOnce({ recordset: [] }); // memberResult empty
    const res = await request(app).get(`/identities/by-user/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.identity).toBeNull();
  });

  it('returns identity + memberInfo + otherMembers', async () => {
    mockReq.query
      .mockResolvedValueOnce({ recordset: [{
        identityId: VALID_ID2, identityDisplayName: 'Carol', accountCount: 2,
        accountType: 'admin', isPrimary: true, analystOverride: null,
      }] }) // memberResult
      .mockResolvedValueOnce({ recordset: [{ userId: VALID_ID, displayName: 'other' }] }); // others

    const res = await request(app).get(`/identities/by-user/${VALID_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.identity.displayName).toBe('Carol');
    expect(res.body.memberInfo.accountType).toBe('admin');
    expect(res.body.otherMembers).toHaveLength(1);
  });

  it('returns 500 when the query rejects', async () => {
    mockReq.query.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get(`/identities/by-user/${VALID_ID}`);
    expect(res.status).toBe(500);
  });
});

// ── Soft-deleted history (migration 040) ─────────────────────────────────────
// The mocks are SQL-blind, so these pin the SQL each handler SENDS: counts keep
// current access only, lists keep history but flag it. Whether the rows come
// back right is contract-tests/identityAndPeopleHistory.contract.test.js's job.

const sentSql = () => mockReq.query.mock.calls.map(([text]) => text);
const sqlWith = (marker) => sentSql().find((t) => t.includes(marker));
// The three live conditions of the matview, applied to assignment alias `a`.
const liveGuard = (a) => [
  `${a}."deletedAt" IS NULL`,
  `dr.id = ${a}."resourceId"  AND dr."deletedAt" IS NOT NULL`,
  `dp.id = ${a}."principalId" AND dp."deletedAt" IS NOT NULL`,
];

describe('identity endpoints — soft-deleted history', () => {
  it('detail: counts exclude deleted assignments/resources/accounts; members carry the account deletion', async () => {
    mockReq.query.mockResolvedValueOnce({ recordset: [{ id: VALID_ID }] });
    await request(app).get(`/identities/${VALID_ID}`);
    const groups = sqlWith('"groupCount"');
    for (const clause of liveGuard('gm')) expect(groups).toContain(clause);
    const aggregate = sqlWith(`'Governed'`);
    for (const clause of liveGuard('ra')) expect(aggregate).toContain(clause);
    expect(sqlWith('"systemDisplayName"')).toContain(`(u."deletedAt" IS NOT NULL) AS "deleted", u."deletedAt"`);
  });

  it('assignments: flags history with the earliest deletion and lists current rows first', async () => {
    await request(app).get(`/identities/${VALID_ID}/assignments?type=Direct`);
    const [sql] = sentSql();
    expect(sql).toContain(`(ra."deletedAt" IS NOT NULL OR r."deletedAt" IS NOT NULL OR p."deletedAt" IS NOT NULL) AS "deleted"`);
    expect(sql).toContain(`LEAST(ra."deletedAt", r."deletedAt", p."deletedAt") AS "deletedAt"`);
    expect(sql).toMatch(/ORDER BY "deleted", r\."displayName"/);
    expect(sql).not.toMatch(/ra\."deletedAt" IS NULL/); // history is kept, not filtered
  });

  it('account-matrix + by-user: every linked account carries its deletion', async () => {
    await request(app).get(`/identities/${VALID_ID}/account-matrix`);
    expect(sqlWith('AS "isPrimary"'))
      .toContain(`(pr."deletedAt" IS NOT NULL) AS "deleted", pr."deletedAt"`);
    mockReq.query.mockClear();
    mockReq.query.mockResolvedValueOnce({ recordset: [{ identityId: VALID_ID2 }] });
    await request(app).get(`/identities/by-user/${VALID_ID}`);
    expect(sqlWith('"principalId" <> $2')).toContain(`(pr."deletedAt" IS NOT NULL) AS "deleted", pr."deletedAt"`);
  });
});

// ── GET /identity-columns ────────────────────────────────────────────────────

describe('GET /identity-columns', () => {
  it('returns empty schema-only column list', async () => {
    mockReq.query.mockResolvedValue({ recordset: [] });
    const res = await request(app).get('/identity-columns?schema=true');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    const cols = res.body.map(c => c.column);
    expect(cols).toContain('displayName');
  });

  it('returns distinct values per column on the full path', async () => {
    mockReq.query.mockResolvedValue({ recordset: [{ v: 'IT' }, { name: 'VIP' }] });
    const res = await request(app).get('/identity-columns');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('returns [] when the Identities table is missing', async () => {
    connection.queryOne.mockResolvedValueOnce({ t: null });
    const res = await request(app).get('/identity-columns');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});
