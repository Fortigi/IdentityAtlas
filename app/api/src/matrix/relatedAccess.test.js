// Unit tests for matrix/relatedAccess.js. These pin the SHAPE of the SQL; the
// contract test (contract-tests/matrixRelatedAccess.contract.test.js) is what
// proves it runs and returns the right rows on postgres.
import { describe, it, expect } from 'vitest';
import { relatedAccessOf, wantsRelatedAccess, relatedAccessSql } from './relatedAccess.js';

const BASE = '(SELECT id FROM "Resources" WHERE "resourceType" = $1)';
const KEEP = '(SELECT id FROM "Resources" WHERE x <> $2)';

describe('relatedAccessOf / wantsRelatedAccess', () => {
  it('maps each flag to its own direction', () => {
    expect(relatedAccessOf({ includeGrantingGroups: true })).toEqual({ up: true, down: false });
    expect(relatedAccessOf({ includeGrantedResources: true })).toEqual({ up: false, down: true });
  });

  it('accepts only a real boolean true, and survives no filter at all', () => {
    expect(relatedAccessOf({ includeGrantingGroups: 'true', includeGrantedResources: 1 })).toEqual({ up: false, down: false });
    expect(relatedAccessOf(undefined)).toEqual({ up: false, down: false });
    expect(wantsRelatedAccess(null)).toBe(false);
  });

  it('wants related access when either direction is on', () => {
    expect(wantsRelatedAccess({ includeGrantingGroups: true })).toBe(true);
    expect(wantsRelatedAccess({ includeGrantedResources: true })).toBe(true);
    expect(wantsRelatedAccess({})).toBe(false);
  });
});

describe('relatedAccessSql', () => {
  it('walks up from the scope to the group holders, and only to resources', () => {
    const sql = relatedAccessSql(BASE, null, { up: true, down: false });
    expect(sql.startsWith(`(WITH RECURSIVE base AS ${BASE}`)).toBe(true);
    // Seed: holders of an in-scope resource; step: holders of a found group.
    // Each found row is looked up on its own (LATERAL), through the index.
    expect(sql).toContain('SELECT ra."principalId" AS id FROM "ResourceAssignments" ra JOIN "Resources" h ON h.id = ra."principalId"');
    expect(sql).toContain('SELECT e.id FROM base b CROSS JOIN LATERAL');
    expect(sql).toContain('ra."resourceId" = b.id');
    expect(sql).toContain('SELECT e.id FROM granting w CROSS JOIN LATERAL');
    expect(sql).toContain('ra."resourceId" = w.id');
    // A group contained in a found group holds it too (AD nesting as Contains).
    expect(sql).toMatch(/UNION ALL\s+SELECT rr\."childResourceId"\s+FROM "ResourceRelationships" rr/);
    expect(sql).toContain(`rr."relationshipType" = 'Contains'`);
    expect(sql).toContain('AND rr."parentResourceId" = b.id');
    expect(sql).toContain('AND rr."parentResourceId" = w.id');
    expect(sql).toContain('r.id IN (SELECT id FROM base UNION SELECT id FROM granting)');
    expect(sql).not.toContain('granted');
    // No keep-fragment: nothing after the IN list but the closing paren.
    expect(sql.trimEnd().endsWith('SELECT id FROM granting))')).toBe(true);
  });

  it('walks down from the scope to what it holds, without a holder join', () => {
    const sql = relatedAccessSql(BASE, null, { up: false, down: true });
    expect(sql).toMatch(/SELECT ra\."resourceId" AS id FROM "ResourceAssignments" ra\s+WHERE ra\."deletedAt" IS NULL AND ra\."principalId" = b\.id/);
    expect(sql).toContain('ra."principalId" = w.id');
    // The group a found group sits in is granted to it as well.
    expect(sql).toMatch(/UNION ALL\s+SELECT rr\."parentResourceId"\s+FROM "ResourceRelationships" rr/);
    expect(sql).toContain('AND rr."childResourceId" = b.id');
    expect(sql).toContain('AND rr."childResourceId" = w.id');
    expect(sql).not.toContain('JOIN "Resources" h');
    expect(sql).toContain('r.id IN (SELECT id FROM base UNION SELECT id FROM granted)');
  });

  it('runs both walks from the base, never one from the other', () => {
    const sql = relatedAccessSql(BASE, null, { up: true, down: true });
    expect(sql).toContain('r.id IN (SELECT id FROM base UNION SELECT id FROM granting UNION SELECT id FROM granted)');
    expect(sql).toMatch(/FROM granting w CROSS JOIN LATERAL \(\s+SELECT ra\."principalId" AS id/);
    expect(sql).toMatch(/FROM granted w CROSS JOIN LATERAL \(\s+SELECT ra\."resourceId" AS id/);
  });

  it('UNIONs the recursive terms so a nesting cycle ends the walk', () => {
    const sql = relatedAccessSql(BASE, null, { up: true, down: true });
    // UNION ALL only joins the two edge kinds inside one step; the recursion
    // itself is a plain UNION.
    expect(sql).toMatch(/\) e\s+UNION\s+SELECT e\.id FROM granting w/);
    expect(sql).toMatch(/\) e\s+UNION\s+SELECT e\.id FROM granted w/);
    expect(sql).not.toMatch(/UNION ALL\s+SELECT e\.id/);
  });

  it('only returns live resources, and only those the keep-fragment allows', () => {
    const sql = relatedAccessSql(BASE, KEEP, { up: true, down: false });
    expect(sql).toContain('SELECT r.id FROM "Resources" r\n     WHERE r."deletedAt" IS NULL AND r.id IN (');
    expect(sql.trimEnd().endsWith(`AND r.id IN ${KEEP})`)).toBe(true);
    // Soft-deleted edges and holders are history, not a path.
    expect(sql).toContain('h."deletedAt" IS NULL');
    expect(sql).toContain('ra."deletedAt" IS NULL');
  });
});
