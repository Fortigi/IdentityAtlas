// Unit tests for contexts/contextLinks.js: the scoring of one context, the ranking
// with the best context per tree, the SQL's shape and the read around it. The SQL
// itself runs against PostgreSQL in contract-tests/contextResourceLinks.contract.test.js.

import { describe, it, expect, vi } from 'vitest';
import {
  CONTEXT_CANDIDATE_LIMIT, CONTEXT_LINKS_SQL, HOLDER_COUNTS_SQL, scoreContextLink, rankContextLinks, loadContextLinks,
} from './contextLinks.js';
import { MIN_HOLDERS, STATEMENT_TIMEOUT } from './resourceLinks.js';

const row = (contextId, holders, members, over = {}) => ({
  contextId, displayName: `ctx ${contextId}`, contextType: 'Department', targetType: 'Identity',
  rootId: 'root-1', rootName: 'Company', depth: 1, holders, members, treeHolders: 49, treeMembers: 1475, ...over,
});
const TOTALS = { persons: 49, accounts: 60 };

describe('scoreContextLink', () => {
  it('the context against the rest of its tree, and its share of all holders', () => {
    expect(scoreContextLink(row('support', 49, 142), TOTALS)).toEqual({
      contextId: 'support', displayName: 'ctx support', contextType: 'Department', targetType: 'Identity',
      tree: { id: 'root-1', displayName: 'Company' }, depth: 1, members: 142, others: 1333,
      holders: 49, otherHolders: 0, share: 0.345, otherShare: 0, lift: null, strength: 0.269, level: 'moderate',
      coverage: 1,
    });
  });

  it('holders elsewhere in the tree are the others\' holders', () => {
    const l = scoreContextLink(row('team', 6, 11), TOTALS);
    expect(l).toMatchObject({ members: 11, others: 1464, holders: 6, otherHolders: 43, share: 0.545, otherShare: 0.029, lift: 18.6, coverage: 0.122 });
  });

  it('a root has nobody to compare with: shares, no strength', () => {
    const l = scoreContextLink(row('root-1', 49, 1475, { depth: 0 }), TOTALS);
    expect(l).toMatchObject({ others: 0, otherHolders: 0, share: 0.033, otherShare: null, lift: null, strength: null, level: null, coverage: 1 });
  });

  it('a context of accounts is measured against the accounts that hold it', () => {
    expect(scoreContextLink(row('ou', 30, 40, { targetType: 'Principal' }), TOTALS).coverage).toBe(0.5);
    expect(scoreContextLink(row('ou', 30, 40, { targetType: 'Principal' }), { persons: 49, accounts: 0 }).coverage).toBe(0);
  });

  it('never a negative count when the tree figures lag behind the context\'s', () => {
    expect(scoreContextLink(row('odd', 5, 9, { treeHolders: 4, treeMembers: 8 }), TOTALS)).toMatchObject({ others: 0, otherHolders: 0, strength: null });
  });
});

describe('rankContextLinks', () => {
  const link = (contextId, strength, o = {}) => ({
    contextId, displayName: contextId, strength, share: 0.5, otherShare: 0.1, members: 10, tree: { id: 't1' }, ...o,
  });

  it('strongest first, and the strongest of each tree is its best', () => {
    const out = rankContextLinks([
      link('dept', 0.3), link('team', 0.6), link('project', 0.4, { tree: { id: 't2' } }), link('root', null),
    ]);
    expect(out.map(l => [l.contextId, l.bestInTree])).toEqual([['team', true], ['project', true], ['dept', false], ['root', false]]);
  });

  it('equal strength: the larger gap first, then the smaller context, then the name', () => {
    const out = rankContextLinks([
      link('big', 0.2, { members: 200 }), link('small', 0.2, { members: 20 }), link('gap', 0.2, { share: 0.9, members: 500 }),
      link('b', 0.2, { members: 20 }), link('a', 0.2, { members: 20, contextId: 'z', displayName: 'a' }), link('a2', 0.2, { members: 20, contextId: 'y', displayName: 'a' }),
    ]);
    expect(out.map(l => l.contextId)).toEqual(['gap', 'y', 'z', 'b', 'small', 'big']);
    expect(out.filter(l => l.bestInTree).map(l => l.contextId)).toEqual(['gap']);
  });

  it('a tree where nothing scores above 0 has no best, and the input is left alone', () => {
    const input = [link('zero', 0), link('none', null)];
    const out = rankContextLinks(input);
    expect(out.map(l => l.bestInTree)).toEqual([false, false]);
    expect(input[0]).not.toHaveProperty('bestInTree');
  });
});

describe('the SQL', () => {
  it('holders are accounts and the persons behind them, by live effective access', () => {
    for (const sql of [CONTEXT_LINKS_SQL, HOLDER_COUNTS_SQL]) {
      expect(sql).toContain(`ra."assignmentType" IN ('Direct','Indirect')`);
      expect(sql).toContain('ra."deletedAt" IS NULL');
      expect(sql).toContain('"IdentityMembers" im');
      expect(sql).toContain('ra."identityId" IS NOT NULL');
      expect(sql).toContain('ra."principalId" IS NOT NULL');
    }
    expect(HOLDER_COUNTS_SQL).toContain(`FILTER (WHERE kind = 'Identity')::int AS persons`);
    expect(HOLDER_COUNTS_SQL).toContain(`FILTER (WHERE kind = 'Principal')::int AS accounts`);
  });

  it('a holder counts in a context of their own kind and in everything above it; only contexts of people are scored', () => {
    expect(CONTEXT_LINKS_SQL).toContain('cm."memberType" = h.kind');
    expect(CONTEXT_LINKS_SQL).toContain('c."targetType" = h.kind');
    expect(CONTEXT_LINKS_SQL).toContain(`c."targetType" IN ('Principal', 'Identity')`);
    expect(CONTEXT_LINKS_SQL).toContain('WHERE h.holders >= $2');
    expect(CONTEXT_LINKS_SQL).toContain('LIMIT $3');
    expect(CONTEXT_LINKS_SQL).toContain('cm."memberType" = t."targetType"');
  });
});

describe('loadContextLinks', () => {
  function fakeDb(rows, { holders = TOTALS, fail = null } = {}) {
    const client = {
      query: vi.fn(async (sql) => {
        if (sql === HOLDER_COUNTS_SQL) return { rows: [holders] };
        if (sql === CONTEXT_LINKS_SQL) { if (fail) throw fail; return { rows }; }
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    return { client, db: { getPool: async () => ({ connect: async () => client }) } };
  }

  it('read-only, under the timeout; ranked, with the holder counts and the threshold it used', async () => {
    const { client, db } = fakeDb([row('root-1', 49, 1475, { depth: 0 }), row('finance', 49, 385), row('support', 49, 142, { depth: 2 })]);
    const out = await loadContextLinks(db, 'res-1', {});
    expect(client.query.mock.calls.map(c => c[0]).slice(0, 2)).toEqual(['BEGIN READ ONLY', `SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`]);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
    expect(client.query).toHaveBeenCalledWith(HOLDER_COUNTS_SQL, ['res-1']);
    expect(client.query).toHaveBeenCalledWith(CONTEXT_LINKS_SQL, ['res-1', MIN_HOLDERS, CONTEXT_CANDIDATE_LIMIT + 1]);
    // The root holds 3% of its members: under the default minShare, so it is left out.
    expect(out.links.map(l => [l.contextId, l.level, l.bestInTree])).toEqual([['support', 'moderate', true], ['finance', 'weak', false]]);
    expect(out).toMatchObject({ holders: { persons: 49, accounts: 60 }, minShare: 0.1, minHolders: 3, total: 2, truncated: false, candidatesTruncated: false });
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('?minShare decides which contexts count, exactly on the threshold included; ?limit cuts after ranking', async () => {
    const rows = [row('half', 5, 10), row('tenth', 3, 30), row('less', 3, 31)];
    const { db } = fakeDb(rows);
    expect((await loadContextLinks(db, 'res-1', {})).links.map(l => l.contextId).sort()).toEqual(['half', 'tenth']);
    expect((await loadContextLinks(db, 'res-1', { minShare: '0' })).total).toBe(3);
    const cut = await loadContextLinks(db, 'res-1', { minShare: '0', limit: '1' });
    expect(cut).toMatchObject({ total: 3, truncated: true });
    expect(cut.links.map(l => l.contextId)).toEqual(['half']);
  });

  it('a resource nobody holds: empty', async () => {
    const { db } = fakeDb([], { holders: { persons: 0, accounts: 0 } });
    expect(await loadContextLinks(db, 'res-1', {})).toEqual({
      holders: { persons: 0, accounts: 0 }, minShare: 0.1, minHolders: 3, total: 0, links: [], truncated: false, candidatesTruncated: false,
    });
  });

  it('says when the candidate cap bit, and scores no more than the cap', async () => {
    const many = Array.from({ length: CONTEXT_CANDIDATE_LIMIT + 1 }, (_, i) => row(`c${String(i).padStart(4, '0')}`, 5, 10));
    const { db } = fakeDb(many);
    const out = await loadContextLinks(db, 'res-1', { limit: '200' });
    expect(out).toMatchObject({ candidatesTruncated: true, total: CONTEXT_CANDIDATE_LIMIT, truncated: true });
    expect(out.links).toHaveLength(200);
  });

  it('a failed read rolls back, releases the connection and passes the error on', async () => {
    const boom = Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
    const { client, db } = fakeDb([], { fail: boom });
    await expect(loadContextLinks(db, 'res-1', {})).rejects.toBe(boom);
    expect(client.query.mock.calls.at(-1)[0]).toBe('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
