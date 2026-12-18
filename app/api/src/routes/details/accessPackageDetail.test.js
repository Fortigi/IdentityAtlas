// Unit tests for the pure derivations extracted from the access-package detail
// handler (#1029): the assignment-type label and the review compliance status.
// The DB-bound fetch helpers are covered through details.test.js +
// accessPackageDetail.contract.test.js.

import { describe, it, expect, vi } from 'vitest';
import { deriveAssignmentType, deriveCompliance, fetchAccessModel, fetchAutomaticHolderCount, fetchApAttributes, fetchApTags } from './accessPackageDetail.js';

describe('fetchApAttributes', () => {
  it('reads the catalog from the Catalog context the role is a member of', async () => {
    const query = vi.fn(async () => ({ rows: [{ id: 'ap', displayName: 'Finance', catalogId: 'c1', catalogName: 'Finance catalog' }] }));
    const row = await fetchApAttributes({ query }, {}, 'ap');
    expect(row).toMatchObject({ catalogId: 'c1', catalogName: 'Finance catalog' });
    const sql = query.mock.calls[0][0];
    expect(sql).toContain('c.id AS "catalogId", c."displayName" AS "catalogName"');
    expect(sql).toContain('cm."memberId" = ap.id');
    expect(sql).toContain(`"contextCategory" = 'Catalog'`);
    expect(sql).not.toContain('GovernanceCatalogs');
    expect(query.mock.calls[0][1]).toEqual(['ap']);
  });

  it('is null for an unknown role', async () => {
    const pool = { query: async () => ({ rows: [] }) };
    expect(await fetchApAttributes(pool, {}, 'nope')).toBeNull();
  });
});

describe('fetchApTags', () => {
  it('returns the role\'s tags by name, matched on the upper-case id the tag view stores', async () => {
    const tags = [{ id: 't1', name: 'Finance', color: '#112233' }, { id: 't2', name: 'SOX', color: '#445566' }];
    const query = vi.fn(async () => ({ rows: tags }));
    expect(await fetchApTags({ query }, {}, 'ab12')).toEqual(tags);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('WHERE ta."entityId" = UPPER($1)');
    expect(sql).toContain('ORDER BY t."name"');
    expect(params).toEqual(['ab12']);
  });

  it('is empty when the tag views are missing', async () => {
    const pool = { query: async () => { throw Object.assign(new Error('x'), { code: '42P01' }); } };
    expect(await fetchApTags(pool, {}, 'ap')).toEqual([]);
  });

  it('rethrows any other error', async () => {
    const pool = { query: async () => { throw Object.assign(new Error('boom'), { code: '57014' }); } };
    await expect(fetchApTags(pool, {}, 'ap')).rejects.toThrow('boom');
  });
});

describe('fetchAutomaticHolderCount', () => {
  it('returns the count', async () => {
    const pool = { query: async () => ({ rows: [{ cnt: 7 }] }) };
    expect(await fetchAutomaticHolderCount(pool, {}, 'ap')).toBe(7);
  });

  it('counts only policies that both add and remove by rule', async () => {
    const query = vi.fn(async () => ({ rows: [{ cnt: 0 }] }));
    await fetchAutomaticHolderCount({ query }, {}, 'ap');
    expect(query.mock.calls[0][0]).toContain('p."hasAutoAddRule" AND p."hasAutoRemoveRule"');
  });

  it('is 0 when the table is missing', async () => {
    const pool = { query: async () => { throw Object.assign(new Error('x'), { code: '42P01' }); } };
    expect(await fetchAutomaticHolderCount(pool, {}, 'ap')).toBe(0);
  });

  it('rethrows any other error', async () => {
    const pool = { query: async () => { throw Object.assign(new Error('boom'), { code: '57014' }); } };
    await expect(fetchAutomaticHolderCount(pool, {}, 'ap')).rejects.toThrow('boom');
  });
});

describe('fetchAccessModel', () => {
  const res = {};

  it('reads several ways in and out from one role', async () => {
    const pool = { query: async () => ({ rows: [{ policyCount: 2, inRequest: true, inAssigned: true, outRule: true, outReview: true }] }) };
    expect(await fetchAccessModel(pool, res, 'ap')).toEqual({ waysIn: ['Request', 'Assigned'], waysOut: ['Rule', 'Review'] });
  });

  it('is Unknown when the policies table is missing', async () => {
    const pool = { query: async () => { throw Object.assign(new Error('relation does not exist'), { code: '42P01' }); } };
    expect(await fetchAccessModel(pool, res, 'ap')).toEqual({ waysIn: ['Unknown'], waysOut: ['Unknown'] });
  });

  it('rethrows any other database error', async () => {
    const pool = { query: async () => { throw Object.assign(new Error('boom'), { code: '57014' }); } };
    await expect(fetchAccessModel(pool, res, 'ap')).rejects.toThrow('boom');
  });
});

describe('deriveAssignmentType', () => {
  it('returns null when there are no policies', () => {
    expect(deriveAssignmentType({ policyCount: 0, autoAddPolicyCount: 0, autoRemovePolicyCount: 0 })).toBeNull();
  });
  it('is Both when auto-add coexists with request-based', () => {
    expect(deriveAssignmentType({ policyCount: 2, autoAddPolicyCount: 1, autoRemovePolicyCount: 0 })).toBe('Both');
  });
  it('is Both when auto-add coexists with auto-removal', () => {
    expect(deriveAssignmentType({ policyCount: 2, autoAddPolicyCount: 1, autoRemovePolicyCount: 1 })).toBe('Both');
  });
  it('is Auto-assigned when every policy auto-adds', () => {
    expect(deriveAssignmentType({ policyCount: 2, autoAddPolicyCount: 2, autoRemovePolicyCount: 0 })).toBe('Auto-assigned');
  });
  it('is Request-based with auto-removal when only auto-removal is present', () => {
    expect(deriveAssignmentType({ policyCount: 2, autoAddPolicyCount: 0, autoRemovePolicyCount: 1 }))
      .toBe('Request-based with auto-removal');
  });
  it('is Request-based when policies are neither auto-add nor auto-remove', () => {
    expect(deriveAssignmentType({ policyCount: 3, autoAddPolicyCount: 0, autoRemovePolicyCount: 0 })).toBe('Request-based');
  });
});

describe('deriveCompliance', () => {
  const NOW = new Date('2026-08-13T00:00:00Z');
  it('returns nulls when there is no review row', () => {
    expect(deriveCompliance(null, NOW)).toEqual({ complianceStatus: null, daysOverdue: 0 });
  });
  it('is Compliant when nothing is unreviewed or late', () => {
    expect(deriveCompliance({ deadline: '2026-09-01', notReviewed: 0, late: 0 }, NOW))
      .toEqual({ complianceStatus: 'Compliant', daysOverdue: 0 });
  });
  it('reports daysOverdue independently of the status label (past deadline, still Compliant)', () => {
    // The original sets daysOverdue whenever the deadline has passed, regardless
    // of status — pin that so the behaviour can't drift.
    const out = deriveCompliance({ deadline: '2026-08-03T00:00:00Z', notReviewed: 0, late: 0 }, NOW);
    expect(out).toEqual({ complianceStatus: 'Compliant', daysOverdue: 10 });
  });
  it('is In Progress when items remain but the deadline has not passed', () => {
    const out = deriveCompliance({ deadline: '2026-09-01', notReviewed: 3, late: 0 }, NOW);
    expect(out).toEqual({ complianceStatus: 'In Progress', daysOverdue: 0 });
  });
  it('is Missed and counts days overdue when items remain past the deadline', () => {
    const out = deriveCompliance({ deadline: '2026-08-03T00:00:00Z', notReviewed: 2, late: 0 }, NOW);
    expect(out.complianceStatus).toBe('Missed');
    expect(out.daysOverdue).toBe(10);
  });
  it('is Reviewed Late when all reviewed but some were late', () => {
    expect(deriveCompliance({ deadline: '2026-09-01', notReviewed: 0, late: 2 }, NOW))
      .toEqual({ complianceStatus: 'Reviewed Late', daysOverdue: 0 });
  });
});
