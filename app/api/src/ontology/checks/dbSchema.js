// Agreement between the ontology and a migrated PostgreSQL schema.
//
// Pure: it takes rows from information_schema.columns and pg_constraint (the
// contract test queries a real database migrated from scratch and passes them
// in), so the comparison itself is unit-tested without a database.
//
//   - every column of every core table is described, with the same SQL type;
//   - every described column exists;
//   - every `col IN (…)` CHECK constraint on a core table admits exactly the
//     closed list the ontology declares for that column.
//
// A CHECK the IN-list parser cannot read is NOT silently skipped (#1886). Every
// constraint on a core table lands in exactly one of four categories — see
// classifyCheck() for the test and the reasoning behind each.

import { columnsOf, tableClasses, valueSetFor } from '../model.js';

const err = (code, subject, message) => ({ code, subject, message });

// pg_get_constraintdef renders `"col" IN ('a','b')` as
//   CHECK (("col" = ANY (ARRAY['a'::text, 'b'::text])))
// (unquoted for an all-lowercase column). NOT IN renders as `<> ALL (…)` and is
// a deny-list, which says nothing about the allowed values, so it is skipped.
const IN_LIST = /^CHECK \(\(+"?([A-Za-z_][A-Za-z0-9_]*)"?\s*=\s*ANY\s*\(+ARRAY\[(.*)\]\)+.*$/;

// A deny-list: `NOT IN` renders as `<> ALL (ARRAY[…])`. Matched as a substring
// because migrations 054/058 wrap theirs in `("col" IS NULL OR …)`, which an
// anchored pattern would miss.
const DENY_LIST = '<> ALL (ARRAY[';

// The marker of a *value* statement the parser could not read: an array literal
// holding quoted strings. A structural CHECK (an XOR, a not-self, a range, a
// jsonb shape) has no array literal at all, and a numeric one is not a closed
// vocabulary — every closed list the ontology declares is a list of strings, and
// "ReviewCampaigns"."intervalMonths" IN (1, 3, 6, 12) renders as ARRAY[1, 3, 6,
// 12]. So the string literals, not the array brackets alone, are the test.
const STRING_ARRAY = /ARRAY\[\s*'/;

/** Parse one constraint definition into { column, values } or null. */
export function parseInListCheck(definition) {
  const m = IN_LIST.exec(String(definition).trim());
  if (!m) return null;
  const values = [...m[2].matchAll(/'((?:[^']|'')*)'/g)].map(v => v[1].replace(/''/g, "'"));
  return values.length ? { column: m[1], values } : null;
}

/**
 * Which of the four kinds of CHECK this definition is:
 *   'allow-list'   — parses; compared with the ontology's closed list.
 *   'deny-list'    — a NOT IN; says nothing about the allowed values, skipped.
 *   'unparseable'  — a string value list the parser missed (e.g. a NULL-guarded
 *                    allow-list). Fails loudly so someone widens the parser.
 *   'structural'   — not a value statement (XOR, range, jsonb shape, numeric
 *                    list). Treated like "no CHECK on this column: fine".
 */
export function classifyCheck(definition) {
  const text = String(definition).trim();
  if (parseInListCheck(text)) return 'allow-list';
  if (text.includes(DENY_LIST)) return 'deny-list';
  return STRING_ARRAY.test(text) ? 'unparseable' : 'structural';
}

function sameSet(a, b) {
  return a.length === b.length && a.every(v => b.includes(v));
}

function checkColumns(model, cls, dbCols) {
  const out = [];
  const described = new Map(columnsOf(model, cls.local).map(p => [p.local, p]));
  for (const [name, type] of dbCols) {
    const subject = `${cls.table}.${name}`;
    if (name === cls.identifierColumn) {
      if (type !== cls.identifierSqlType) out.push(err('db-identifier-type', subject, `is ${type}, the ontology says ${cls.identifierSqlType}`));
      continue;
    }
    const prop = described.get(name);
    if (!prop) out.push(err('db-column-undescribed', subject, `exists in the database (${type}) but ia:${cls.local} has no column property "${name}"`));
    else if (prop.sqlType !== type) out.push(err('db-column-type', subject, `is ${type} in the database, ia:${name} says ${prop.sqlType}`));
  }
  for (const name of described.keys()) {
    if (!dbCols.has(name)) out.push(err('db-column-missing', `${cls.table}.${name}`, `ia:${name} is described for ia:${cls.local} but the table has no such column`));
  }
  if (cls.identifierColumn && !dbCols.has(cls.identifierColumn)) {
    out.push(err('db-column-missing', `${cls.table}.${cls.identifierColumn}`, 'the identifier column does not exist'));
  }
  return out;
}

function checkConstraints(model, cls, constraints) {
  const out = [];
  for (const { definition, name } of constraints) {
    const kind = classifyCheck(definition);
    if (kind === 'deny-list' || kind === 'structural') continue;
    if (kind === 'unparseable') {
      out.push(err('db-check-unparseable', `${cls.table}.${name ?? '(unnamed)'}`, `states a list of values this check cannot read, so it is neither compared nor safely ignored: ${String(definition).trim()}. Widen parseInListCheck in src/ontology/checks/dbSchema.js to cover this form.`));
      continue;
    }
    const parsed = parseInListCheck(definition);
    const subject = `${cls.table}.${parsed.column}`;
    const declared = valueSetFor(model, cls.local, parsed.column);
    if (declared === null) {
      out.push(err('db-check-not-in-ontology', subject, `the database admits only [${parsed.values.join(', ')}] but the ontology declares no closed list`));
    } else if (!sameSet(declared, parsed.values)) {
      out.push(err('db-check-mismatch', subject, `the database admits [${parsed.values.join(', ')}], the ontology declares [${declared.join(', ')}] — write a migration altering this CHECK`));
    }
  }
  return out;
}

/**
 * @param model        buildModel() result
 * @param columns      rows { table_name, column_name, data_type }
 * @param constraints  rows { table_name, constraint_name, definition } (CHECKs)
 */
export function compareDbSchema(model, columns, constraints) {
  const out = [];
  for (const cls of tableClasses(model)) {
    const dbCols = new Map(columns.filter(c => c.table_name === cls.table).map(c => [c.column_name, c.data_type]));
    if (dbCols.size === 0) { out.push(err('db-table-missing', cls.table, `ia:${cls.local} maps to a table that does not exist`)); continue; }
    out.push(...checkColumns(model, cls, dbCols));
    out.push(...checkConstraints(model, cls, constraints
      .filter(c => c.table_name === cls.table)
      .map(c => ({ definition: c.definition, name: c.constraint_name }))));
  }
  return out;
}

/** The two catalog queries the comparison needs, for a given list of tables. */
export const DB_SCHEMA_QUERIES = {
  columns: `SELECT table_name, column_name, data_type
              FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = ANY($1)`,
  constraints: `SELECT c.relname AS table_name, k.conname AS constraint_name,
                       pg_get_constraintdef(k.oid) AS definition
                  FROM pg_constraint k
                  JOIN pg_class c ON c.oid = k.conrelid
                  JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE k.contype = 'c' AND n.nspname = 'public' AND c.relname = ANY($1)`,
};
