// Unit tests for reapStaleJobs() in bootstrap.js: the start-up clean-up that
// fails jobs left over from before this process started. index.js runs it
// before the schema gate opens (#1918); index.test.js checks that order.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

async function loadBootstrap(query) {
  vi.resetModules();
  vi.doMock('./db/connection.js', () => ({ query, queryOne: vi.fn(async () => null) }));
  // Keep the import cheap: these are only needed by bootstrapWorker().
  vi.doMock('./db/migrate.js', () => ({ runMigrations: vi.fn() }));
  vi.doMock('./secrets/vault.js', () => ({ selfTest: vi.fn(() => true) }));
  vi.doMock('./scheduler.js', () => ({ startScheduler: vi.fn() }));
  vi.doMock('./contexts/seedAlgorithms.js', () => ({ seedContextAlgorithms: vi.fn() }));
  vi.doMock('./secrets/migrateCrawlerSecrets.js', () => ({ migrateCrawlerSecretsToVault: vi.fn() }));
  return import('./bootstrap.js');
}

describe('reapStaleJobs', () => {
  let prevUseSql;
  beforeEach(() => { prevUseSql = process.env.USE_SQL; process.env.USE_SQL = 'true'; });
  afterEach(() => {
    if (prevUseSql === undefined) delete process.env.USE_SQL; else process.env.USE_SQL = prevUseSql;
    vi.restoreAllMocks();
  });

  it('fails every queued and running job, and only those, with the restart message', async () => {
    const query = vi.fn(async () => ({ rowCount: 3 }));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { reapStaleJobs } = await loadBootstrap(query);

    expect(await reapStaleJobs()).toBe(3);

    expect(query).toHaveBeenCalledTimes(1);
    const sql = query.mock.calls[0][0].replace(/\s+/g, ' ');
    expect(sql).toContain(`UPDATE "CrawlerJobs" SET status = 'failed'`);
    expect(sql).toContain(`WHERE status IN ('running', 'queued')`);
    expect(sql).toContain('Marked as failed by bootstrap — container restarted while job was running');
    expect(log).toHaveBeenCalledWith('Reaped 3 stale job(s) left over from before this start');
  });

  it('says nothing when there was nothing to reap', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { reapStaleJobs } = await loadBootstrap(vi.fn(async () => ({ rowCount: 0 })));
    expect(await reapStaleJobs()).toBe(0);
    expect(log).not.toHaveBeenCalled();
  });

  it('does not throw when the update fails, so the schema gate can still open', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { reapStaleJobs } = await loadBootstrap(vi.fn(async () => { throw new Error('relation "CrawlerJobs" does not exist'); }));
    await expect(reapStaleJobs()).resolves.toBe(0);
    expect(warn).toHaveBeenCalledWith('Stale-job reap skipped:', 'relation "CrawlerJobs" does not exist');
  });

  it('does nothing outside SQL mode', async () => {
    process.env.USE_SQL = 'false';
    const query = vi.fn();
    const { reapStaleJobs } = await loadBootstrap(query);
    expect(await reapStaleJobs()).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });
});
