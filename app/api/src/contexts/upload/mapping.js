// Context upload — check a mapping the wizard sends against the file's columns.
//
//   checkMapping(input, columns) → { mapping, errors: string[] }
//
// `mapping` is the normalised mapping (see guess.js for the shape) — trimmed
// names, the key defaulted to the name column, absent optional columns as null,
// arrays deduplicated. `errors` are sentences for the analyst; the mapping is
// usable only when it is empty. Every column a mapping names must be one of the
// file's: the mapping is caller input, and it picks which cells become context
// names, owners and members.

import { MEMBER_KINDS, TEMPLATES } from './guess.js';
import { MAX_ROLE_NAME } from '../../ingest/validation.js';
import { MAX_LEVELS } from './levels.js';
import { DEFAULT_UPLOAD_UNIT_KIND, isUploadUnitKind, UPLOAD_UNIT_KINDS } from '../unitKinds.js';

export const MAX_LIST_NAME = 200;
export const MAX_MEMBER_COLUMNS = 20;
export const MAX_MEMBER_KINDS = 2;
const SHAPES = ['list', 'long'];
// What a member column can say about who answers for the unit (ContextRoles).
export const RESPONSIBILITIES = ['Accountable', 'Responsible'];
const HOLDER_KINDS = new Set(['Identity', 'Principal']);
const OPTIONAL_ROLES = [['ownerColumn', 'owner'], ['responsibleColumn', 'responsible'], ['parentColumn', 'parent']];

const text = (v) => (typeof v === 'string' ? v.trim() : '');

function columnOrNull(value, label, known, errors) {
  const v = text(value);
  if (!v) return null;
  if (!known.has(v)) { errors.push(`The ${label} column "${v}" is not in the file.`); return null; }
  return v;
}

function checkMembers(input, known, errors) {
  const list = Array.isArray(input) ? input : [];
  if (list.length > MAX_MEMBER_COLUMNS) errors.push(`At most ${MAX_MEMBER_COLUMNS} member columns.`);
  const out = [];
  const seen = new Set();
  for (const m of list.slice(0, MAX_MEMBER_COLUMNS)) {
    const column = text(m?.column);
    if (!known.has(column)) { errors.push(`The member column "${column}" is not in the file.`); continue; }
    if (!MEMBER_KINDS.includes(m?.kind)) { errors.push(`Choose what the column "${column}" holds: people, accounts or resources.`); continue; }
    if (seen.has(column)) continue;
    seen.add(column);
    out.push({
      column, kind: m.kind, shape: SHAPES.includes(m?.shape) ? m.shape : 'list',
      role: text(m?.role).slice(0, MAX_ROLE_NAME) || null,
      responsibility: responsibilityOf(m, column, errors),
    });
  }
  if (new Set(out.map(m => m.kind)).size > MAX_MEMBER_KINDS) {
    errors.push('A list can hold at most two kinds of member (one tree per kind).');
  }
  return out;
}

// Accountable / Responsible for a column of people or accounts; null for none.
function responsibilityOf(m, column, errors) {
  if (!RESPONSIBILITIES.includes(m?.responsibility)) return null;
  if (HOLDER_KINDS.has(m.kind)) return m.responsibility;
  errors.push(`The column "${column}" holds resources, so it cannot be ${m.responsibility}: only people or accounts answer for a unit.`);
  return null;
}

// A unit has one Accountable: it comes from one column, the Owner column or a
// member column marked Accountable.
function checkAccountable(members, ownerColumn, errors) {
  const accountable = members.filter(m => m.responsibility === 'Accountable');
  if (accountable.length > 1) errors.push(`Only one column can give the Accountable, and ${accountable.map(m => `"${m.column}"`).join(' and ')} both do.`);
  if (accountable.length && ownerColumn) errors.push(`The Accountable comes from the Owner column or from "${accountable[0].column}", not both.`);
}

// "Find each unit's resources by its key": null (off) or { byName }. It makes a
// resources tree, which counts as one of the two kinds of member.
function checkFindResources(input, members, errors) {
  if (!input || typeof input !== 'object' || input.enabled === false) return null;
  const kinds = new Set(members.map(m => m.kind));
  kinds.add('Resource');
  if (kinds.size > MAX_MEMBER_KINDS) {
    errors.push('Finding resources makes a resources tree; with two other kinds of member that would be three trees.');
  }
  return { byName: input.byName === true };
}

export const MAX_FACTS = 6;
export const MAX_GROUP_RENAMES = 200;
const MAX_GROUP_NAME = 200;

// value → group renames of one level: strings only, trimmed, capped.
function checkGroups(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out = {};
  for (const [value, group] of Object.entries(input).slice(0, MAX_GROUP_RENAMES)) {
    const name = text(group).slice(0, MAX_GROUP_NAME);
    if (text(value) && name) out[text(value)] = name;
  }
  return Object.keys(out).length ? out : null;
}

// "Arrange the units by": up to MAX_LEVELS columns, each once, outermost first.
function checkLevels(input, known, parentColumn, errors) {
  const list = Array.isArray(input) ? input : [];
  if (list.length > MAX_LEVELS) errors.push(`Arrange the units by at most ${MAX_LEVELS} columns.`);
  const out = [];
  for (const l of list.slice(0, MAX_LEVELS)) {
    const column = text(l?.column);
    if (!known.has(column)) { errors.push(`The column "${column}" to arrange the units by is not in the file.`); continue; }
    if (column === parentColumn) { errors.push(`"${column}" is the parent column; it already arranges the units.`); continue; }
    if (!out.some(x => x.column === column)) out.push({ column, groups: checkGroups(l?.groups) });
  }
  return out;
}

// The details shown on each unit's page: file columns, each once, at most MAX_FACTS.
function checkFacts(input, known, errors) {
  const out = [];
  for (const c of Array.isArray(input) ? input : []) {
    const column = text(c);
    if (!known.has(column)) errors.push(`The column "${column}" to show on each unit is not in the file.`);
    else if (!out.includes(column)) out.push(column);
  }
  if (out.length > MAX_FACTS) errors.push(`Show at most ${MAX_FACTS} details on each unit.`);
  return out.slice(0, MAX_FACTS);
}

function checkAttributes(input, known, errors) {
  const out = [];
  for (const c of Array.isArray(input) ? input : []) {
    const column = text(c);
    if (!known.has(column)) errors.push(`The attribute column "${column}" is not in the file.`);
    else if (!out.includes(column)) out.push(column);
  }
  return out;
}

// What the units of a list of organisational units are (contexts/unitKinds.js);
// none for an application list.
function checkUnitKind(value, template, errors) {
  if (template !== 'OrganizationalUnit') return null;
  const v = text(value);
  if (!v) return DEFAULT_UPLOAD_UNIT_KIND;
  if (isUploadUnitKind(v)) return v;
  errors.push(`Choose what the units are: ${UPLOAD_UNIT_KINDS.map(k => k.label.toLowerCase()).join(', ')}.`);
  return null;
}

export function checkMapping(input, columns) {
  const m = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const known = new Set(columns);
  const errors = [];
  const template = TEMPLATES.includes(m.template) ? m.template : null;
  if (!template) errors.push('Choose what the list holds: organisation units or applications.');
  const listName = text(m.listName).slice(0, MAX_LIST_NAME);
  if (!listName) errors.push('Give the list a name.');
  const nameColumn = columnOrNull(m.nameColumn, 'name', known, errors);
  if (!nameColumn && !text(m.nameColumn)) errors.push('Choose the column that holds the name.');
  const keyColumn = columnOrNull(m.keyColumn, 'key', known, errors) ?? nameColumn;
  const roles = Object.fromEntries(OPTIONAL_ROLES.map(([field, label]) => [field, columnOrNull(m[field], label, known, errors)]));
  const memberColumns = checkMembers(m.memberColumns, known, errors);
  checkAccountable(memberColumns, roles.ownerColumn, errors);
  const mapping = {
    template, listName, nameColumn, keyColumn, ...roles,
    memberColumns,
    attributeColumns: checkAttributes(m.attributeColumns, known, errors),
    findResources: checkFindResources(m.findResources, memberColumns, errors),
    levels: checkLevels(m.levels, known, roles.parentColumn, errors),
    factColumns: checkFacts(m.factColumns, known, errors),
    unitKind: checkUnitKind(m.unitKind, template, errors),
  };
  // A detail shown on the unit is read from its attributes: keep it as one.
  for (const c of mapping.factColumns) if (!mapping.attributeColumns.includes(c)) mapping.attributeColumns.push(c);
  return { mapping, errors };
}
