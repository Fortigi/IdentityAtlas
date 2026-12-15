// Resource links of a context — the scoring and the read's contract with the
// database. The SQL runs in contract-tests/contextResourceLinks.contract.test.js.
import { describe, it, expect, vi } from 'vitest';
import {
  wilson, linkStrength, linkLevel, scoreLink, parseLinksQuery, minHolders, loadResourceLinks, resourceLinksSql, sizesSql,
  LINK_LEVELS, DEFAULT_LIMIT, MAX_LIMIT, DEFAULT_MIN_SHARE, MIN_HOLDERS, CANDIDATE_LIMIT, STATEMENT_TIMEOUT, PEOPLE_TARGETS,
} from './resourceLinks.js';

const near = (x, y) => expect(x).toBeCloseTo(y, 3);

describe('wilson — a cautious interval around a share', () => {
  it('known values: 8 of 10, 0 of 10, 10 of 10', () => {
    const [lo, hi] = wilson(8, 10);
    near(lo, 0.4902); near(hi, 0.9433);
    const [lo0, hi0] = wilson(0, 10);
    near(lo0, 0); near(hi0, 0.2775);
    const [lo1, hi1] = wilson(10, 10);
    near(lo1, 0.7225); near(hi1, 1);
  });

  it('narrows as cases accumulate: the same share, more people', () => {
    expect(wilson(3, 3)[0]).toBeLessThan(wilson(30, 30)[0]);
    expect(wilson(30, 30)[0]).toBeLessThan(wilson(300, 300)[0]);
    near(wilson(3, 3)[0], 0.4385);
  });

  it('says nothing about nobody: [0, 1] for no cases, and never leaves [0, 1]', () => {
    expect(wilson(0, 0)).toEqual([0, 1]);
    expect(wilson(5, -1)).toEqual([0, 1]);
    for (const [k, n] of [[0, 1], [1, 1], [1, 1000], [999, 1000]]) {
      const [lo, hi] = wilson(k, n);
      expect(lo).toBeGreaterThanOrEqual(0); expect(hi).toBeLessThanOrEqual(1); expect(lo).toBeLessThanOrEqual(hi);
    }
  });
});

describe('linkStrength', () => {
  it('everyone here and nobody elsewhere is strong — but three of three is not', () => {
    expect(linkStrength({ holders: 142, members: 142, otherHolders: 0, others: 1333 })).toBe(0.971);
    expect(linkStrength({ holders: 3, members: 3, otherHolders: 0, others: 1333 })).toBe(0.436);
    expect(linkLevel(0.971)).toBe('strong');
    expect(linkLevel(0.436)).toBe('moderate');
  });

  it('what everybody holds everywhere is no link at all, however many members hold it', () => {
    expect(linkStrength({ holders: 142, members: 142, otherHolders: 1333, others: 1333 })).toBe(0);
    expect(linkStrength({ holders: 100, members: 142, otherHolders: 1200, others: 1333 })).toBe(0);
    expect(linkLevel(0)).toBe('weak');
  });

  it('the others pull it down: the same members, more holders outside', () => {
    const at = (otherHolders) => linkStrength({ holders: 142, members: 142, otherHolders, others: 1333 });
    expect(at(11)).toBe(0.959);
    expect(at(161)).toBe(0.834);
    expect(at(11)).toBeGreaterThan(at(161));
  });

  it('null when there is nobody to compare with, or nobody in it', () => {
    expect(linkStrength({ holders: 5, members: 5, otherHolders: 0, others: 0 })).toBeNull();
    expect(linkStrength({ holders: 0, members: 0, otherHolders: 3, others: 10 })).toBeNull();
    expect(linkLevel(null)).toBeNull();
    expect(linkLevel(undefined)).toBeNull();
  });

  it('the levels sit exactly on their thresholds', () => {
    expect(LINK_LEVELS).toEqual({ strong: 0.5, moderate: 0.25 });
    expect([0.5, 0.499, 0.25, 0.249].map(linkLevel)).toEqual(['strong', 'moderate', 'moderate', 'weak']);
  });
});

describe('scoreLink', () => {
  const row = { resourceId: 'r1', displayName: 'APP-Zendesk-Agent', resourceType: 'Group', systemName: 'Entra ID', holders: 142, otherHolders: 11 };

  it('shares, lift and strength for one resource', () => {
    expect(scoreLink(row, 142, 1333)).toEqual({
      resourceId: 'r1', displayName: 'APP-Zendesk-Agent', resourceType: 'Group', system: 'Entra ID',
      holders: 142, otherHolders: 11, share: 1, otherShare: 0.008, lift: 121.2, strength: 0.959, level: 'strong',
    });
  });

  it('no lift when nobody else holds it; no comparison at all when nobody else exists', () => {
    expect(scoreLink({ ...row, otherHolders: 0 }, 142, 1333)).toMatchObject({ otherShare: 0, lift: null, level: 'strong' });
    expect(scoreLink({ ...row, otherHolders: 0, systemName: undefined }, 142, 0)).toMatchObject({ otherShare: null, lift: null, strength: null, level: null, system: null });
    expect(scoreLink(row, 0, 10).share).toBe(0);
  });
});

describe('parseLinksQuery and minHolders', () => {
  it('defaults, and clamps what is out of range', () => {
    expect(parseLinksQuery()).toEqual({ limit: DEFAULT_LIMIT, minShare: DEFAULT_MIN_SHARE });
    expect(parseLinksQuery({ limit: '0', minShare: '-1' })).toEqual({ limit: 1, minShare: 0 });
    expect(parseLinksQuery({ limit: '9999', minShare: '7' })).toEqual({ limit: MAX_LIMIT, minShare: 1 });
    expect(parseLinksQuery({ limit: 'x', minShare: 'y' })).toEqual({ limit: 50, minShare: 0.1 });
    expect(parseLinksQuery({ limit: '20', minShare: '0.5' })).toEqual({ limit: 20, minShare: 0.5 });
  });

  it('at least three holders, however small the unit; the share once the unit is large', () => {
    expect(MIN_HOLDERS).toBe(3);
    expect([minHolders(4, 0.1), minHolders(30, 0.1), minHolders(31, 0.1), minHolders(142, 0.1), minHolders(142, 0)]).toEqual([3, 3, 4, 15, 3]);
  });
});

describe('the SQL', () => {
  it('a person holds what their accounts hold and what is assigned to the person; an account only its own', () => {
    const person = resourceLinksSql('Identity');
    expect(person).toContain('"IdentityMembers" im');
    expect(person).toContain('ra."identityId" IN (SELECT id FROM members)');
    const account = resourceLinksSql('Principal');
    expect(account).not.toContain('"IdentityMembers"');
    expect(account).toContain('ra."principalId" IN (SELECT id FROM members)');
    expect(account).toContain(`cm."memberType" = 'Principal'`);
  });

  it('counts effective access only, skips ownership rows, and compares only the candidates', () => {
    const sql = resourceLinksSql('Identity');
    expect(sql).toContain(`ra."assignmentType" IN ('Direct','Indirect')`);
    expect(sql).toContain('ra."deletedAt" IS NULL');
    expect(sql).toMatch(/r\."resourceType" NOT IN \('[A-Za-z]+Ownership'/);
    expect(sql).toContain('ra."resourceId" IN (SELECT "resourceId" FROM candidates)');
    expect(sql).toContain('HAVING count(DISTINCT mh.holder) >= $2');
    expect(sql).toContain('LIMIT $3');
  });

  it('the sizes come from the same members and others, in one row', () => {
    const sql = sizesSql('Identity');
    expect(sql).toContain('(SELECT count(*)::int FROM members) AS members');
    expect(sql).toContain('(SELECT count(*)::int FROM others) AS others');
    expect(sql).toContain('(SELECT id FROM root) AS "rootId"');
    expect(sql).toContain(`cm."memberType" = 'Identity'`);
    expect(sizesSql('Principal')).toContain(`cm."memberType" = 'Principal'`);
  });

  it('refuses a context whose members are not people', () => {
    expect(PEOPLE_TARGETS).toEqual(['Principal', 'Identity']);
    for (const t of ['Resource', 'System', 'constructor']) {
      expect(() => resourceLinksSql(t)).toThrow(/no resource links for a context of/);
      expect(() => sizesSql(t)).toThrow(/no resource links for a context of/);
    }
  });
});

describe('loadResourceLinks', () => {
  const row = (resourceId, holders, otherHolders, over = {}) => ({
    resourceId, displayName: `res ${resourceId}`, resourceType: 'Group', systemName: 'Entra ID', holders, otherHolders, ...over,
  });
  function fakeDb(rows, { members = 142, others = 1333, fail = null } = {}) {
    const client = {
      query: vi.fn(async (sql) => {
        if (fail && sql === resourceLinksSql('Identity')) throw fail;
        if (sql === sizesSql('Identity')) return { rows: [{ members, others, rootId: 'root-1' }] };
        if (sql === resourceLinksSql('Identity')) return { rows };
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    return { client, db: { getPool: async () => ({ connect: async () => client }) } };
  }
  const ctx = { id: 'ctx-1', targetType: 'Identity' };

  it('read-only, under the timeout; strongest first; sizes and the threshold it used', async () => {
    const { client, db } = fakeDb([row('everyone', 142, 1333), row('zendesk', 142, 11), row('dep', 142, 0), row('half', 71, 0)]);
    const out = await loadResourceLinks(db, ctx, {});
    expect(client.query.mock.calls.map(c => c[0]).slice(0, 2)).toEqual(['BEGIN READ ONLY', `SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`]);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
    expect(client.query).toHaveBeenCalledWith(resourceLinksSql('Identity'), ['ctx-1', 15, CANDIDATE_LIMIT + 1]);
    expect(out.links.map(l => [l.resourceId, l.level])).toEqual([['dep', 'strong'], ['zendesk', 'strong'], ['half', 'moderate'], ['everyone', 'weak']]);
    expect(out).toMatchObject({ members: 142, others: 1333, rootId: 'root-1', minShare: 0.1, minHolders: 15, total: 4, truncated: false, candidatesTruncated: false });
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('limit cuts after scoring, and says so; equal strength falls back to the name', async () => {
    const { db } = fakeDb([row('b', 142, 0), row('a', 142, 0), row('weak', 20, 100)]);
    const out = await loadResourceLinks(db, ctx, { limit: '2' });
    expect(out.links.map(l => l.resourceId)).toEqual(['a', 'b']);
    expect(out).toMatchObject({ total: 3, truncated: true });
  });

  it('equal strength: the larger gap between the two shares first, so what everybody holds comes last', async () => {
    // A unit of four among ten: nothing reaches a strength above 0 except "only".
    const { db } = fakeDb([row('everyone', 4, 6), row('mostly', 3, 1), row('three', 3, 0), row('only', 4, 0)], { members: 4, others: 6 });
    const out = await loadResourceLinks(db, ctx, {});
    expect(out.links.map(l => [l.resourceId, l.strength])).toEqual([['only', 0.12], ['three', 0], ['mostly', 0], ['everyone', 0]]);
  });

  it('nobody to compare with: the share alone orders them', async () => {
    const { db } = fakeDb([row('some', 3, 0), row('all', 4, 0)], { members: 4, others: 0 });
    const out = await loadResourceLinks(db, ctx, {});
    expect(out.links.map(l => [l.resourceId, l.strength])).toEqual([['all', null], ['some', null]]);
  });

  it('no candidates: empty, still with both sizes and the root', async () => {
    const { db } = fakeDb([], { members: 2, others: 7 });
    expect(await loadResourceLinks(db, ctx, {})).toEqual({
      members: 2, others: 7, rootId: 'root-1', minShare: 0.1, minHolders: 3, total: 0, links: [], truncated: false, candidatesTruncated: false,
    });
  });

  it('says when the candidate cap bit, and scores no more than the cap', async () => {
    const many = Array.from({ length: CANDIDATE_LIMIT + 1 }, (_, i) => row(`r${String(i).padStart(5, '0')}`, 142, 0));
    const { db } = fakeDb(many);
    const out = await loadResourceLinks(db, ctx, { limit: '200' });
    expect(out).toMatchObject({ candidatesTruncated: true, total: CANDIDATE_LIMIT, truncated: true });
    expect(out.links).toHaveLength(200);
  });

  it('a failed read rolls back, releases the connection and passes the error on', async () => {
    const boom = Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
    const { client, db } = fakeDb([], { fail: boom });
    await expect(loadResourceLinks(db, ctx, {})).rejects.toBe(boom);
    expect(client.query.mock.calls.at(-1)[0]).toBe('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
