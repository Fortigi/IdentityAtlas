import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '126_saved_matrix_health.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 126 — does a saved matrix still work', () => {
  it('holds one check per saved matrix, which the upsert relies on', () => {
    expect(sql).toContain('"savedFilterId"   UUID PRIMARY KEY REFERENCES "SavedMatrixFilters" ("id") ON DELETE CASCADE');
  });

  it('keeps the check off the matrix row, so checking is never a change to the matrix', () => {
    expect(sql).not.toMatch(/ALTER TABLE "SavedMatrixFilters"/);
  });

  it('leaves the counts empty when a check could not count, rather than claiming zero', () => {
    expect(sql).toMatch(/"subjectCount"\s+INTEGER,/);
    expect(sql).toMatch(/"resourceCount"\s+INTEGER,/);
  });

  it('starts with no problems and remembers which version of the matrix it looked at', () => {
    expect(sql).toContain(`"problems"        JSONB NOT NULL DEFAULT '[]'::jsonb`);
    expect(sql).toMatch(/"matrixUpdatedAt" TIMESTAMPTZ,/);
  });
});
