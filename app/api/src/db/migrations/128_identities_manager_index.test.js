import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '128_identities_manager_index.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 128 — index on a person\'s manager', () => {
  it('indexes "managerIdentityId" on Identities, only where a manager is set, and can run twice', () => {
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS "ix_Identities_managerIdentityId"\s+ON "Identities" \("managerIdentityId"\)\s+WHERE "managerIdentityId" IS NOT NULL;/);
  });

  it('only adds an index: no table or data change', () => {
    expect(sql.match(/CREATE INDEX/g)).toHaveLength(1);
    expect(sql).not.toMatch(/ALTER TABLE|UPDATE|DELETE|DROP/i);
  });
});
