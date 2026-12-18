import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '132_business_role_categories_to_tags.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

// The SQL itself ran against a copy of real data (categories with a new name, a
// name that is already a tag, a bad colour, an assignment to no role) inside a
// rolled-back transaction; these pin the decisions that run relies on.
describe('migration 132 — business role categories become tags', () => {
  it('makes each category a manual resource tag under the Resource tag root', () => {
    expect(sql).toMatch(/SELECT t\."tagId", 'manual', 'Resource', 'Tag', 'Tag', btrim\(t\.name\)/);
    expect(sql).toMatch(/r\."extendedAttributes"->>'tagRoot' = 'true'\s+AND r\."targetType" = 'Resource' AND r\."parentContextId" IS NULL/);
    // The root is created first when it does not exist yet, as bootstrap would.
    expect(sql.indexOf('Synthetic root grouping all Resource tags')).toBeLessThan(sql.indexOf('CREATE TEMP TABLE "_m132_tag"'));
  });

  it('reuses a resource tag of the same name instead of making a second one', () => {
    expect(sql).toMatch(/AND c\."displayName" = btrim\(gc\.name\)/);
    expect(sql).toMatch(/COALESCE\(c\."extendedAttributes"->>'tagRoot', 'false'\) <> 'true'/);
    expect(sql).toMatch(/AND NOT EXISTS \(SELECT 1 FROM "Contexts" c WHERE c\.id = t\."tagId"\)/);
  });

  it('keeps the colour where it is a hex colour, as the tags API requires', () => {
    expect(sql).toMatch(/CASE WHEN t\.color ~ '\^#\[0-9a-fA-F\]\{6\}\$' THEN t\.color ELSE '#3b82f6' END/);
  });

  it('turns assignments into memberships of roles that still exist, once each', () => {
    expect(sql).toMatch(/JOIN "Resources" r ON r\.id::text = lower\(ca\."resourceId"\)/);
    expect(sql).toMatch(/ON CONFLICT \("contextId", "memberId"\) DO NOTHING/);
  });

  it('drops the category tables only after the tags are written', () => {
    const members = sql.indexOf('INSERT INTO "ContextMembers"');
    expect(members).toBeGreaterThan(-1);
    expect(sql.indexOf('DROP TABLE IF EXISTS "GovernanceCategoryAssignments"')).toBeGreaterThan(members);
    expect(sql.indexOf('DROP TABLE IF EXISTS "GovernanceCategories"')).toBeGreaterThan(sql.indexOf('DROP TABLE IF EXISTS "GovernanceCategoryAssignments"'));
  });

  it('gives a role mapping that could manage categories the right to manage tags, once', () => {
    expect(sql).toMatch(/WHERE "configKey" = 'AUTH_ROLE_PERMISSIONS'/);
    expect(sql).toMatch(/jsonb_agg\(DISTINCT CASE WHEN p = 'data\.write\.categories' THEN 'data\.write\.tags' ELSE p END\)/);
    // Only a mapping that is a JSON object is rewritten; anything else is left alone.
    expect(sql).toMatch(/AND jsonb_typeof\("configValue"::jsonb\) = 'object'/);
  });
});
