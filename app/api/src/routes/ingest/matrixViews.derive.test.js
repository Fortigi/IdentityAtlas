import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/connection.js');
vi.mock('../../ingest/groupGrantExpansion.js', () => ({ expandGroupHeldGrants: vi.fn() }));
import { query } from '../../db/connection.js';
import { expandGroupHeldGrants } from '../../ingest/groupGrantExpansion.js';

const { deriveGroupHeldGrants, refreshAfterIngest } = await import('./matrixViews.js');

beforeEach(() => {
  vi.clearAllMocks();
  query.mockReset();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

describe('deriveGroupHeldGrants — the post-ingest step (#1785)', () => {
  it('reports what changed', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expandGroupHeldGrants.mockResolvedValue({ status: 'ok', desired: 9, inserted: 3, updated: 1, deleted: 2, maxRows: 100 });
    await expect(deriveGroupHeldGrants()).resolves.toMatchObject({ status: 'ok', desired: 9 });
    expect(log).toHaveBeenCalledWith('Group-grant expansion: 9 derived rows (+3 ~1 -2)');
    log.mockRestore();
  });

  it('warns, naming the setting, when the cap stopped it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expandGroupHeldGrants.mockResolvedValue({ status: 'capped', desired: 500, maxRows: 100 });
    await expect(deriveGroupHeldGrants()).resolves.toMatchObject({ status: 'capped' });
    expect(warn.mock.calls[0][0]).toContain('500 rows would exceed the cap of 100 (GROUP_GRANT_EXPANSION_MAX_ROWS)');
    warn.mockRestore();
  });

  it('never fails the refresh: an error is logged and null returned', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expandGroupHeldGrants.mockRejectedValue(new Error('lock timeout'));
    await expect(deriveGroupHeldGrants()).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith('Group-grant expansion failed (non-fatal):', 'lock timeout');
    warn.mockRestore();
  });

  it('runs before the matrix views are rebuilt, so the rebuild already shows the derived rows', async () => {
    const order = [];
    expandGroupHeldGrants.mockImplementation(async () => { order.push('derive'); return { status: 'ok', desired: 0, inserted: 0, updated: 0, deleted: 0 }; });
    query.mockImplementation(async (sql) => {
      if (/REFRESH MATERIALIZED VIEW|pg_matviews/.test(sql)) order.push('views');
      return { rows: [], rowCount: 0 };
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await refreshAfterIngest().catch(() => {});
    expect(order[0]).toBe('derive');
    expect(order).toContain('views');
  });
});
