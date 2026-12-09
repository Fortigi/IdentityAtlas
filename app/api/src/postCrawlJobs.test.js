// The post-crawl pipeline: which derived-data jobs run after a crawl, in which
// order, and that one failing job does not stop the ones after it.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls = [];
const runSyncedAccounts = vi.fn(async () => { calls.push('synced-accounts'); });
const startAccountLinkingRun = vi.fn(async () => { calls.push('account-linking'); });
const refreshGeneratedContexts = vi.fn(async () => { calls.push('context-plugins'); });
const startRiskScoringRun = vi.fn(async () => { calls.push('risk-scoring'); });

vi.mock('./syncedAccounts/run.js', () => ({ runSyncedAccounts }));
vi.mock('./accountlinking/engine.js', () => ({ startAccountLinkingRun }));
vi.mock('./contexts/plugins/runner.js', () => ({ refreshGeneratedContexts }));
vi.mock('./riskscoring/engine.js', () => ({ startRiskScoringRun }));

const { runPostCrawlJobs } = await import('./postCrawlJobs.js');

beforeEach(() => { calls.length = 0; vi.clearAllMocks(); });

describe('runPostCrawlJobs', () => {
  it('ties synced accounts before account linking, then contexts, then risk scoring', async () => {
    await runPostCrawlJobs('crawl-complete');
    expect(calls).toEqual(['synced-accounts', 'account-linking', 'context-plugins', 'risk-scoring']);
    expect(runSyncedAccounts).toHaveBeenCalledWith('crawl-complete');
    // Linking and scoring stay no-ops on installs that never configured them.
    expect(startAccountLinkingRun).toHaveBeenCalledWith('crawl-complete', { onlyIfConfigured: true, awaitCompletion: true });
    expect(startRiskScoringRun).toHaveBeenCalledWith('crawl-complete', { onlyIfConfigured: true, awaitCompletion: true });
  });

  it('runs the remaining jobs when one fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    runSyncedAccounts.mockImplementationOnce(async () => { calls.push('synced-accounts'); throw new Error('boom'); });
    await runPostCrawlJobs();
    expect(calls).toEqual(['synced-accounts', 'account-linking', 'context-plugins', 'risk-scoring']);
    expect(err).toHaveBeenCalledWith('[post-crawl] job synced-accounts failed:', 'boom');
    err.mockRestore();
  });
});
