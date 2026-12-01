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
    expect(sql).toContain('SELECT ra."principalId" FROM "ResourceAssignments" ra JOIN "Resources" h ON h.id = ra."principalId"');
    expect(sql).toContain('ra."resourceId" IN (SELECT id FROM base)');
    expect(sql).toContain('JOIN granting w ON ra."resourceId" = w.id');
    expect(sql).toContain('r.id IN (SELECT id FROM base UNION SELECT id FROM granting)');
    expect(sql).not.toContain('granted');
    // No keep-fragment: nothing after the IN list but the closing paren.
    expect(sql.trimEnd().endsWith('SELECT id FROM granting))')).toBe(true);
  });

  it('walks down from the scope to what it holds, without a holder join', () => {
    const sql = relatedAccessSql(BASE, null, { up: false, down: true });
    expect(sql).toMatch(/SELECT ra\."resourceId" FROM "ResourceAssignments" ra\s+WHERE ra\."deletedAt" IS NULL AND ra\."principalId" IN/);
    expect(sql).toContain('ra."principalId" IN (SELECT id FROM base)');
    expect(sql).toContain('JOIN granted w ON ra."principalId" = w.id');
    expect(sql).not.toContain('JOIN "Resources" h');
    expect(sql).toContain('r.id IN (SELECT id FROM base UNION SELECT id FROM granted)');
  });

  it('runs both walks from the base, never one from the other', () => {
    const sql = relatedAccessSql(BASE, null, { up: true, down: true });
    expect(sql).toContain('r.id IN (SELECT id FROM base UNION SELECT id FROM granting UNION SELECT id FROM granted)');
    expect(sql).not.toMatch(/JOIN granting w ON ra\."principalId"/);
  });

  it('UNIONs the recursive terms so a nesting cycle ends the walk', () => {
    const sql = relatedAccessSql(BASE, null, { up: true, down: true });
    expect(sql).not.toContain('UNION ALL');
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
