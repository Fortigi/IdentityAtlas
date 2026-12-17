import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { CONTEXT_TARGET_TYPES } from '../../ingest/validation.js';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '138_contexts_no_system_kind.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

// The three CHECKs migration 018 put on the kind of a context, its members and
// its plugins, each replaced under the name PostgreSQL gave the original.
const CHECKS = [
  ['ContextMembers', 'memberType'],
  ['Contexts', 'targetType'],
  ['ContextAlgorithms', 'targetType'],
];

describe('migration 138 — systems are no kind of context member', () => {
  it.each(CHECKS)('replaces the %s.%s CHECK with the kinds the ingest accepts', (table, column) => {
    const name = `${table}_${column}_check`;
    expect(sql).toContain(`ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${name}";`);
    const added = sql.match(new RegExp(`ADD CONSTRAINT "${name}"\\s+CHECK \\("${column}" IN \\(([^)]*)\\)\\)`));
    expect(added).not.toBeNull();
    // The same list as the shared vocabulary, so the database and the ingest agree.
    expect(added[1].split(',').map(v => v.trim().replace(/'/g, ''))).toEqual(CONTEXT_TARGET_TYPES);
    expect(added[1]).not.toContain('System');
  });

  it('removes the rows that used the kind before the CHECKs are tightened', () => {
    const firstCheck = sql.indexOf('ADD CONSTRAINT');
    for (const stmt of [
      `DELETE FROM "ContextMembers" WHERE "memberType" = 'System';`,
      `DELETE FROM "Contexts" WHERE "targetType" = 'System';`,
      `DELETE FROM "ContextAlgorithms" WHERE "targetType" = 'System';`,
    ]) {
      const at = sql.indexOf(stmt);
      expect(at).toBeGreaterThan(-1);
      expect(at).toBeLessThan(firstCheck);
    }
  });

  // Deleting System contexts queues the deferred cycle check (migration 059);
  // PostgreSQL refuses ALTER TABLE on a table with pending trigger events.
  it('runs the queued trigger checks after the deletes and before the first ALTER TABLE', () => {
    const immediate = sql.indexOf('SET CONSTRAINTS ALL IMMEDIATE;');
    expect(immediate).toBeGreaterThan(sql.lastIndexOf('DELETE FROM'));
    expect(immediate).toBeLessThan(sql.indexOf('ALTER TABLE'));
  });

  it('lifts a unit of another kind out from under a System context before deleting it', () => {
    const lift = sql.indexOf('SET "parentContextId" = NULL');
    expect(lift).toBeGreaterThan(-1);
    expect(lift).toBeLessThan(sql.indexOf(`DELETE FROM "Contexts"`));
    expect(sql).toMatch(/AND p\."targetType" = 'System'\s+AND c\."targetType" <> 'System';/);
  });
});
