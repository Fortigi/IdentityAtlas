import { describe, it, expect } from 'vitest';
import { groupContainsLinksSql, GROUP_TYPES_SQL } from './groupNesting.js';

describe('groupContainsLinksSql', () => {
  it('selects live Contains links whose two ends are both groups, the literal list by default', () => {
    const sql = groupContainsLinksSql();
    expect(GROUP_TYPES_SQL).toBe(`('Group','SharePointGroup')`);
    expect(sql).toContain(`rr."relationshipType" = 'Contains'`);
    expect(sql).toContain(`pr."resourceType" IN ('Group','SharePointGroup') AND cr."resourceType" IN ('Group','SharePointGroup')`);
    expect(sql).toContain('pr.id = rr."parentResourceId"');
    expect(sql).toContain('cr.id = rr."childResourceId"');
    expect(sql).toContain('pr."deletedAt" IS NULL AND cr."deletedAt" IS NULL');
  });

  it('applies a bound type test to both ends when given one', () => {
    const sql = groupContainsLinksSql('= ANY($4)');
    expect(sql).toContain(`pr."resourceType" = ANY($4) AND cr."resourceType" = ANY($4)`);
    expect(sql).not.toContain('SharePointGroup');
  });
});
