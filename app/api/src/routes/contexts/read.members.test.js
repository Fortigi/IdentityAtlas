// GET /api/contexts/:id/members?columns= — the picked fields and linked items
// come back under row.columns for an analyst, and are not read at all for a
// context owner.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouterAs } from '../../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';
vi.mock('../../db/connection.js');
import { query, queryOne } from '../../db/connection.js';
vi.mock('../../config/authConfig.js', () => ({ isAuthEnabled: () => true }));
vi.mock('../../featureFlags.js', async (orig) => ({ ...(await orig()), orgKnowledgeEnabled: async () => false }));
vi.mock('../../db/columnCache.js', async (orig) => ({
  ...(await orig()),
  getPrincipalColumns: vi.fn(async () => [{ name: 'displayName' }, { name: 'companyName' }]),
}));
const { default: router } = await import('./read.js');

const CTX = 'dddddddd-0000-4000-8000-000000000002';
const analyst = { email: 'analyst@example.test', permissions: ['data.read'] };
const owner = { email: 'owner@example.test', contextOwner: { contextIds: new Set([CTX]) }, permissions: [] };
let caller = analyst;
const app = mountRouterAs(router, () => caller);
const columns = encodeURIComponent(JSON.stringify(['companyName', 'rel.manager']));

beforeEach(() => {
  caller = analyst;
  query.mockReset();
  queryOne.mockReset();
  queryOne.mockImplementation(async (sql) => (sql.includes('FROM "Contexts"')
    ? { targetType: 'Principal', contextCategory: 'OrganizationalUnit' }
    : { current: 1, overridden: 0 }));
});

describe('GET /contexts/:id/members?columns=', () => {
  it('selects the picked fields and answers them under row.columns', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada', _lc0: 'Contoso', _lc1: 1 }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members?columns=${columns}`);
    expect(res.status).toBe(200);
    const [sql] = query.mock.calls[0];
    expect(sql).toContain('m."companyName" AS "_lc0"');
    expect(sql).toContain('AS "_lc1"');
    expect(res.body.data[0].columns).toEqual({ companyName: 'Contoso', 'rel.manager': 1 });
    expect(res.body.data[0]).not.toHaveProperty('_lc0');
  });

  it('reads no extra columns for a context owner', async () => {
    caller = owner;
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada' }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members?columns=${columns}`);
    expect(res.status).toBe(200);
    expect(query.mock.calls[0][0]).not.toContain('_lc');
    expect(res.body.data[0]).not.toHaveProperty('columns');
  });

  it('answers rows without columns when none are asked', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada' }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members`);
    expect(query.mock.calls[0][0]).not.toContain('_lc');
    expect(res.body.data[0]).not.toHaveProperty('columns');
  });
});

describe('GET /contexts/:id/members?sort=', () => {
  const sqlFor = async (qs) => {
    query.mockResolvedValueOnce({ rows: [] });
    await request(app).get(`/api/contexts/${CTX}/members?${qs}`);
    return query.mock.calls.at(-1)[0];
  };

  it('sorts the whole result set on a shown column before it pages', async () => {
    const sql = await sqlFor('sort=jobTitle&dir=desc&limit=10&offset=20');
    expect(sql).toMatch(/\) page\s+ORDER BY "jobTitle" DESC NULLS LAST, "id" ASC\s+LIMIT 10 OFFSET 20/);
  });

  it('sorts on a field that is not shown by selecting it as an added column', async () => {
    const sql = await sqlFor('sort=companyName&dir=asc');
    expect(sql).toContain('m."companyName" AS "_lc0"');
    expect(sql).toContain('ORDER BY "_lc0" ASC NULLS LAST, "id" ASC');
  });

  it('sorts by name for an unknown key, and for an added column when the caller is a context owner', async () => {
    expect(await sqlFor('sort=notAField&dir=desc')).toContain('ORDER BY "displayName" ASC, "id" ASC');
    caller = owner;
    const sql = await sqlFor('sort=companyName&dir=desc');
    expect(sql).not.toContain('_lc');
    expect(sql).toContain('ORDER BY "displayName" ASC, "id" ASC');
  });

  it('with sub-units, de-duplicates on the id first and still sorts the page by the asked column', async () => {
    const sql = await sqlFor('include=descendants&sort=displayName&dir=desc');
    expect(sql).toMatch(/DISTINCT ON \(m\.id\)[\s\S]*ORDER BY m\.id\s+\) page\s+ORDER BY "displayName" DESC, "id" ASC/);
  });
});

describe('GET /contexts/:id/members — tags', () => {
  it('answers each member\'s tags as pills, read from the tag memberships of that kind', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada', tagString: 't1:VIP:#ff0000|t2:Zeta:#00ff00' }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members`);
    const [sql] = query.mock.calls[0];
    expect(sql).toMatch(/tcm\."memberType" = 'Principal' AND tcm\."memberId" = m\.id\) AS "tagString"/);
    expect(sql).not.toContain('_tagSort');
    expect(res.body.data[0].tags).toEqual([{ id: 't1', name: 'VIP', color: '#ff0000' }, { id: 't2', name: 'Zeta', color: '#00ff00' }]);
    expect(res.body.data[0]).not.toHaveProperty('tagString');
  });

  it('sorts on the tag names, untagged last, and does not answer the sort column', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada', tagString: null, _tagSort: 'VIP' }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members?sort=tags&dir=desc`);
    const [sql] = query.mock.calls[0];
    expect(sql).toMatch(/AS "_tagSort"[\s\S]*\) page\s+ORDER BY "_tagSort" DESC NULLS LAST, "id" ASC/);
    expect(sql).not.toContain('"_lc0"'); // tags are no added column
    expect(res.body.data[0]).not.toHaveProperty('_tagSort');
    expect(res.body.data[0].tags).toEqual([]);
  });

  it('a context owner gets no tags and cannot sort on them', async () => {
    caller = owner;
    query.mockResolvedValueOnce({ rows: [{ id: 'p1', displayName: 'Ada' }] });
    const res = await request(app).get(`/api/contexts/${CTX}/members?sort=tags&dir=desc`);
    const [sql] = query.mock.calls[0];
    expect(sql).not.toContain('tagString');
    expect(sql).not.toContain('_tagSort');
    expect(sql).toContain('ORDER BY "displayName" ASC, "id" ASC');
    expect(res.body.data[0]).not.toHaveProperty('tags');
  });
});
