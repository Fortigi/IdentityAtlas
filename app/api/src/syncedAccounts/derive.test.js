// Unit tests for the synced-accounts statements: what each function returns from
// the row it gets, and the rules written into the SQL. That the statements pick
// the right pairs is checked against PostgreSQL in
// contract-tests/syncedAccounts.contract.test.js.
import { describe, it, expect, vi } from 'vitest';
import {
  deriveSyncedAccounts, attachSyncedAccounts, DERIVE_SYNCED_ACCOUNTS_SQL, ATTACH_SYNCED_ACCOUNTS_SQL, DERIVED_BY,
} from './derive.js';

const runnerReturning = (row) => ({ query: vi.fn(async () => ({ rows: row ? [row] : [] })) });

describe('deriveSyncedAccounts', () => {
  it('reports the counts of the statement it runs', async () => {
    const runner = runnerReturning({ pairs: 7, added: 3, changed: 1, removed: 2 });
    expect(await deriveSyncedAccounts(runner)).toEqual({ pairs: 7, added: 3, changed: 1, removed: 2 });
    expect(runner.query).toHaveBeenCalledWith(DERIVE_SYNCED_ACCOUNTS_SQL);
  });

  it('reports zeros when the statement returns nothing', async () => {
    expect(await deriveSyncedAccounts(runnerReturning(null))).toEqual({ pairs: 0, added: 0, changed: 0, removed: 0 });
  });
});

describe('attachSyncedAccounts', () => {
  it('reports the accounts attached and the persons that got one', async () => {
    const runner = runnerReturning({ attached: 4, identities: 3 });
    expect(await attachSyncedAccounts(runner)).toEqual({ attached: 4, identities: 3 });
    expect(runner.query).toHaveBeenCalledWith(ATTACH_SYNCED_ACCOUNTS_SQL);
  });

  it('reports zeros when the statement returns nothing', async () => {
    expect(await attachSyncedAccounts({ query: vi.fn(async () => undefined) })).toEqual({ attached: 0, identities: 0 });
  });
});

describe('the rules in the statements', () => {
  it('matches on the exact anchors only, the source anchor before the SID', () => {
    expect(DERIVE_SYNCED_ACCOUNTS_SQL).toContain(`s."extendedAttributes"->>'sourceAnchor' = c.anchor`);
    expect(DERIVE_SYNCED_ACCOUNTS_SQL).toContain(`s."extendedAttributes"->>'objectSid' = c.sid`);
    expect(DERIVE_SYNCED_ACCOUNTS_SQL).toMatch(/'sourceAnchor' AS "matchedOn", 1 AS prio/);
    expect(DERIVE_SYNCED_ACCOUNTS_SQL).toMatch(/'objectSid', 2/);
    expect(DERIVE_SYNCED_ACCOUNTS_SQL).not.toMatch(/displayName|email|employeeId/);
  });

  it('removes and rewrites only the rows it derived itself', () => {
    expect(DERIVED_BY).toBe('synced-accounts');
    expect(DERIVE_SYNCED_ACCOUNTS_SQL).toMatch(/DELETE FROM "PrincipalRelationships"[\s\S]*->>'derivedBy' = 'synced-accounts'/);
    expect(DERIVE_SYNCED_ACCOUNTS_SQL).toMatch(/DO UPDATE[\s\S]*WHERE "PrincipalRelationships"."extendedAttributes"->>'derivedBy' = 'synced-accounts'/);
  });

  it('never re-attaches an account an analyst rejected, and never moves a linked one', () => {
    expect(ATTACH_SYNCED_ACCOUNTS_SQL).toContain(`NOT EXISTS (SELECT 1 FROM "IdentityMembers" x WHERE x."principalId" = pa.account)`);
    expect(ATTACH_SYNCED_ACCOUNTS_SQL).toContain(`m."analystOverride" IS DISTINCT FROM 'rejected'`);
    expect(ATTACH_SYNCED_ACCOUNTS_SQL).toContain(`to_jsonb('syncedAccount'::text), 100`);
  });
});
