import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '125_saved_matrix_opens.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 125 — who opened a saved matrix', () => {
  it('keeps the usage in a table of its own, so an open is never a change to the matrix', () => {
    expect(sql).toContain('CREATE TABLE "SavedMatrixOpens"');
    // No column lands on the matrix row: that row carries the history trigger.
    expect(sql).not.toMatch(/ALTER TABLE "SavedMatrixFilters"/);
  });

  it('goes with its matrix when the matrix is deleted', () => {
    expect(sql).toContain('"savedFilterId" UUID NOT NULL REFERENCES "SavedMatrixFilters" ("id") ON DELETE CASCADE');
  });

  it('holds one row per matrix and person, which is what the upsert relies on', () => {
    expect(sql).toContain('UNIQUE ("savedFilterId", "userKey")');
  });
});
