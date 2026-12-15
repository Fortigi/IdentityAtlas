// Contract test — the CHECK constraints that copy a closed vocabulary agree
// with it, against real PostgreSQL (#1886 D8′, slice 1b of #1695).
//
// A `col IN (…)` CHECK is the one copy of a vocabulary a code change cannot fix:
// a deployed database keeps refusing the new value until a migration recreates
// the constraint. So adding a value to the vocabulary has to fail HERE, naming
// the column and saying a migration must be written.
//
// Scope, deliberately: only the columns that ALREADY have a CHECK
// (CHECK_SITES). This slice adds none, and a column with no CHECK is a legal
// state, not a gap — ResourceRelationships.relationshipType is asserted as an
// explicit green "no CHECK: fine" case rather than skipped.
//
// The comparison itself is src/ontology/vocabularyCopies.js (unit-tested); this
// file only feeds it rows from pg_constraint. Every write runs inside a
// transaction that is rolled back: the simulated disagreement is a DDL change to
// a shared table, which no other contract-test file may ever see.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import {
  CHECK_SITES, UNCHECKED_COLUMNS, VOCABULARIES, compareCheck,
} from '../src/ontology/vocabularyCopies.js';
import { DB_SCHEMA_QUERIES, parseInListCheck } from '../src/ontology/checks/dbSchema.js';
import { inRollback } from './rollback.js';

let pool;

beforeAll(() => { pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL }); });
afterAll(async () => { await pool?.end(); });

const TABLES = [...new Set([...CHECK_SITES, ...UNCHECKED_COLUMNS].map(s => s.table))];

/** Every CHECK definition on the inventoried tables, as PostgreSQL renders it. */
async function constraintDefs(client = pool) {
  return (await client.query(DB_SCHEMA_QUERIES.constraints, [TABLES])).rows;
}

/** The IN-list PostgreSQL enforces for one column, or null when it has no CHECK. */
function inListFor(rows, { table, column }) {
  for (const row of rows.filter(r => r.table_name === table)) {
    const parsed = parseInListCheck(row.definition);
    if (parsed?.column === column) return parsed.values;
  }
  return null;
}

// The same catalog rows as DB_SCHEMA_QUERIES.constraints, plus the constraint's
// own name — which the simulations need in order to put it back.
const NAMED_CONSTRAINTS = `SELECT k.conname, pg_get_constraintdef(k.oid) AS definition
                             FROM pg_constraint k
                             JOIN pg_class c ON c.oid = k.conrelid
                             JOIN pg_namespace n ON n.oid = c.relnamespace
                            WHERE k.contype = 'c' AND n.nspname = 'public' AND c.relname = $1`;

/** The name of the CHECK PostgreSQL enforces for one column. */
async function constraintNameFor(client, { table, column }) {
  const { rows } = await client.query(NAMED_CONSTRAINTS, [table]);
  return rows.find(r => parseInListCheck(r.definition)?.column === column)?.conname ?? null;
}

describe('CHECK constraints ↔ the closed vocabularies', () => {
  it('admits exactly the vocabulary on every column that has a CHECK', async () => {
    const rows = await constraintDefs();
    // Guard against a vacuous pass: the catalog query must really see the schema.
    expect(new Set(rows.map(r => r.table_name)).size, 'no CHECK constraints found at all').toBeGreaterThan(0);

    const failures = [];
    for (const site of CHECK_SITES) {
      const values = inListFor(rows, site);
      expect(
        values,
        `${site.table}.${site.column} is inventoried as having a CHECK (${site.migration}) but the database has `
        + 'none. If a migration dropped it on purpose, move the entry to UNCHECKED_COLUMNS in '
        + 'src/ontology/vocabularyCopies.js.',
      ).not.toBeNull();
      const failure = compareCheck(site, values);
      if (failure) failures.push(failure);
    }
    expect(failures, `a CHECK constraint and its vocabulary disagree:\n${failures.join('\n')}`).toEqual([]);
  });

  it('is fine with a closed-vocabulary column that has no CHECK', async () => {
    const rows = await constraintDefs();
    for (const site of UNCHECKED_COLUMNS) {
      // Asserted, not skipped: the "no CHECK" branch is a real green case, and
      // this slice must not have added one.
      expect(inListFor(rows, site), `${site.table}.${site.column} gained a CHECK — ${site.reason}`).toBeNull();
      expect(compareCheck({ ...site, migration: 'n/a' }, null)).toBe('');
    }
  });

  it('fails on a CHECK that disagrees, naming the column and the migration to write', async () => {
    const site = CHECK_SITES.find(s => s.table === 'PrincipalRelationships');
    const narrowed = VOCABULARIES[site.vocabulary].values.filter(v => v !== 'SyncedFrom');

    const failure = await inRollback(pool, async (client) => {
      const name = await constraintNameFor(client, site);
      expect(name, 'no CHECK to narrow — the green case above should have caught this').not.toBeNull();
      await client.query(`ALTER TABLE "${site.table}" DROP CONSTRAINT "${name}"`);
      await client.query(
        `ALTER TABLE "${site.table}" ADD CONSTRAINT "${name}" CHECK ("${site.column}" IN (${narrowed.map(v => `'${v}'`).join(', ')}))`,
      );
      return compareCheck(site, inListFor(await constraintDefs(client), site));
    });

    expect(failure).toContain('PrincipalRelationships.relationshipType');
    expect(failure).toContain('only in the vocabulary: SyncedFrom');
    expect(failure).toContain('A MIGRATION MUST BE WRITTEN');
    expect(failure).toContain(site.migration);
  });

  it('fails on a CHECK that admits a value the vocabulary does not have', async () => {
    const site = CHECK_SITES.find(s => s.table === 'PrincipalRelationships');
    const widened = [...VOCABULARIES[site.vocabulary].values, 'Custodian'];

    const failure = await inRollback(pool, async (client) => {
      const name = await constraintNameFor(client, site);
      await client.query(`ALTER TABLE "${site.table}" DROP CONSTRAINT "${name}"`);
      await client.query(
        `ALTER TABLE "${site.table}" ADD CONSTRAINT "${name}" CHECK ("${site.column}" IN (${widened.map(v => `'${v}'`).join(', ')}))`,
      );
      return compareCheck(site, inListFor(await constraintDefs(client), site));
    });

    expect(failure).toContain('only in the CHECK: Custodian');
    expect(failure).not.toContain('only in the vocabulary:');
  });

  it('leaves the schema exactly as it found it', async () => {
    // The two simulations above ran DDL on a shared table; DDL is transactional
    // in PostgreSQL, so ROLLBACK must have put every constraint back.
    const rows = await constraintDefs();
    for (const site of CHECK_SITES) {
      expect(compareCheck(site, inListFor(rows, site)), `${site.table}.${site.column} was left altered`).toBe('');
    }
    for (const site of UNCHECKED_COLUMNS) expect(inListFor(rows, site)).toBeNull();
  });
});
