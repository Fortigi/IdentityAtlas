import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '123_derived_group_grant_assignments.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 123 — derived group-grant assignments', () => {
  it('adds the flag as a non-null boolean defaulting to false, so every existing row stays a source row', () => {
    expect(sql).toContain('ALTER TABLE "ResourceAssignments" ADD COLUMN IF NOT EXISTS "derived" boolean NOT NULL DEFAULT false;');
  });

  it('indexes only the derived rows, by the pair the derivation diffs on', () => {
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS "ix_RA_derived"\s+ON "ResourceAssignments" \("resourceId", "principalId"\)\s+WHERE "derived";/);
  });

  it('changes nothing else', () => {
    const statements = sql.split(';').map(s => s.trim()).filter(Boolean);
    expect(statements).toHaveLength(2);
  });
});
