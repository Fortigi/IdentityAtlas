import { describe, it, expect, vi, beforeEach } from 'vitest';

const deriveSyncedAccounts = vi.fn();
const attachSyncedAccounts = vi.fn();
const deriveIdentityManagers = vi.fn(async () => ({ derived: 0, cleared: 0 }));
vi.mock('./derive.js', () => ({ deriveSyncedAccounts, attachSyncedAccounts }));
vi.mock('../ingest/identityManagers.js', () => ({ deriveIdentityManagers }));
vi.mock('../db/connection.js', () => ({ query: vi.fn() }));

const { runSyncedAccounts } = await import('./run.js');
const runner = { query: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  deriveSyncedAccounts.mockResolvedValue({ pairs: 5, added: 2, changed: 0, removed: 1 });
});

describe('runSyncedAccounts', () => {
  it('derives the pairs, then attaches, and returns both results', async () => {
    attachSyncedAccounts.mockResolvedValue({ attached: 0, identities: 0 });
    const out = await runSyncedAccounts('test', runner);
    expect(out).toEqual({ pairs: 5, added: 2, changed: 0, removed: 1, attached: 0, identities: 0 });
    expect(deriveSyncedAccounts).toHaveBeenCalledWith(runner);
    expect(attachSyncedAccounts).toHaveBeenCalledWith(runner);
    expect(deriveSyncedAccounts.mock.invocationCallOrder[0]).toBeLessThan(attachSyncedAccounts.mock.invocationCallOrder[0]);
  });

  it('refreshes person-level managers only when an account joined a person', async () => {
    attachSyncedAccounts.mockResolvedValue({ attached: 0, identities: 0 });
    await runSyncedAccounts('test', runner);
    expect(deriveIdentityManagers).not.toHaveBeenCalled();

    attachSyncedAccounts.mockResolvedValue({ attached: 3, identities: 2 });
    await runSyncedAccounts('test', runner);
    expect(deriveIdentityManagers).toHaveBeenCalledWith(runner);
  });
});
