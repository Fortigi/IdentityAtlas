import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { OWNER_SOURCES } from '../../lib/businessRoleOwners.js';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '140_governance_column_names.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 140 — governance column names the ontology can describe', () => {
  it.each([
    ['AssignmentRequests', 'requestStatus', 'requestStateDetail'],
    ['BusinessRoleOwners', 'addedBy', 'ownerSource'],
  ])('renames %s.%s to %s only while the old column is there, so a rerun is harmless', (table, from, to) => {
    const guard = new RegExp(`table_name = '${table}' AND column_name = '${from}'\\) THEN\\s+ALTER TABLE "${table}" RENAME COLUMN "${from}" TO "${to}";`);
    expect(sql).toMatch(guard);
  });

  it.each(['isValidationOnly', 'schedule', 'accessPackage', 'syncBatchId'])('drops the never-written request column %s', (column) => {
    expect(sql).toContain(`ALTER TABLE "AssignmentRequests" DROP COLUMN IF EXISTS "${column}";`);
  });

  it('keeps the owner-source CHECK, under the new name, with the words the code writes', () => {
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS "BusinessRoleOwners_addedBy_check";');
    const added = sql.match(/ADD CONSTRAINT "BusinessRoleOwners_ownerSource_check"\s+CHECK \("ownerSource" IN \(([^)]*)\)\)/);
    expect(added).not.toBeNull();
    expect(added[1].split(',').map(v => v.trim().replace(/'/g, ''))).toEqual([...OWNER_SOURCES]);
    // The constraint is replaced after the column it checks has its new name.
    expect(sql.indexOf('ADD CONSTRAINT')).toBeGreaterThan(sql.indexOf('RENAME COLUMN "addedBy" TO "ownerSource"'));
  });
});
