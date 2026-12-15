// The employment history as a report entity: one row per period an HR source
// gives for a person — the department, job title and manager they had from a
// date until a date ("EmploymentPeriods", migration 131).
//
// Every other entity but `change` answers "what is true now"; `change` answers
// "which access was added or removed". This one answers "where was this person,
// and under whom, when" — who used to be in a department, who moved between two
// of them, who reported to a manager before.
//
// NOT offered to the built-in language model (`modelFacing: false`), for the same
// reason as `context` (catalog.js): the entity list is part of its system prompt
// and reply grammar. It is in the definition editor and, with its reference, in
// what an assistant reads over MCP (mcp/tools/query.js). For the same reason no
// model-facing entity gets a relation to it: a person's periods are found from
// here (`person`), and a list of persons is carried to the next query with "in".
//
// SQL templates are constants, as everywhere in the catalog.

const col = (name) => (t) => `${t}."${name}"`;
const one = (table, column) => (outer, inner) => ({
  from: `"${table}" ${inner}`,
  where: `${inner}."id" = ${outer}."${column}"`,
});

// A period runs from validFrom up to, not including, validTo (empty: it still runs).
const isCurrent = (t) => `(${t}."validFrom" <= CURRENT_DATE AND (${t}."validTo" IS NULL OR ${t}."validTo" > CURRENT_DATE))`;
const hasEnded = (t) => `(${t}."validTo" IS NOT NULL AND ${t}."validTo" <= CURRENT_DATE)`;

// A source cuts a new period whenever ANYTHING changes (a title, a manager), so an
// ended period does not mean the person left the department. The neighbours say
// what actually changed: the same person's period, in the same source, that starts
// the day this one ends (`after`) or ends the day this one starts (`before`).
const neighbour = (t, column, side) => {
  const [mine, theirs] = side === 'after' ? ['validTo', 'validFrom'] : ['validFrom', 'validTo'];
  return `(SELECT ep_n."${column}" FROM "EmploymentPeriods" ep_n
          WHERE ep_n."identityId" = ${t}."identityId" AND ep_n."systemId" = ${t}."systemId" AND ep_n."${theirs}" = ${t}."${mine}"
          ORDER BY ep_n."id" LIMIT 1)`;
};
// Ended, and what follows differs (or nothing follows: the record ends).
const endedWithChangeOf = (column) => (t) => `(${hasEnded(t)} AND ${neighbour(t, column, 'after')} IS DISTINCT FROM ${t}."${column}")`;

export const EMPLOYMENT_PERIOD = {
  label: 'Employment period',
  table: 'EmploymentPeriods',
  // A period is a fact about a person, not a record with a page of its own.
  detailKind: null,
  modelFacing: false,
  defaultSort: { field: 'validFrom', direction: 'desc' },
  description:
    'A period of a person\'s employment as their HR source records it: the department, job title and manager they '
    + 'had from one date until another. Use this entity for questions about the PAST of people: who used to be in a '
    + 'department, who moved from one department to another, who reported to a manager before, what someone did '
    + 'earlier. A person has one row per period; the period that runs now has current = true. Only people whose HR '
    + 'source delivers its history have rows.',
  defaultColumns: ['person.displayName', 'validFrom', 'validTo', 'department', 'jobTitle', 'manager.displayName'],
  where: () => 'TRUE',
  fields: {
    id: { label: 'ID', type: 'text', sql: (t) => `${t}."id"::text`, description: 'unique period id' },
    displayName: { label: 'Period', type: 'text', sql: col('displayName'), description: 'the source\'s own name for the period, when it gives one' },
    validFrom: { label: 'From', type: 'date', sql: col('validFrom'), description: 'first day of the period' },
    validTo: {
      label: 'Until', type: 'date', sql: col('validTo'),
      description: 'first day the period no longer ran — the day the person moved on or left. Empty while it still runs. '
        + '"left / moved in the last N days" is this field within the last N days, with ended = true',
    },
    current: { label: 'Runs now', type: 'boolean', sql: isCurrent, description: 'true for the period the person is in today' },
    ended: { label: 'Ended', type: 'boolean', sql: hasEnded, description: 'true for a period that is over. "former", "used to", "previous" is ended = true' },
    department: { label: 'Department', type: 'text', sql: col('department'), description: 'department during the period, by name' },
    leftDepartment: {
      label: 'Left the department', type: 'boolean', sql: endedWithChangeOf('department'),
      description: 'true for the period at whose end the person left this department: they moved to another one, or their record ended. '
        + 'An ended period alone is not that — a new period also starts on a new job title or manager',
    },
    nextDepartment: {
      label: 'Next department', type: 'text', sql: (t) => neighbour(t, 'department', 'after'),
      description: 'the department of the period that follows this one; empty when nothing follows. "moved from A to B" is department A with nextDepartment B',
    },
    previousDepartment: {
      label: 'Previous department', type: 'text', sql: (t) => neighbour(t, 'department', 'before'),
      description: 'the department of the period just before this one; empty for a person\'s first period. "joined B from A" is department B with previousDepartment A',
    },
    leftManager: {
      label: 'Left the manager', type: 'boolean', sql: endedWithChangeOf('managerIdentityId'),
      description: 'true for the period at whose end the person stopped reporting to this manager',
    },
    jobTitle: { label: 'Job title', type: 'text', sql: col('jobTitle'), description: 'job title during the period' },
    employeeType: { label: 'Employee type', type: 'text', sql: col('employeeType'), description: 'kind of employment during the period (employee, contractor, …)' },
    companyName: { label: 'Company', type: 'text', sql: col('companyName'), description: 'company or legal entity during the period' },
    system: {
      label: 'System', type: 'enum', valuesFrom: 'systemName', description: 'the HR system the period comes from',
      sql: (t) => `(SELECT s."displayName" FROM "Systems" s WHERE s."id" = ${t}."systemId")`,
    },
  },
  relations: {
    person: {
      label: 'Person', target: 'identity', cardinality: 'one',
      some: 'is of a known person', none: 'is of no known person',
      description: 'the person whose period this is',
      from: one('Identities', 'identityId'),
    },
    manager: {
      label: 'Manager', target: 'identity', cardinality: 'one',
      some: 'has a manager', none: 'has no manager',
      description: 'the person they reported to during the period',
      from: one('Identities', 'managerIdentityId'),
    },
    unit: {
      label: 'Department (context)', target: 'context', cardinality: 'one',
      some: 'is in a known department', none: 'is in no known department',
      description: 'the department of the period as a context, when it still exists',
      from: one('Contexts', 'contextId'),
    },
  },
};
