import { describe, it, expect } from 'vitest';
import { compareDbSchema, parseInListCheck, classifyCheck, DB_SCHEMA_QUERIES } from './dbSchema.js';
import { modelOf } from '../__tests__/miniOntology.js';

describe('parseInListCheck', () => {
  // The exact strings pg_get_constraintdef produced for this schema (PostgreSQL 16).
  it('parses a quoted camelCase column', () => {
    expect(parseInListCheck(`CHECK (("assignmentType" = ANY (ARRAY['Direct'::text, 'Indirect'::text, 'Eligible'::text])))`))
      .toEqual({ column: 'assignmentType', values: ['Direct', 'Indirect', 'Eligible'] });
  });

  it('parses an unquoted lowercase column and a NOT VALID suffix', () => {
    expect(parseInListCheck(`CHECK ((origin = ANY (ARRAY['Automatic'::text, 'Requested'::text, 'Discovered'::text]))) NOT VALID`))
      .toEqual({ column: 'origin', values: ['Automatic', 'Requested', 'Discovered'] });
  });

  it('unescapes a doubled quote inside a value', () => {
    expect(parseInListCheck(`CHECK ((kind = ANY (ARRAY['it''s'::text])))`)).toEqual({ column: 'kind', values: ["it's"] });
  });

  // A bare numeric IN-list reaches the regex but yields no string values. It is
  // not a closed vocabulary (every list the ontology declares is of strings), so
  // "no values" must read as "not a value list", not as an empty one.
  it('returns null for an array of numbers', () => {
    expect(parseInListCheck(`CHECK (("intervalMonths" = ANY (ARRAY[1, 3, 6, 12])))`)).toBeNull();
    expect(classifyCheck(`CHECK (("intervalMonths" = ANY (ARRAY[1, 3, 6, 12])))`)).toBe('structural');
  });

  it('ignores deny-lists and other expressions', () => {
    expect(parseInListCheck(`CHECK ((("resourceType" IS NULL) OR ("resourceType" <> ALL (ARRAY['EntraGroup'::text]))))`)).toBeNull();
    expect(parseInListCheck(`CHECK ((((("principalId" IS NOT NULL))::integer + (("identityId" IS NOT NULL))::integer) = 1))`)).toBeNull();
    expect(parseInListCheck(`CHECK ((("directorySystemId" IS NULL) OR ("directorySystemId" <> id)))`)).toBeNull();
  });
});

// Every CHECK on a core table lands in exactly one of four categories, and the
// one that used to be skipped in silence ('unparseable') now fails. The strings
// below are what PostgreSQL 16 renders for the migrations named beside them, so
// a real structural constraint can never be mistaken for a value statement.
describe('classifyCheck', () => {
  const cases = [
    ['allow-list', '054', `CHECK (("assignmentType" = ANY (ARRAY['Direct'::text, 'Indirect'::text, 'Eligible'::text])))`],
    ['allow-list', '082', `CHECK ((origin = ANY (ARRAY['Automatic'::text, 'Requested'::text]))) NOT VALID`],
    ['deny-list', '054/058', `CHECK ((("resourceType" IS NULL) OR ("resourceType" <> ALL (ARRAY['EntraGroup'::text, 'EntraRole'::text]))))`],
    // A NULL-guarded allow-list: the regex misses it, so before #1886 it was
    // skipped and the column went unguarded. It is the class this category exists for.
    ['unparseable', 'hypothetical', `CHECK ((("relationshipType" IS NULL) OR ("relationshipType" = ANY (ARRAY['Owner'::text, 'Sponsor'::text]))))`],
    ['unparseable', 'hypothetical', `CHECK ((lower("assignmentType") = ANY (ARRAY['direct'::text])))`],
    ['structural', '036', `CHECK ((((("principalId" IS NOT NULL))::integer + (("identityId" IS NOT NULL))::integer) = 1))`],
    ['structural', '070', `CHECK ((("directorySystemId" IS NULL) OR ("directorySystemId" <> id)))`],
    ['structural', '095', `CHECK (("contextId" <> "relatedContextId"))`],
    ['structural', '099', `CHECK ((("confidence" >= (0)::numeric) AND ("confidence" <= (1)::numeric)))`],
    ['structural', '103', `CHECK (((("requestStatus" = 'open'::text)) = ("closedAt" IS NULL)))`],
    ['structural', '116', `CHECK ((jsonb_typeof("snapshot") = 'object'::text))`],
    ['structural', '116', `CHECK (("signedOff" OR (btrim("notes") <> ''::text)))`],
    ['structural', '121', `CHECK ((btrim("name") <> ''::text))`],
    ['structural', '121', `CHECK (((jsonb_typeof("steps") = 'array'::text) AND (jsonb_array_length("steps") >= 1) AND ("steps" <@ '["ownership", "lifecycle"]'::jsonb)))`],
    // The one numeric IN-list on a core table. An integer range is not a closed
    // vocabulary (every list the ontology declares is of strings), so the quoted
    // elements — not the ARRAY brackets — are what marks a value statement.
    ['structural', '121', `CHECK ((("intervalMonths" IS NULL) OR ("intervalMonths" = ANY (ARRAY[1, 3, 6, 12]))))`],
    ['structural', '121', `CHECK ((num_nonnulls("resourceId", "contextId") = 1))`],
  ];

  it.each(cases)('calls the %s of migration %s what it is', (expected, _migration, definition) => {
    expect(classifyCheck(definition), definition).toBe(expected);
  });
});

// A database that matches the mini ontology exactly.
function cleanDb() {
  const col = (table_name, column_name, data_type) => ({ table_name, column_name, data_type });
  return {
    columns: [
      col('Systems', 'id', 'integer'), col('Systems', 'displayName', 'text'),
      col('Principals', 'id', 'uuid'), col('Principals', 'displayName', 'text'), col('Principals', 'systemId', 'integer'), col('Principals', 'principalType', 'text'),
      col('Resources', 'id', 'uuid'), col('Resources', 'displayName', 'text'), col('Resources', 'systemId', 'integer'), col('Resources', 'resourceType', 'text'),
      col('ResourceRelationships', 'parentResourceId', 'uuid'), col('ResourceRelationships', 'childResourceId', 'uuid'), col('ResourceRelationships', 'relationshipType', 'text'),
      col('ResourceAssignments', 'principalId', 'uuid'), col('ResourceAssignments', 'resourceId', 'uuid'), col('ResourceAssignments', 'assignmentType', 'text'),
    ],
    constraints: [
      { table_name: 'ResourceAssignments', constraint_name: 'ck_assignmentType', definition: `CHECK (("assignmentType" = ANY (ARRAY['Direct'::text, 'Eligible'::text])))` },
      { table_name: 'ResourceRelationships', constraint_name: 'ck_relationshipType', definition: `CHECK (("relationshipType" = ANY (ARRAY['HasOwnership'::text, 'Contains'::text])))` },
    ],
  };
}
const run = (db) => compareDbSchema(modelOf(), db.columns, db.constraints).map(f => `${f.code} ${f.subject}`);

describe('compareDbSchema', () => {
  it('finds nothing when the database matches (CHECK order does not matter)', () => {
    expect(compareDbSchema(modelOf(), cleanDb().columns, cleanDb().constraints)).toEqual([]);
  });

  it('fails on a column the ontology does not describe', () => {
    const db = cleanDb();
    db.columns.push({ table_name: 'Principals', column_name: 'nickname', data_type: 'text' });
    expect(run(db)).toEqual(['db-column-undescribed Principals.nickname']);
  });

  it('fails on a column whose type differs', () => {
    const db = cleanDb();
    db.columns.find(c => c.table_name === 'Resources' && c.column_name === 'systemId').data_type = 'bigint';
    expect(run(db)).toEqual(['db-column-type Resources.systemId']);
  });

  it('fails on a described column the table lacks', () => {
    const db = cleanDb();
    db.columns = db.columns.filter(c => !(c.table_name === 'Principals' && c.column_name === 'principalType'));
    expect(run(db)).toEqual(['db-column-missing Principals.principalType']);
  });

  it('checks the identifier column type and presence', () => {
    const db = cleanDb();
    db.columns.find(c => c.table_name === 'Systems' && c.column_name === 'id').data_type = 'uuid';
    expect(run(db)).toEqual(['db-identifier-type Systems.id']);
    const gone = cleanDb();
    gone.columns = gone.columns.filter(c => !(c.table_name === 'Systems' && c.column_name === 'id'));
    expect(run(gone)).toEqual(['db-column-missing Systems.id']);
  });

  it('fails on a missing table', () => {
    const db = cleanDb();
    db.columns = db.columns.filter(c => c.table_name !== 'ResourceAssignments');
    db.constraints = db.constraints.filter(c => c.table_name !== 'ResourceAssignments');
    expect(run(db)).toEqual(['db-table-missing ResourceAssignments']);
  });

  // The database-side half of the required demonstration: a migration that
  // widens a relationship CHECK without an ontology definition fails.
  it('fails when a CHECK admits a relationship type the ontology does not define', () => {
    const db = cleanDb();
    db.constraints[1].definition = `CHECK (("relationshipType" = ANY (ARRAY['Contains'::text, 'HasOwnership'::text, 'Mirrors'::text])))`;
    expect(run(db)).toEqual(['db-check-mismatch ResourceRelationships.relationshipType']);
  });

  it('fails when a CHECK closes a column the ontology leaves open', () => {
    const db = cleanDb();
    db.constraints.push({ table_name: 'Resources', definition: `CHECK (("resourceType" = ANY (ARRAY['Group'::text])))` });
    expect(run(db)).toEqual(['db-check-not-in-ontology Resources.resourceType']);
  });

  // #1886: the amended message has to say what to do about the drift, not only
  // that there is drift — the reader's next step is a migration, nothing else.
  it('tells the reader to write a migration, naming both value lists', () => {
    const db = cleanDb();
    db.constraints[1].definition = `CHECK (("relationshipType" = ANY (ARRAY['Contains'::text, 'HasOwnership'::text, 'Mirrors'::text])))`;
    const [finding] = compareDbSchema(modelOf(), db.columns, db.constraints);
    expect(finding.subject).toBe('ResourceRelationships.relationshipType');
    expect(finding.message).toContain('the database admits [Contains, HasOwnership, Mirrors]');
    expect(finding.message).toContain('the ontology declares [');
    expect(finding.message).toMatch(/write a migration altering this CHECK$/);
  });

  // #1886: a value-list CHECK the parser cannot read used to be skipped in
  // silence, leaving the column unguarded with nothing to say so.
  it('fails on a value-list CHECK it cannot read, naming the table and the constraint', () => {
    const db = cleanDb();
    db.constraints.push({
      table_name: 'ResourceAssignments',
      constraint_name: 'ck_ResourceAssignments_assignmentType_nullable',
      definition: `CHECK ((("assignmentType" IS NULL) OR ("assignmentType" = ANY (ARRAY['Direct'::text]))))`,
    });
    const [finding] = compareDbSchema(modelOf(), db.columns, db.constraints).filter(f => f.code === 'db-check-unparseable');
    expect(finding.subject).toBe('ResourceAssignments.ck_ResourceAssignments_assignmentType_nullable');
    expect(finding.message).toContain(`"assignmentType" IS NULL`);
    expect(finding.message).toContain('parseInListCheck');
  });

  it('names an unparseable CHECK the catalog gave no name', () => {
    const db = cleanDb();
    db.constraints.push({ table_name: 'Principals', definition: `CHECK ((lower("principalType") = ANY (ARRAY['user'::text])))` });
    expect(run(db)).toEqual(['db-check-unparseable Principals.(unnamed)']);
  });

  it('skips a deny-list and a structural CHECK, exactly as it skips no CHECK at all', () => {
    const db = cleanDb();
    db.constraints.push(
      { table_name: 'Resources', constraint_name: 'ck_Resources_resourceType', definition: `CHECK ((("resourceType" IS NULL) OR ("resourceType" <> ALL (ARRAY['EntraGroup'::text, 'EntraRole'::text]))))` },
      { table_name: 'ResourceAssignments', constraint_name: 'ck_one_holder', definition: `CHECK ((((("principalId" IS NOT NULL))::integer + (("identityId" IS NOT NULL))::integer) = 1))` },
      { table_name: 'Systems', constraint_name: 'ck_Systems_not_self', definition: `CHECK ((("directorySystemId" IS NULL) OR ("directorySystemId" <> id)))` },
    );
    expect(run(db)).toEqual([]);
  });

  it('exposes the catalog queries the contract test runs', () => {
    expect(DB_SCHEMA_QUERIES.columns).toMatch(/information_schema\.columns/);
    expect(DB_SCHEMA_QUERIES.constraints).toMatch(/pg_get_constraintdef/);
    expect(DB_SCHEMA_QUERIES.constraints).toMatch(/contype = 'c'/);
    // The unparseable-CHECK message names the constraint, so the query must ask
    // for its name (coreOntology.contract.test.js passes catalog rows straight through).
    expect(DB_SCHEMA_QUERIES.constraints).toMatch(/k\.conname AS constraint_name/);
  });
});
