// Unit tests for ingest/engine.js scopedDelete — the full-sync reconcile.
// No real DB: we pass a fake client that records the SQL it's asked to run.
//
// Soft-delete tables (Principals, Resources, ResourceAssignments) reconcile by
// stamping deletedAt via UPDATE; every other table still hard-deletes. The
// reconcile statement — DELETE or UPDATE — carries the same WHERE clauses either
// way, so these tests assert against `reconcileSql`.

import { describe, it, expect } from 'vitest';
import { scopedDelete, scopeLiveCount, reconcileBounds, reconcileAllowed, buildUpdateSet } from './engine.js';

// A fake pg client. Records every query() call and returns an empty result.
// The CREATE INDEX / ANALYZE preamble and the reconcile statement flow through here.
function fakeClient() {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return { rowCount: 0, rows: [] };
    },
    // The reconcile is the only DELETE or UPDATE statement (soft-delete tables
    // UPDATE … SET deletedAt; others DELETE).
    get reconcileSql() {
      return calls.map(c => c.sql).find(s => /^\s*(DELETE|UPDATE)\b/.test(s)) || '';
    },
  };
}

// ── scopedDelete — scopeDeleteFilter cross-contamination prevention (T7.5, T7.6)

describe('scopedDelete — scopeDeleteFilter cross-contamination prevention', () => {
  const raCols = new Set(['resourceId', 'principalId', 'identityId', 'assignmentType', 'systemId', 'deletedAt']);

  it('appends the filter so identity full-sync only deletes identity rows (T7.5)', async () => {
    const client = fakeClient();
    await scopedDelete(
      client, 'ResourceAssignments', ['resourceId', 'identityId', 'assignmentType'],
      '_tmp_ingest_abc', 7, {}, 'systemId', raCols,
      '"identityId" IS NOT NULL'
    );
    expect(client.reconcileSql).toContain('"identityId" IS NOT NULL');
    // Must NOT accidentally scope-delete principal rows
    expect(client.reconcileSql).not.toContain('"principalId" IS NOT NULL');
    // ResourceAssignments is a soft-delete table → stamp deletedAt, don't remove.
    expect(client.reconcileSql).toMatch(/UPDATE "ResourceAssignments"/);
    expect(client.reconcileSql).toContain('"deletedAt"');
  });

  it('appends the filter so principal full-sync only deletes principal rows (T7.6)', async () => {
    const client = fakeClient();
    await scopedDelete(
      client, 'ResourceAssignments', ['resourceId', 'principalId', 'assignmentType'],
      '_tmp_ingest_abc', 7, {}, 'systemId', raCols,
      '"principalId" IS NOT NULL'
    );
    expect(client.reconcileSql).toContain('"principalId" IS NOT NULL');
    expect(client.reconcileSql).not.toContain('"identityId" IS NOT NULL');
  });

  it('soft-deletes (not hard-deletes) a soft-delete table on full-sync reconcile', async () => {
    const client = fakeClient();
    const resCols = new Set(['id', 'systemId', 'displayName', 'deletedAt']);
    await scopedDelete(
      client, 'Resources', ['id'], '_tmp_ingest_def', 7, {}, 'systemId', resCols, null
    );
    const sql = client.reconcileSql;
    expect(sql).toContain('UPDATE "Resources"');
    expect(sql).toContain('SET "deletedAt"');
    expect(sql).toContain('NOT EXISTS');
    expect(sql).not.toContain('identityId');
  });
});

// ── scopedDelete — soft vs hard delete + account-linking / analyst preservation ──

describe('scopedDelete — soft vs hard delete + link preservation', () => {
  it('hard-deletes a non-soft-delete table, excluding scored/analyst-owned rows (IdentityMembers)', async () => {
    const client = fakeClient();
    const cols = new Set(['identityId', 'principalId', 'systemId', 'linkConfidence', 'analystOverride']);

    await scopedDelete(
      client,
      'IdentityMembers',
      ['identityId', 'principalId'],
      '_tmp_ingest_abc',
      7,            // systemId
      {},           // scope
      'systemId',
      cols
    );

    const sql = client.reconcileSql;
    // IdentityMembers is NOT a soft-delete table → real DELETE.
    expect(sql).toContain('DELETE FROM "IdentityMembers"');
    // The crawler reconcile must skip links that carry a confidence score
    // (account linking) or an analyst decision — otherwise a full crawl wipes them.
    expect(sql).toContain('"linkConfidence" IS NULL');
    expect(sql).toContain('"analystOverride" IS NULL');
  });

  it('does not add the preservation clauses for tables without those columns', async () => {
    const client = fakeClient();
    const cols = new Set(['id', 'systemId', 'displayName', 'deletedAt']); // e.g. Resources

    await scopedDelete(
      client,
      'Resources',
      ['id'],
      '_tmp_ingest_def',
      7,
      {},
      'systemId',
      cols
    );

    const sql = client.reconcileSql;
    expect(sql).not.toContain('linkConfidence');
    expect(sql).not.toContain('analystOverride');
    // Resources is a soft-delete table → it stamps deletedAt via the scoped,
    // NOT-EXISTS reconcile rather than deleting.
    expect(sql).toContain('UPDATE "Resources"');
    expect(sql).toContain('NOT EXISTS');
  });
});

// ── scopedDelete — never an unbounded reconcile (SEC-2026-09 C-01 / H-04) ────
//
// A full sync reconciles the target against the batch. Without a system, scope
// or ownership predicate that means the WHOLE table — for Systems, every other
// system and (through ON DELETE CASCADE) all of its data.

describe('reconcileBounds / reconcileAllowed', () => {
  // #1785: an assignment the API derived from a group's grant belongs to no crawler run.
  it('keeps every reconcile off the assignments the API derived, once the column exists', () => {
    const withFlag = reconcileBounds('ResourceAssignments', 7, { resourceType: 'AppRole' }, 'systemId', new Set(['systemId', 'resourceType', 'derived']));
    expect(withFlag.clauses).toEqual(['t."systemId" = $1', 't."derived" IS NOT TRUE', 't."resourceType" = $2']);
    expect(withFlag.params).toEqual([7, 'AppRole']);
    // Before migration 123 the column is absent and the bound would not compile.
    expect(reconcileBounds('ResourceAssignments', 7, {}, 'systemId', new Set(['systemId'])).clauses).toEqual(['t."systemId" = $1']);
    // Another table with a column of that name is not affected.
    expect(reconcileBounds('Resources', 7, {}, 'systemId', new Set(['systemId', 'derived'])).clauses).toEqual(['t."systemId" = $1']);
  });

  it('bounds by systemId, then scope, binding each value as a parameter', () => {
    const cols = new Set(['systemId', 'principalType']);
    const { params, clauses } = reconcileBounds('Principals', 7, { principalType: 'User', missing: 'x' }, 'systemId', cols);
    expect(clauses).toEqual(['t."systemId" = $1', 't."principalType" = $2']);
    expect(params).toEqual([7, 'User']);
  });

  it('adds the ownership predicate for a restricted key, bound as an integer array', () => {
    const cols = new Set(['id', 'variant', 'scopeSystemId']);
    const { params, clauses } = reconcileBounds('Contexts', 7, { variant: 'synced' }, 'systemId', cols, [7, 8]);
    // Contexts has no systemId column: the envelope systemId becomes an OWNERSHIP
    // bound instead, then the scope, then the key's own restriction.
    expect(params).toEqual([[7], 'synced', [7, 8]]);
    expect(clauses[0]).toBe(`(t."variant" = 'synced' AND t."scopeSystemId" = ANY($1::int[]))`);
    expect(clauses[2]).toContain('t."scopeSystemId" = ANY($3::int[])');
    expect(clauses[2]).toMatch(/^COALESCE\(\(/);
  });

  // The built-in worker's key is unrestricted. Before, its full sync of the shared
  // Contexts / ContextMembers tables was bounded by the caller's scope alone: one
  // crawler's run deleted other systems' contexts and every membership outside its
  // batch, analysts' tags included.
  describe('a shared context table is bounded to what the sending system owns', () => {
    const CTX_COLS = new Set(['id', 'variant', 'contextType', 'scopeSystemId']);
    const CM_COLS = new Set(['contextId', 'memberId', 'addedBy']);

    it('Contexts: the sender\'s own synced contexts, whatever scope the caller sent', () => {
      const { params, clauses } = reconcileBounds('Contexts', 7, { variant: 'synced' }, 'systemId', CTX_COLS);
      expect(params).toEqual([[7], 'synced']);
      expect(clauses).toEqual([
        `(t."variant" = 'synced' AND t."scopeSystemId" = ANY($1::int[]))`,
        't."variant" = $2',
      ]);
    });

    it('ContextMembers: only memberships of contexts the sender owns, never an analyst\'s, even with no scope', () => {
      const { params, clauses } = reconcileBounds('ContextMembers', 7, {}, 'systemId', CM_COLS);
      expect(params).toEqual([[7]]);
      expect(clauses).toHaveLength(2);
      expect(clauses[0]).toMatch(/^EXISTS \(SELECT 1 FROM "Contexts" oc WHERE oc\."id" = t\."contextId" AND/);
      expect(clauses[0]).toContain(`oc."scopeSystemId" = ANY($1::int[])`);
      expect(clauses[1]).toBe(`t."addedBy" IS DISTINCT FROM 'analyst'`);
    });

    it('keeps analysts\' memberships for a restricted key as well', () => {
      const { clauses } = reconcileBounds('ContextMembers', 7, {}, 'systemId', CM_COLS, [7]);
      expect(clauses).toContain(`t."addedBy" IS DISTINCT FROM 'analyst'`);
    });

    it('leaves other tables without a systemId column as they were', () => {
      const { params, clauses } = reconcileBounds('IdentityMembers', 7, {}, 'systemId', new Set(['identityId', 'principalId']));
      expect(params).toEqual([]);
      expect(clauses).toEqual([]);
    });

    it('bounds a full identities sync to the sender\'s own people (#1510)', () => {
      // Migration 119 gave Identities a systemId: the reconcile delete only
      // considers this system's identities, never another source's or an
      // unclaimed (NULL) one.
      const { params, clauses } = reconcileBounds('Identities', 7, {}, 'systemId', new Set(['id', 'displayName', 'systemId']));
      expect(params).toEqual([7]);
      expect(clauses).toEqual(['t."systemId" = $1']);
    });

    it('keeps the stricter link-based ownership on top for a restricted key', () => {
      const { params, clauses } = reconcileBounds('Identities', 7, {}, 'systemId', new Set(['id', 'systemId']), [7]);
      expect(params).toEqual([7, [7]]);
      expect(clauses[0]).toBe('t."systemId" = $1');
      expect(clauses[1]).toMatch(/^COALESCE\(\(\(EXISTS \(SELECT 1 FROM "IdentityMembers" oim/);
      expect(clauses[1]).toContain('ANY($2::int[])');
    });

    it('adds no ownership bound without a system', () => {
      const { params, clauses } = reconcileBounds('Contexts', null, { variant: 'synced' }, 'systemId', CTX_COLS);
      expect(params).toEqual(['synced']);
      expect(clauses).toEqual(['t."variant" = $1']);
    });
  });

  it('refuses an unbounded reconcile of Systems for every caller', () => {
    expect(reconcileAllowed('Systems', [], null)).toBe(false);
    expect(reconcileAllowed('Systems', [], [7])).toBe(false);
  });

  it('keeps the whole-table reconcile of a table with no systemId column for an UNRESTRICTED key only', () => {
    // The built-in worker's crawlers full-sync IdentityMembers / PrincipalActivity
    // without a scope and rely on that reconcile; a restricted key may not.
    expect(reconcileAllowed('IdentityMembers', [], null)).toBe(true);
    expect(reconcileAllowed('IdentityMembers', [], [7])).toBe(false);
  });

  it('never reconciles the whole Identities table, not even for the built-in worker (#1510)', () => {
    // Identities has a systemId now, so an unbounded delete there is one source
    // deleting every other source's people — the bug this closes.
    expect(reconcileAllowed('Identities', [], null)).toBe(false);
    expect(reconcileAllowed('Identities', ['t."systemId" = $1'], null)).toBe(true);
  });

  it('refuses a table that HAS a systemId column when no systemId reached it', () => {
    expect(reconcileAllowed('Principals', [], null)).toBe(false);
  });

  it('allows any reconcile that has at least one bound', () => {
    expect(reconcileAllowed('Systems', ['t."x" = $1'], null)).toBe(true);
  });
});

describe('scopedDelete — the unbounded-reconcile guard', () => {
  const systemsCols = new Set(['id', 'systemType', 'tenantId', 'displayName']);

  it('runs nothing and deletes nothing for a full sync of Systems', async () => {
    const client = fakeClient();
    const deleted = await scopedDelete(client, 'Systems', ['systemType', 'tenantId'], '_tmp_ingest_sys', null, {}, 'systemId', systemsCols);
    expect(deleted).toBe(0);
    expect(client.calls).toEqual([]);
  });

  it('appends the ownership predicate to the reconcile for a restricted key', async () => {
    const client = fakeClient();
    await scopedDelete(client, 'Principals', ['id'], '_tmp_ingest_p', 7, {}, 'systemId',
      new Set(['id', 'systemId', 'deletedAt']), null, [7]);
    const call = client.calls.find(c => /^\s*UPDATE "Principals"/.test(c.sql));
    expect(call.sql).toContain('t."systemId" = $1 AND COALESCE((t."systemId" = ANY($2::int[])), false)');
    expect(call.params).toEqual([7, [7]]);
  });

  it('still reconciles an unscoped IdentityMembers full sync for an unrestricted key', async () => {
    const client = fakeClient();
    await scopedDelete(client, 'IdentityMembers', ['identityId', 'principalId'], '_tmp_ingest_im', 7, {}, 'systemId',
      new Set(['identityId', 'principalId', 'linkConfidence', 'analystOverride']));
    expect(client.reconcileSql).toContain('DELETE FROM "IdentityMembers"');
  });
});

// ── buildUpdateSet — the DO UPDATE list, and who may overwrite what ─────────
//
// Three rules share one builder (#1247), so each is asserted against a case the
// other two would get wrong: a preserved column must keep the STORED value even
// in a full sync (where the payload is otherwise authoritative), and a delta must
// still protect unchanged fields from a NULL payload.
describe('buildUpdateSet', () => {
  it('lets a source take over an assignment key the API had derived (#1785)', () => {
    const cols = [{ name: 'principalType' }];
    expect(buildUpdateSet(cols, 'ResourceAssignments', { syncMode: 'full' }))
      .toBe('"principalType" = EXCLUDED."principalType", "derived" = false');
    expect(buildUpdateSet(cols, 'ResourceAssignments', { syncMode: 'delta' }))
      .toBe('"principalType" = COALESCE(EXCLUDED."principalType", "ResourceAssignments"."principalType"), "derived" = false');
    expect(buildUpdateSet(cols, 'Principals', { syncMode: 'full' })).not.toContain('derived');
  });

  const cols = [{ name: 'systemId' }, { name: 'displayName' }];

  it('takes the incoming value on a full sync', () => {
    const sql = buildUpdateSet(cols, 'Principals', { syncMode: 'full' });
    expect(sql).toBe('"systemId" = EXCLUDED."systemId", "displayName" = EXCLUDED."displayName"');
  });

  it('keeps the stored value when a delta omits a field', () => {
    const sql = buildUpdateSet(cols, 'Principals', { syncMode: 'delta' });
    expect(sql).toContain('"displayName" = COALESCE(EXCLUDED."displayName", "Principals"."displayName")');
  });

  it('lets a preserved column only FILL a NULL, never replace a value', () => {
    // The COALESCE arguments are the decision: stored first means the dependent
    // system's id can never displace the directory's. Reversed, this is the bug.
    const sql = buildUpdateSet(cols, 'Principals', { syncMode: 'delta', preserveColumns: ['systemId'] });
    expect(sql).toContain('"systemId" = COALESCE("Principals"."systemId", EXCLUDED."systemId")');
    expect(sql).not.toContain('COALESCE(EXCLUDED."systemId"');
  });

  it('preserves a column even in a full sync, where the payload is otherwise authoritative', () => {
    const sql = buildUpdateSet(cols, 'Principals', { syncMode: 'full', preserveColumns: ['systemId'] });
    expect(sql).toContain('"systemId" = COALESCE("Principals"."systemId", EXCLUDED."systemId")');
    // Only the preserved column changes behaviour — the rest stays authoritative.
    expect(sql).toContain('"displayName" = EXCLUDED."displayName"');
  });

  it('leaves columns that are not in the preserve list alone', () => {
    const sql = buildUpdateSet(cols, 'Principals', { syncMode: 'full', preserveColumns: ['accountEnabled'] });
    expect(sql).toBe('"systemId" = EXCLUDED."systemId", "displayName" = EXCLUDED."displayName"');
  });

  it('defaults to full-sync semantics and no preserved columns', () => {
    expect(buildUpdateSet(cols, 'Principals')).toBe(
      '"systemId" = EXCLUDED."systemId", "displayName" = EXCLUDED."displayName"');
  });
});

// ── scopeLiveCount — the denominator a staged sweep's delete guard measures against ──
//
// The guard is a ratio, and a ratio only means anything when both halves count the
// same population. So this counts exactly what scopedDelete is allowed to touch,
// minus the "and the source no longer has it" half — same bounds, same
// preservation clauses, same soft-delete exclusion.

describe('scopeLiveCount', () => {
  const countSql = (client) => client.calls.map(c => c.sql).find(s => /^\s*SELECT count\(\*\)/.test(s)) || '';

  it('counts the scope the delete would draw from: system, scope and the delete filter', async () => {
    const client = fakeClient();
    const cols = new Set(['resourceId', 'principalId', 'assignmentType', 'systemId', 'deletedAt']);
    await scopeLiveCount(client, 'ResourceAssignments', 7, { assignmentType: 'Direct' }, 'systemId', cols,
      '"principalId" IS NOT NULL');
    const sql = countSql(client);
    expect(sql).toContain('FROM "ResourceAssignments" t');
    expect(sql).toContain('t."systemId" = $1');
    expect(sql).toContain('t."assignmentType" = $2');
    expect(sql).toContain('("principalId" IS NOT NULL)');
    // A tombstoned row is already gone: counting it would make every sweep's
    // share look smaller than it is, which is the one direction that matters.
    expect(sql).toContain('t."deletedAt" IS NULL');
    expect(client.calls[0].params).toEqual([7, 'Direct']);
  });

  it('excludes the rows a reconcile may not touch, exactly as the delete does', async () => {
    const client = fakeClient();
    const cols = new Set(['identityId', 'principalId', 'systemId', 'linkConfidence', 'analystOverride']);
    await scopeLiveCount(client, 'IdentityMembers', 7, {}, 'systemId', cols);
    const sql = countSql(client);
    expect(sql).toContain('"linkConfidence" IS NULL');
    expect(sql).toContain('"analystOverride" IS NULL');
    // Not a soft-delete table — nothing to exclude on deletedAt.
    expect(sql).not.toContain('deletedAt');
  });

  it('answers null where a reconcile would be refused as unbounded — there is nothing to guard', async () => {
    const client = fakeClient();
    await expect(scopeLiveCount(client, 'Systems', null, {}, 'systemId', new Set(['systemType', 'tenantId'])))
      .resolves.toBeNull();
    expect(client.calls).toHaveLength(0);
  });

  it("returns the count as a number, not the driver's string", async () => {
    const client = fakeClient();
    client.query = async (sql, params) => { client.calls.push({ sql, params }); return { rows: [{ n: '41000000' }] }; };
    await expect(scopeLiveCount(client, 'Resources', 7, {}, 'systemId', new Set(['id', 'systemId', 'deletedAt'])))
      .resolves.toBe(41000000);
  });
});
