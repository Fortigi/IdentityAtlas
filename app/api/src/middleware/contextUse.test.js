// middleware/contextUse.js — what counts as "using" a tag or context.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../contexts/activity.js', () => ({
  recordContextUse: vi.fn(async () => 1),
  recordTagUseByName: vi.fn(async () => 1),
}));
const auth = vi.hoisted(() => ({ enabled: false }));
vi.mock('../config/authConfig.js', () => ({ isAuthEnabled: () => auth.enabled }));
import { recordContextUse, recordTagUseByName } from '../contexts/activity.js';
import { contextsUsedBy, isVerifiedCaller, noteContextUse, TAG_FILTER_KEYS } from './contextUse.js';

const TAG = '11111111-1111-1111-1111-111111111111';
const CTX = '22222222-2222-2222-2222-222222222222';
const filters = (o) => JSON.stringify(o);

describe('contextsUsedBy', () => {
  it('reads a tag id from ?tagId, and ignores one that is no uuid', () => {
    expect(contextsUsedBy({ query: { tagId: TAG } })).toEqual({ ids: [TAG], names: [] });
    expect(contextsUsedBy({ query: { tagId: 'nope' } })).toEqual({ ids: [], names: [] });
    expect(contextsUsedBy({ query: { tagId: [TAG] } })).toEqual({ ids: [], names: [] });
  });

  it('reads a tag name from each list page\'s virtual tag column, with that list\'s entity types', () => {
    expect(contextsUsedBy({ query: { filters: filters({ __userTag: 'VIP', department: 'Sales' }) } }).names)
      .toEqual([{ name: 'VIP', entityTypes: ['user'] }]);
    expect(contextsUsedBy({ query: { filters: filters({ __resourceTag: 'Finance' }) } }).names)
      .toEqual([{ name: 'Finance', entityTypes: ['resource', 'group'] }]);
    expect(contextsUsedBy({ query: { filters: filters({ __groupTag: 'Finance' }) } }).names)
      .toEqual([{ name: 'Finance', entityTypes: ['resource', 'group'] }]);
    expect(contextsUsedBy({ query: { filters: filters({ __identityTag: 'Board' }) } }).names)
      .toEqual([{ name: 'Board', entityTypes: ['identity'] }]);
  });

  it('knows exactly the four tag columns', () => {
    expect(Object.keys(TAG_FILTER_KEYS)).toEqual(['__userTag', '__groupTag', '__resourceTag', '__identityTag']);
  });

  it('ignores an empty tag filter, an inherited key, bad JSON and JSON that is no object', () => {
    expect(contextsUsedBy({ query: { filters: filters({ __userTag: '' }) } }).names).toEqual([]);
    expect(contextsUsedBy({ query: { filters: filters({ __userTag: null }) } }).names).toEqual([]);
    expect(contextsUsedBy({ query: { filters: '{not json' } }).names).toEqual([]);
    expect(contextsUsedBy({ query: { filters: '"__userTag"' } }).names).toEqual([]);
    expect(contextsUsedBy({ query: { filters: 'null' } }).names).toEqual([]);
    expect(contextsUsedBy({ query: { filters: '' } }).names).toEqual([]);
  });

  it('reads the contexts a matrix filter in the body names, on both sides', () => {
    const body = { filter: {
      subject: { include: [{ kind: 'context', contextId: TAG }], exclude: [] },
      resource: { include: [{ kind: 'attribute', field: 'x' }], exclude: [{ kind: 'context', contextId: CTX }] },
    } };
    expect(contextsUsedBy({ query: {}, body }).ids).toEqual([TAG, CTX]);
    expect(contextsUsedBy({ query: {}, body: { filter: 'text' } }).ids).toEqual([]);
  });

  it('copes with a request that has neither query nor body', () => {
    expect(contextsUsedBy({})).toEqual({ ids: [], names: [] });
  });
});

describe('noteContextUse', () => {
  const saved = process.env.USE_SQL;
  beforeEach(() => { recordContextUse.mockClear(); recordTagUseByName.mockClear(); process.env.USE_SQL = 'true'; });
  afterEach(() => { auth.enabled = false; if (saved === undefined) delete process.env.USE_SQL; else process.env.USE_SQL = saved; });

  it('with sign-in on, records nothing for a caller authMiddleware did not verify (an unchecked fgc_ pass-through)', () => {
    auth.enabled = true;
    const next = vi.fn();
    noteContextUse({ originalUrl: '/api/ingest/x', query: { tagId: TAG, filters: filters({ __userTag: 'Finance' }) } }, {}, next);
    expect(recordContextUse).not.toHaveBeenCalled();
    expect(recordTagUseByName).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  it('with sign-in on, records use for a signed-in user and for a read API key', () => {
    auth.enabled = true;
    noteContextUse({ user: { email: 'ann@example.com' }, query: { tagId: TAG } }, {}, vi.fn());
    expect(recordContextUse).toHaveBeenLastCalledWith([TAG], 'ann@example.com');
    noteContextUse({ readToken: { id: 7, name: 'pq' }, query: { tagId: CTX } }, {}, vi.fn());
    expect(recordContextUse).toHaveBeenLastCalledWith([CTX], 'unknown');
    expect(recordContextUse).toHaveBeenCalledTimes(2);
  });

  it('records ids and names for the signed-in user and lets the request through', () => {
    const next = vi.fn();
    noteContextUse({ user: { email: 'ann@example.com' }, query: { tagId: TAG, filters: filters({ __userTag: 'VIP' }) } }, {}, next);
    expect(recordContextUse).toHaveBeenCalledWith([TAG], 'ann@example.com');
    expect(recordTagUseByName).toHaveBeenCalledWith('VIP', ['user'], 'ann@example.com');
    expect(next).toHaveBeenCalledWith();
  });

  it('records nothing for a request that filters on no tag or context', () => {
    const next = vi.fn();
    noteContextUse({ query: { filters: filters({ department: 'Sales' }) } }, {}, next);
    expect(recordContextUse).not.toHaveBeenCalled();
    expect(recordTagUseByName).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a database, and still lets the request through', () => {
    process.env.USE_SQL = 'false';
    const next = vi.fn();
    noteContextUse({ query: { tagId: TAG } }, {}, next);
    expect(recordContextUse).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});

describe('isVerifiedCaller', () => {
  afterEach(() => { auth.enabled = false; });
  it('is true for anyone with sign-in off, and only for a user or read key with it on', () => {
    expect(isVerifiedCaller({})).toBe(true);
    auth.enabled = true;
    expect(isVerifiedCaller({})).toBe(false);
    expect(isVerifiedCaller({ user: { upn: 'a' } })).toBe(true);
    expect(isVerifiedCaller({ readToken: { id: 1 } })).toBe(true);
  });
});
