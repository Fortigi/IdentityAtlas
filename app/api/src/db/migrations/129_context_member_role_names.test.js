import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '129_context_member_role_names.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 129 — role names of context members', () => {
  it('adds one nullable JSONB column to ContextMembers', () => {
    expect(sql).toMatch(/ALTER TABLE "ContextMembers" ADD COLUMN IF NOT EXISTS "roleNames" JSONB;/);
  });

  it('rewrites no rows: no default, no NOT NULL, no backfill', () => {
    expect(sql).not.toMatch(/DEFAULT|NOT NULL|UPDATE|INSERT/i);
  });

  it('touches nothing else', () => {
    expect(sql.match(/ALTER TABLE/g)).toHaveLength(1);
    expect(sql).not.toMatch(/CREATE|DROP/i);
  });
});
