import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GROUP_RESOURCE_TYPES } from '../lib/groupResourceTypes.js';

vi.mock('../db/connection.js');
import { query } from '../db/connection.js';

const G = await import('./groupGrantExpansion.js');
const {
  expandGroupHeldGrants, maxDerivedRows, DEFAULT_MAX_DERIVED_ROWS,
  HOLDERS_SQL, MEMBERS_SQL, DESIRED_SQL, DELETE_STALE_SQL, UPDATE_CHANGED_SQL, INSERT_MISSING_SQL,
} = G;

// Script the transaction: count of desired rows, whether derived rows exist yet,
// and the row counts of the three writes.
function script({ desired = 3, anyDerived = true, deleted = 1, updated = 2, inserted = 4 } = {}) {
  query.mockImplementation(async (sql) => {
    if (sql === G.COUNT_DESIRED_SQL) return { rows: [{ n: String(desired) }] };
    if (sql === G.HAS_DERIVED_SQL) return { rows: [{ any: anyDerived }] };
    if (sql === DELETE_STALE_SQL) return { rowCount: deleted };
    if (sql === UPDATE_CHANGED_SQL) return { rowCount: updated };
    if (sql === INSERT_MISSING_SQL) return { rowCount: inserted };
    return { rows: [], rowCount: 0 };
  });
}
const sent = () => query.mock.calls.map(([sql]) => sql);

beforeEach(() => {
  query.mockReset();
});

describe('maxDerivedRows', () => {
  it.each([
    [{}, DEFAULT_MAX_DERIVED_ROWS],
    [{ GROUP_GRANT_EXPANSION_MAX_ROWS: '5000' }, 5000],
    [{ GROUP_GRANT_EXPANSION_MAX_ROWS: '0' }, DEFAULT_MAX_DERIVED_ROWS],
    [{ GROUP_GRANT_EXPANSION_MAX_ROWS: '-3' }, DEFAULT_MAX_DERIVED_ROWS],
    [{ GROUP_GRANT_EXPANSION_MAX_ROWS: 'lots' }, DEFAULT_MAX_DERIVED_ROWS],
  ])('%j → %d', (env, n) => expect(maxDerivedRows(env)).toBe(n));
});

describe('expandGroupHeldGrants', () => {
  it('locks, builds holders → members → desired, then deletes, updates and inserts — in that order', async () => {
    script();
    const r = await expandGroupHeldGrants({ maxRows: 10 });
    expect(r).toEqual({ status: 'ok', desired: 3, inserted: 4, updated: 2, deleted: 1, maxRows: 10 });
    const order = [/pg_advisory_xact_lock/, /_gge_holders ON COMMIT DROP/, /_gge_members ON COMMIT DROP/, /_gge_desired ON COMMIT DROP/,
      /^SELECT count/, /EXISTS \(SELECT 1 FROM "ResourceAssignments" WHERE "derived"\)/, /^\s*DELETE FROM/, /^\s*UPDATE "ResourceAssignments" t/, /^\s*INSERT INTO/];
    const idx = order.map(re => sent().findIndex(s => re.test(s)));
    expect(idx.every(i => i >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    // Group types come from the one declaration the engine uses.
    expect(query.mock.calls.find(([s]) => s === HOLDERS_SQL)[1]).toEqual([GROUP_RESOURCE_TYPES]);
    expect(query.mock.calls.find(([s]) => s === MEMBERS_SQL)[1]).toEqual([GROUP_RESOURCE_TYPES]);
  });

  it('changes nothing above the cap and says how many rows it would have been', async () => {
    script({ desired: 11 });
    const r = await expandGroupHeldGrants({ maxRows: 10 });
    expect(r).toEqual({ status: 'capped', desired: 11, maxRows: 10 });
    expect(sent().some(s => /^\s*(DELETE|UPDATE|INSERT)/.test(s))).toBe(false);
  });

  it('writes exactly at the cap', async () => {
    script({ desired: 10 });
    expect((await expandGroupHeldGrants({ maxRows: 10 })).status).toBe('ok');
  });

  it('records no per-row history on the very first run, and does on later runs', async () => {
    script({ anyDerived: false });
    await expandGroupHeldGrants({ maxRows: 10 });
    expect(sent()).toContain(`SET LOCAL identity_atlas.initial_load = 'on'`);

    query.mockReset();
    script({ anyDerived: true });
    await expandGroupHeldGrants({ maxRows: 10 });
    expect(sent()).not.toContain(`SET LOCAL identity_atlas.initial_load = 'on'`);
  });

  it('treats a missing row count as zero', async () => {
    script({ deleted: null, updated: null, inserted: null });
    const r = await expandGroupHeldGrants({ maxRows: 10 });
    expect(r).toMatchObject({ inserted: 0, updated: 0, deleted: 0 });
  });
});

describe('the derivation rules, as SQL', () => {
  const live = (a) => `${a}."assignmentType" = 'Direct' AND ${a}."deletedAt" IS NULL AND NOT ${a}."derived" AND ${a}."principalId" IS NOT NULL`;

  it('a holder is a live group holding a live, source-sent Direct grant', () => {
    expect(HOLDERS_SQL).toContain('g."resourceType" = ANY($1) AND g."deletedAt" IS NULL');
    expect(HOLDERS_SQL).toContain(live('ra'));
  });

  it('walks Direct memberships only, into live groups only, and lets UNION end a cycle', () => {
    expect(MEMBERS_SQL).toContain(live('m'));
    expect(MEMBERS_SQL).toContain('sub."resourceType" = ANY($1) AND sub."deletedAt" IS NULL');
    expect(MEMBERS_SQL).toMatch(/\n\s*UNION\n/);
    expect(MEMBERS_SQL).not.toContain('UNION ALL');
    expect(MEMBERS_SQL).toContain('c.governed OR m."governed"');
  });

  it('derives for live accounts on live resources, governed if grant or membership is', () => {
    expect(DESIRED_SQL).toContain('JOIN "Principals" p ON p.id = c.member AND p."deletedAt" IS NULL');
    expect(DESIRED_SQL).toContain('JOIN "Resources" r ON r.id = g."resourceId" AND r."deletedAt" IS NULL');
    expect(DESIRED_SQL).toContain('bool_or(g."governed" OR c.governed)');
    expect(DESIRED_SQL).toContain(`CASE WHEN bool_or(g."effect" = 'deny') THEN 'deny'`);
    expect(DESIRED_SQL).toContain(`'viaGroupIds'`);
  });

  it('leaves an account alone that a source already gave the resource, Direct or Indirect', () => {
    expect(DESIRED_SQL).toContain(`x."assignmentType" IN ('Direct', 'Indirect') AND NOT x."derived" AND x."deletedAt" IS NULL`);
  });

  it('only ever deletes or rewrites derived rows', () => {
    expect(DELETE_STALE_SQL).toMatch(/WHERE t\."derived"\s+AND NOT EXISTS/);
    expect(DELETE_STALE_SQL).toContain('d.governed = t."governed"');
    expect(UPDATE_CHANGED_SQL).toContain('WHERE t."derived" AND t."assignmentType" = \'Indirect\'');
    expect(UPDATE_CHANGED_SQL).toContain('t."extendedAttributes" IS DISTINCT FROM d."extendedAttributes"');
  });

  it('inserts Indirect + derived, and revives only a soft-deleted row on a key clash', () => {
    expect(INSERT_MISSING_SQL).toContain(`SELECT d."resourceId", d."principalId", 'Indirect', d.governed, true,`);
    expect(INSERT_MISSING_SQL).toContain('ON CONFLICT ("resourceId", "principalId", "assignmentType", "governed") WHERE "principalId" IS NOT NULL');
    expect(INSERT_MISSING_SQL).toMatch(/WHERE "ResourceAssignments"\."deletedAt" IS NOT NULL$/);
  });
});
