// Holders and owner per resource member of a context page. The db mock is
// SQL-blind, so reads are recognised by a fragment of each statement (they run
// in one Promise.all). The owner resolution itself is lib/resourceOwners.js's,
// tested there; here it matters that the page uses it and asks once per page.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db/connection.js');
import { query } from '../db/connection.js';
import { withResourceMemberFacts } from './resourceMemberFacts.js';

const HOLDERS_SQL = 'AS "holderCount"';
const LINKED_SQL = '"parentResourceId" = ANY';
const REFERENCE_SQL = 'unnest($1::text[])';
const ROLES_SQL = 'br."governanceResource"';
const ROLE_COUNTS_SQL = 'AS "resourceCount"';
const ROLE_CONTROL = '"policyCount"';
const ROLE_REVIEW = '"LatestInstance"';
const P1 = '11111111-1111-4111-8111-111111111111';
const P9 = '99999999-9999-4999-8999-999999999999';

function stage({ holders = [], linked = [], references = [], roles = [], roleCounts = [], controls = [], reviews = [] } = {}) {
  query.mockImplementation(async (sql) => {
    if (sql.includes(ROLES_SQL)) return { rows: roles };
    if (sql.includes(ROLE_COUNTS_SQL)) return { rows: roleCounts };
    if (sql.includes(ROLE_CONTROL)) return { rows: controls };
    if (sql.includes(ROLE_REVIEW)) {
      if (reviews instanceof Error) throw reviews;
      return { rows: reviews };
    }
    if (sql.includes(HOLDERS_SQL)) return { rows: holders };
    if (sql.includes(LINKED_SQL)) return { rows: linked };
    if (sql.includes(REFERENCE_SQL)) return { rows: references };
    throw new Error(`unstaged query: ${sql.slice(0, 80)}`);
  });
}

const member = (id, extendedAttributes = {}) => ({
  id, displayName: `ENT_${id}`, resourceType: 'Entitlement', description: null, enabled: true, extendedAttributes,
});

beforeEach(() => { query.mockReset(); });

describe('withResourceMemberFacts', () => {
  it('adds the holder count and the owner, and drops the attributes it read the owner from', async () => {
    stage({
      holders: [{ id: 'a', holderCount: 45000 }, { id: 'b', holderCount: 3 }],
      linked: [{ id: 'a', ownerId: P1, ownerName: 'Link Owner', ownerEmail: 'l@x', ownerEmployeeId: 'E-1' }],
      references: [{ ref: 'spt-17', id: P9, displayName: 'Grace Hopper', email: 'g@x', employeeId: 'E-9' }],
    });
    const rows = await withResourceMemberFacts([
      member('a'), member('b', { ownerId: 'spt-17' }), member('c', { requestable: true }),
      member('d', { ownerId: 'nobody-we-hold', ownerName: 'Source Name' }),
    ]);
    expect(rows).toEqual([
      { id: 'a', displayName: 'ENT_a', resourceType: 'Entitlement', description: null, enabled: true,
        holderCount: 45000, businessRoles: [], ownerDisplayName: 'Link Owner', ownerEmployeeId: 'E-1', ownerEmail: 'l@x', ownerPrincipalId: P1 },
      { id: 'b', displayName: 'ENT_b', resourceType: 'Entitlement', description: null, enabled: true,
        holderCount: 3, businessRoles: [], ownerDisplayName: 'Grace Hopper', ownerEmployeeId: 'E-9', ownerEmail: 'g@x', ownerPrincipalId: P9 },
      // Nobody holds it: 0, not blank — and nobody owns it.
      { id: 'c', displayName: 'ENT_c', resourceType: 'Entitlement', description: null, enabled: true,
        holderCount: 0, businessRoles: [], ownerDisplayName: null, ownerEmployeeId: null, ownerEmail: null, ownerPrincipalId: null },
      // Only the source names the owner: a name to show, no account to link to.
      { id: 'd', displayName: 'ENT_d', resourceType: 'Entitlement', description: null, enabled: true,
        holderCount: 0, businessRoles: [], ownerDisplayName: 'Source Name', ownerEmployeeId: null, ownerEmail: null, ownerPrincipalId: null },
    ]);
  });

  it('counts the page in one grouped read over its id array, live assignments only', async () => {
    stage();
    const page = Array.from({ length: 200 }, (_, i) => member(`r${i}`, { ownerId: `o${i % 4}` }));
    await withResourceMemberFacts(page);
    // holders + owner links + owner references + business roles: four reads for 200 rows.
    expect(query).toHaveBeenCalledTimes(4);
    const [sql, params] = query.mock.calls.find(([s]) => s.includes(HOLDERS_SQL));
    expect(params).toEqual([page.map(r => r.id)]);
    expect(sql).toContain('ra."resourceId" = ANY($1::uuid[])');
    expect(sql).toContain('ra."deletedAt" IS NULL');
    expect(sql).toMatch(/SELECT DISTINCT ra\."resourceId" AS id, COALESCE\(ra\."principalId", ra\."identityId"\) AS h/);
    expect(sql).toContain('GROUP BY d.id');
  });

  it('files each business role under the resource it contains, in the order read', async () => {
    stage({ roles: [
      { resourceId: 'b', id: 'r1', displayName: 'Audit' },
      { resourceId: 'a', id: 'r2', displayName: 'Finance' },
      { resourceId: 'b', id: 'r2', displayName: 'Finance' },
    ] });
    const rows = await withResourceMemberFacts([member('a'), member('b'), member('c')]);
    expect(rows.map(r => r.businessRoles)).toEqual([
      [{ id: 'r2', displayName: 'Finance' }],
      [{ id: 'r1', displayName: 'Audit' }, { id: 'r2', displayName: 'Finance' }],
      [],
    ]);
    const [sql, params] = query.mock.calls.find(([s]) => s.includes(ROLES_SQL));
    expect(params).toEqual([['a', 'b', 'c']]);
    expect(sql).toContain(`rr."relationshipType" = 'Contains'`);
    expect(sql).toContain('br."deletedAt" IS NULL');
  });

  it('gives a resource listed twice its own role objects, so marking one leaves the other', async () => {
    stage({ roles: [{ resourceId: 'a', id: 'r1', displayName: 'Audit' }] });
    const [first, second] = await withResourceMemberFacts([member('a'), member('a')]);
    expect(first.businessRoles[0]).not.toBe(second.businessRoles[0]);
  });

  describe('a member that is a business role', () => {
    const role = (id) => ({ ...member(id), resourceType: 'BusinessRole' });
    // Rule in, rule out: Automatic. Request in, review out: Manual, reviewed.
    const automatic = { resourceId: 'br1', policyCount: 1, inRule: true, inRequest: false, inAssigned: false, outRule: true, outReview: false, outExpiry: false, outManual: false };
    const requested = { resourceId: 'br2', policyCount: 2, inRule: false, inRequest: true, inAssigned: false, outRule: false, outReview: true, outExpiry: false, outManual: false };

    it('gets the type, last review and counts the Business Roles list shows; other resources get none', async () => {
      stage({
        roleCounts: [
          { id: 'br1', userCount: 14, resourceCount: 85 },
          { id: 'br2', userCount: 2, resourceCount: 1 },
          { id: 'br3', userCount: null, resourceCount: null },
        ],
        controls: [automatic, requested],
        reviews: [{ resourceId: 'br2', complianceStatus: 'Missed', reviewDeadline: '2026-11-01', daysOverdue: 36 }],
      });
      const rows = await withResourceMemberFacts([role('br1'), role('br2'), role('br3'), member('e1')]);
      expect(rows[0].businessRole).toEqual({
        accessModel: { waysIn: ['Rule'], waysOut: ['Rule'], control: 'Automatic', reviewRequired: false, reviewGap: false },
        review: { complianceStatus: null, reviewDeadline: null, daysOverdue: 0, hasReviewConfigured: false },
        userCount: 14, resourceCount: 85,
      });
      expect(rows[1].businessRole).toEqual({
        accessModel: { waysIn: ['Request'], waysOut: ['Review'], control: 'Manual', reviewRequired: true, reviewGap: false },
        review: { complianceStatus: 'Missed', reviewDeadline: '2026-11-01', daysOverdue: 36, hasReviewConfigured: true },
        userCount: 2, resourceCount: 1,
      });
      // No policy: nobody knows how it is held — Unknown, not Manual.
      expect(rows[2].businessRole).toEqual({
        accessModel: { waysIn: ['Unknown'], waysOut: ['Unknown'], control: 'Unknown', reviewRequired: false, reviewGap: false },
        review: { complianceStatus: null, reviewDeadline: null, daysOverdue: 0, hasReviewConfigured: false },
        userCount: 0, resourceCount: 0,
      });
      expect(rows[3]).not.toHaveProperty('businessRole');
    });

    it('reads the facts once for the page, over the roles only, deduplicated', async () => {
      stage({ roleCounts: [{ id: 'br1', userCount: 1, resourceCount: 1 }] });
      const [first, , third] = await withResourceMemberFacts([role('br1'), member('e1'), role('br1')]);
      for (const fragment of [ROLE_COUNTS_SQL, ROLE_CONTROL, ROLE_REVIEW]) {
        const calls = query.mock.calls.filter(([sql]) => sql.includes(fragment));
        expect(calls).toHaveLength(1);
        expect(calls[0][1]).toEqual([['br1']]);
      }
      // Counted the way the Business Roles list counts: delivered, live holders.
      const [countSql] = query.mock.calls.find(([sql]) => sql.includes(ROLE_COUNTS_SQL));
      expect(countSql).toContain(`LOWER(a.state) = 'delivered'`);
      expect(countSql).toContain(`rrs."relationshipType" = 'Contains'`);
      expect(first.businessRole.review).not.toBe(third.businessRole.review);
    });

    it('shows no review where there is no review data at all', async () => {
      const missing = Object.assign(new Error('relation "CertificationDecisions" does not exist'), { code: '42P01' });
      stage({ roleCounts: [{ id: 'br1', userCount: 3, resourceCount: 2 }], controls: [automatic], reviews: missing });
      const [row] = await withResourceMemberFacts([role('br1')]);
      expect(row.businessRole.review.complianceStatus).toBeNull();
      expect(row.businessRole.userCount).toBe(3);
    });

    it('fails the page on any other review error', async () => {
      stage({ roleCounts: [{ id: 'br1', userCount: 3, resourceCount: 2 }], reviews: new Error('connection lost') });
      await expect(withResourceMemberFacts([role('br1')])).rejects.toThrow('connection lost');
    });
  });

  it('reads nothing for an empty page', async () => {
    expect(await withResourceMemberFacts([])).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});
