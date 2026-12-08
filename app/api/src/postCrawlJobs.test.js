// The post-crawl pipeline: what runs after a crawl, in which order, and that
// one job failing does not take the rest down with it.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./accountlinking/engine.js', () => ({ startAccountLinkingRun: vi.fn() }));
vi.mock('./contexts/plugins/runner.js', () => ({ refreshGeneratedContexts: vi.fn() }));
vi.mock('./riskscoring/engine.js', () => ({ startRiskScoringRun: vi.fn() }));
vi.mock('./routes/matrix/savedFilterHealth.js', () => ({ checkSavedMatrices: vi.fn() }));

const { startAccountLinkingRun } = await import('./accountlinking/engine.js');
const { refreshGeneratedContexts } = await import('./contexts/plugins/runner.js');
const { startRiskScoringRun } = await import('./riskscoring/engine.js');
const { checkSavedMatrices } = await import('./routes/matrix/savedFilterHealth.js');
const { runPostCrawlJobs } = await import('./postCrawlJobs.js');

const jobs = {
  'account-linking': startAccountLinkingRun,
  'context-plugins': refreshGeneratedContexts,
  'risk-scoring': startRiskScoringRun,
  'saved-matrix-health': checkSavedMatrices,
};
let order;

beforeEach(() => {
  order = [];
  for (const [id, job] of Object.entries(jobs)) {
    job.mockReset();
    job.mockImplementation(async () => { order.push(id); });
  }
});

describe('runPostCrawlJobs', () => {
  it('runs the jobs in order, the saved-matrix check after the contexts it depends on', async () => {
    await runPostCrawlJobs('crawl-complete');
    expect(order).toEqual(['account-linking', 'context-plugins', 'risk-scoring', 'saved-matrix-health']);
  });

  it('waits for each job before starting the next', async () => {
    let releaseContexts;
    refreshGeneratedContexts.mockImplementation(() => new Promise((resolve) => {
      releaseContexts = () => { order.push('context-plugins'); resolve(); };
    }));
    const run = runPostCrawlJobs('crawl-complete');
    await vi.waitFor(() => expect(refreshGeneratedContexts).toHaveBeenCalled());
    // Contexts are still rebuilding: nothing behind them may have started.
    expect(checkSavedMatrices).not.toHaveBeenCalled();
    expect(startRiskScoringRun).not.toHaveBeenCalled();
    releaseContexts();
    await run;
    expect(order).toEqual(['account-linking', 'context-plugins', 'risk-scoring', 'saved-matrix-health']);
  });

  it('hands the trigger to the jobs that record who started them, and asks them to finish first', async () => {
    await runPostCrawlJobs('job-42');
    expect(startAccountLinkingRun).toHaveBeenCalledWith('job-42', { onlyIfConfigured: true, awaitCompletion: true });
    expect(refreshGeneratedContexts).toHaveBeenCalledWith('job-42', { awaitCompletion: true });
    expect(startRiskScoringRun).toHaveBeenCalledWith('job-42', { onlyIfConfigured: true, awaitCompletion: true });
    // The check takes no arguments: none means "every saved matrix".
    expect(checkSavedMatrices).toHaveBeenCalledWith();
  });

  it('carries on past a job that fails, and logs which one it was', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    refreshGeneratedContexts.mockRejectedValue(new Error('plugin crashed'));
    await expect(runPostCrawlJobs()).resolves.toBeUndefined();
    expect(order).toEqual(['account-linking', 'risk-scoring', 'saved-matrix-health']);
    expect(errorLog).toHaveBeenCalledWith('[post-crawl] job context-plugins failed:', 'plugin crashed');
    expect(startAccountLinkingRun).toHaveBeenCalledWith('crawl-complete', expect.anything());
    errorLog.mockRestore();
  });
});
