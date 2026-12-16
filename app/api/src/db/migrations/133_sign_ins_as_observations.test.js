// Static checks on migration 133. What it does to real rows (which row becomes
// what, and that the next crawl lands on the copied rows) is verified against
// PostgreSQL in contract-tests/signInMigration.contract.test.js.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { activityRowKey } from '../../ingest/activityKeys.js';
import { SIGN_IN_DETAIL_TIMESTAMPS, SIGN_IN, LAST_KNOWN } from '../../lib/signInActivity.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, '133_sign_ins_as_observations.sql'), 'utf8');
const statements = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');

const OBSERVATION_COLUMNS = new Set(['lastObservedAt']);
const keyOf = (row) => activityRowKey(
  { activityType: SIGN_IN, observationKind: LAST_KNOWN, ...row }, OBSERVATION_COLUMNS);

describe('migration 133: sign-ins as observations', () => {
  it('derives the id of an account\'s own row the way the ingest does', () => {
    // The literal tail in the SQL must be the ingest's key for such a row. If the
    // two disagree, the next crawl adds a second row beside every copied one.
    const { namespace, key } = keyOf({ systemId: 7, principalId: 'P', outcome: 'Success' });
    expect(`${namespace}:${key}`).toBe('activity-observations:7|P|||SignIn|Success|LastKnown|');
    expect(statements).toContain(
      `md5('activity-observations:' || own."systemId" || '|' || own."principalId" || '|||SignIn|Success|LastKnown|')::uuid`);
  });

  it('derives the id of a sign-in to an application the way the ingest does, per outcome', () => {
    const { key } = keyOf({ systemId: 7, principalId: 'P', resourceId: 'R', outcome: 'Failure' });
    expect(key).toBe('7|P||R|SignIn|Failure|LastKnown|');
    expect(statements).toMatch(
      /md5\('activity-observations:' \|\| p\."systemId" \|\| '\|' \|\| pa\."principalId" \|\| '\|\|' \|\| pa\."resourceId"\s+\|\| '\|SignIn\|' \|\| o\."outcome" \|\| '\|LastKnown\|'\)::uuid/);
  });

  it('keeps the separate timestamps under the names the readers use', () => {
    for (const key of SIGN_IN_DETAIL_TIMESTAMPS) {
      expect(statements).toContain(`'${key}', pa."${key}"`);
    }
  });

  it('never overwrites a row a crawler already wrote to the new table', () => {
    expect(statements.match(/ON CONFLICT \("id"\) DO NOTHING;/g)).toHaveLength(2);
  });

  it('survives a timestamp in extendedAttributes that is no timestamp', () => {
    expect(statements).toContain('EXCEPTION WHEN others THEN');
    expect(statements).not.toMatch(/->>'last\w+'\)?::timestamptz/);
  });

  it('removes the old table only after both copies', () => {
    const drop = statements.indexOf('DROP TABLE "PrincipalActivity";');
    expect(drop).toBeGreaterThan(statements.lastIndexOf('INSERT INTO "ActivityObservations"'));
    expect(statements.match(/DROP TABLE/g)).toHaveLength(1);
  });
});
