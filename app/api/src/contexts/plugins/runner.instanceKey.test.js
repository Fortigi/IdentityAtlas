// Unit tests for which tree a plugin run targets (resolveInstanceKey) and for a
// refresh that leaves an unchanged tree alone (runner.js).
//
// The bug these guard: Account Linking fires orphaned-accounts with no
// instanceKey after every run. The runner minted a fresh key each time, so each
// run built one more full tree, and the refresh after every crawl re-ran all of
// them; the copies and their _history rows filled a demo stack's disk.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/connection.js');
const { query, queryOne } = await import('../../db/connection.js');

const PLUGIN = { name: 'orphaned-accounts', targetType: 'Principal', parametersSchema: {}, run: vi.fn() };
vi.mock('./registry.js', () => ({ getPlugin: () => PLUGIN }));

const { resolveInstanceKey, enqueueRun } = await import('./runner.js');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const keyLookups = () => queryOne.mock.calls.filter(([sql]) => /SELECT COALESCE\("sourceInstanceKey"/.test(sql));

beforeEach(() => {
  query.mockReset().mockResolvedValue({ rows: [], rowCount: 0 });
  queryOne.mockReset();
  delete PLUGIN.singleton;
  PLUGIN.run.mockReset().mockResolvedValue({ contexts: [], members: [] });
});

describe('resolveInstanceKey', () => {
  it('uses the key the caller names, trimmed, without looking anything up', async () => {
    PLUGIN.singleton = true;
    expect(await resolveInstanceKey(PLUGIN, 'algo-1', null, { instanceKey: '  mine ' })).toBe('mine');
    expect(queryOne).not.toHaveBeenCalled();
  });

  it('gives a singleton plugin its existing tree when the caller names none', async () => {
    PLUGIN.singleton = true;
    queryOne.mockResolvedValue({ ikey: 'existing-key' });
    expect(await resolveInstanceKey(PLUGIN, 'algo-1', 7, {})).toBe('existing-key');
    // Newest tree of this algorithm on this scope.
    const [[sql, params]] = keyLookups();
    expect(params).toEqual(['algo-1', 7]);
    expect(sql).toMatch(/ORDER BY "createdAt" DESC/);
    expect(sql).toMatch(/\$2::int IS NULL OR "scopeSystemId" = \$2/);
  });

  it('keeps a singleton on a legacy tree with no key (empty key) rather than minting one', async () => {
    PLUGIN.singleton = true;
    queryOne.mockResolvedValue({ ikey: '' });
    expect(await resolveInstanceKey(PLUGIN, 'algo-1', null, { instanceKey: '   ' })).toBe('');
  });

  it('mints a key for a singleton that has no tree yet', async () => {
    PLUGIN.singleton = true;
    queryOne.mockResolvedValue(null);
    expect(await resolveInstanceKey(PLUGIN, 'algo-1', null, {})).toMatch(UUID_RE);
  });

  it('mints a fresh key per run for a plugin that is not a singleton, without looking up', async () => {
    const a = await resolveInstanceKey(PLUGIN, 'algo-1', null, {});
    const b = await resolveInstanceKey(PLUGIN, 'algo-1', null, {});
    expect(a).toMatch(UUID_RE);
    expect(b).toMatch(UUID_RE);
    expect(a).not.toBe(b);
    expect(keyLookups()).toHaveLength(0);
  });
});

describe('enqueueRun — a singleton run with no key refreshes the existing tree', () => {
  it('reconciles against the existing key on every run, so no second tree appears', async () => {
    PLUGIN.singleton = true;
    queryOne.mockImplementation(async (sql) => (
      /FROM "ContextAlgorithms"/.test(sql) ? { id: 'algo-1' } : { ikey: 'existing-key' }
    ));

    await enqueueRun('orphaned-accounts', {}, 'account-linking', { awaitCompletion: true });
    await enqueueRun('orphaned-accounts', {}, 'account-linking', { awaitCompletion: true });

    // Both runs load the existing tree under that one key.
    const loads = query.mock.calls.filter(([sql]) => /COALESCE\("sourceInstanceKey", ''\) = \$3/.test(sql));
    expect(loads.map(([, p]) => p[2])).toEqual(['existing-key', 'existing-key']);
  });
});

describe('reconcile — an unchanged tree keeps its parents', () => {
  // The tree exists: P (root) and C under P.
  function wireExisting() {
    queryOne.mockImplementation(async (sql) => (/FROM "ContextAlgorithms"/.test(sql) ? { id: 'algo-1' } : null));
    query.mockImplementation(async (sql) => {
      if (/SELECT id, "externalId", "userReparented"/.test(sql)) {
        return { rows: [{ id: 'id-P', externalId: 'P', userReparented: false }, { id: 'id-C', externalId: 'C', userReparented: false }] };
      }
      return { rows: [], rowCount: 0 };
    });
    PLUGIN.run.mockResolvedValue({
      contexts: [{ externalId: 'P', displayName: 'Parent' }, { externalId: 'C', parentExternalId: 'P', displayName: 'Child' }],
      members: [],
    });
  }

  it('hands each node its intended parent, so the update clears only a parent that changes', async () => {
    wireExisting();
    await enqueueRun('orphaned-accounts', { instanceKey: 'k' }, 'test', { awaitCompletion: true });

    const updates = query.mock.calls.filter(([sql]) => /UPDATE "Contexts"\s+SET "displayName"/.test(sql));
    expect(updates.map(([, p]) => [p[0], p[7]])).toEqual([['id-P', null], ['id-C', 'id-P']]);
    expect(updates[0][0]).toMatch(/"userReparented" OR "parentContextId" IS NOT DISTINCT FROM \$8::uuid\s+THEN "parentContextId" ELSE NULL END/);
  });

  it('links a parent only where it differs, so a refresh rewrites no unchanged row', async () => {
    wireExisting();
    await enqueueRun('orphaned-accounts', { instanceKey: 'k' }, 'test', { awaitCompletion: true });

    const links = query.mock.calls.filter(([sql]) => /SET "parentContextId" = \$2 WHERE id = \$1/.test(sql));
    expect(links).toHaveLength(1);
    expect(links[0][1]).toEqual(['id-C', 'id-P']);
    expect(links[0][0]).toMatch(/AND "parentContextId" IS DISTINCT FROM \$2/);
  });
});
