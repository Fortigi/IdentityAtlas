// Static checks on migration 126. That a SyncedFrom row is accepted (and an unknown
// type still refused) by the live constraint is verified against PostgreSQL in
// contract-tests/syncedAccounts.contract.test.js.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { PRINCIPAL_RELATIONSHIP_TYPES } from '../../ingest/validation.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, '127_principal_relationship_synced_from.sql'), 'utf8');
const statements = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');

describe('migration 126 — SyncedFrom principal relationships', () => {
  it('allows exactly the types ingest accepts', () => {
    const allowed = statements.match(/CHECK \("relationshipType" IN \(([^)]*)\)\)/)[1]
      .split(',').map(s => s.trim().replace(/'/g, ''));
    expect(allowed).toEqual(PRINCIPAL_RELATIONSHIP_TYPES);
  });

  it('replaces the constraint and touches no data', () => {
    expect(statements).toMatch(/DROP CONSTRAINT IF EXISTS "PrincipalRelationships_type_check"/);
    expect(statements).not.toMatch(/UPDATE |DELETE FROM|INSERT INTO|DROP TABLE/);
  });
});
