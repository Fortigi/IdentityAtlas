// Static checks on migration 131. That the ingest writes these tables, that a
// repeated period lands on the same rows and that the CHECKs refuse what they must
// is verified against PostgreSQL in contract-tests/activityIngest.contract.test.js.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { ACTIVITY_TYPES, ACTIVITY_OUTCOMES, OBSERVATION_KINDS } from '../../ingest/validation.js';
import { DEFAULT_OUTCOME } from '../../ingest/activityKeys.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, '131_activity_observations.sql'), 'utf8');
const statements = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');
const tableSql = (table) => statements.match(new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\n\\);`))[1];
const allowed = (table, column) => tableSql(table)
  .match(new RegExp(`CHECK \\("${column}" IN \\(([^)]*)\\)\\)`))[1]
  .split(',').map(s => s.trim().replace(/'/g, ''));

describe('migration 131: activity observations and coverage', () => {
  it('allows exactly the activity types, outcomes and kinds ingest accepts, on both tables', () => {
    expect(allowed('ActivityObservations', 'activityType')).toEqual(ACTIVITY_TYPES);
    expect(allowed('ActivityObservations', 'outcome')).toEqual(ACTIVITY_OUTCOMES);
    expect(allowed('ActivityObservations', 'observationKind')).toEqual(OBSERVATION_KINDS);
    expect(allowed('ActivityCoverage', 'activityType')).toEqual(ACTIVITY_TYPES);
    expect(allowed('ActivityCoverage', 'observationKind')).toEqual(OBSERVATION_KINDS);
  });

  it('defaults the outcome to the one the ingest derives ids with', () => {
    expect(tableSql('ActivityObservations')).toContain(`"outcome"         TEXT NOT NULL DEFAULT '${DEFAULT_OUTCOME}'`);
  });

  it('leaves the id to the ingest: no generated default on either table', () => {
    for (const table of ['ActivityObservations', 'ActivityCoverage']) {
      expect(tableSql(table)).toMatch(/"id"\s+UUID PRIMARY KEY,/);
    }
    expect(statements).not.toMatch(/gen_random_uuid/);
  });

  it('removes a system\'s rows with the system, and names no account or resource by foreign key', () => {
    for (const table of ['ActivityObservations', 'ActivityCoverage']) {
      expect(tableSql(table)).toMatch(/"systemId"\s+INTEGER NOT NULL REFERENCES "Systems"\("id"\) ON DELETE CASCADE/);
      expect(tableSql(table)).not.toMatch(/REFERENCES "(Principals|Resources)"/);
    }
  });

  it('requires an actor or a target, and a period exactly when the kind has one', () => {
    expect(tableSql('ActivityObservations')).toContain('CHECK (num_nonnulls("principalId", "actorRef", "resourceId") >= 1)');
    expect(tableSql('ActivityObservations')).toContain(`CHECK (("observationKind" = 'LastKnown') = ("periodStart" IS NULL))`);
  });

  it('only creates: no existing table or row is touched', () => {
    expect(statements).not.toMatch(/ALTER TABLE|UPDATE |DELETE FROM|INSERT INTO|DROP /);
  });
});
