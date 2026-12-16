// Static checks on migration 132. That the ingest writes the column and that the
// CHECK refuses what it must is verified against PostgreSQL in
// contract-tests/activityIngest.contract.test.js.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { ACTIVITY_TYPES } from '../../ingest/validation.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, '132_resource_enabled_activities.sql'), 'utf8');
const statements = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');

describe('migration 132: enabledActivities on Resources', () => {
  it('allows exactly the activity types ingest accepts', () => {
    const list = statements.match(/"enabledActivities" <@ '(\[[^\]]*\])'::jsonb/)[1];
    expect(JSON.parse(list)).toEqual(ACTIVITY_TYPES);
  });

  it('refuses a value that is not a list: a bare string would otherwise pass the containment test', () => {
    expect(statements).toContain(`jsonb_typeof("enabledActivities") = 'array'`);
    expect(statements).toContain('"enabledActivities" IS NULL OR (');
  });

  it('adds a nullable column without a default, so no existing row is rewritten', () => {
    expect(statements).toContain('ALTER TABLE "Resources" ADD COLUMN IF NOT EXISTS "enabledActivities" JSONB;');
    expect(statements).not.toMatch(/DEFAULT|NOT NULL|UPDATE |DELETE FROM|INSERT INTO/);
  });

  it('does not scan the table for the check, and can run twice', () => {
    expect(statements).toMatch(/\)\) NOT VALID;/);
    expect(statements.indexOf('DROP CONSTRAINT IF EXISTS "ck_Resources_enabledActivities"'))
      .toBeLessThan(statements.indexOf('ADD CONSTRAINT "ck_Resources_enabledActivities"'));
  });
});
