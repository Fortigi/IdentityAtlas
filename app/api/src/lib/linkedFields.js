// The fields of a LINKED account that a column can show: the department of a
// group's owners, the email of a user's manager, the job title of an
// entitlement's owner.
//
// One list, used by every place that offers "a field of the account at the
// other end of a relationship": the list-page columns (lib/listColumns.js via
// lib/referenceFilters.js) and the access-review / entitlement-pivot columns
// (reports/accessReviewFields.js). The UI never keeps its own copy: the
// columns endpoints send the labels along.
//
// Only real Principals columns are listed, so a field name reaches SQL as a
// quoted identifier taken from THIS list, never from the request. Beside them,
// any `ext.<key>` the accounts carry (lib/extKeys.js rules) is a linked field
// too: linkedAccountFieldList() offers the ones the data holds.

import { extKeyOf, extValueSql } from './extKeys.js';
import { discoverExtendedAttrKeys } from '../db/columnCache.js';
import { getAttributeLabels, stripExtensionPrefix } from './attributeLabels.js';

export const LINKED_ACCOUNT_FIELDS = [
  { field: 'displayName', label: 'Name' },
  { field: 'email', label: 'Email' },
  { field: 'department', label: 'Department' },
  { field: 'jobTitle', label: 'Job title' },
  { field: 'companyName', label: 'Company' },
  { field: 'employeeId', label: 'Employee ID' },
  { field: 'principalType', label: 'Account type' },
  { field: 'accountEnabled', label: 'Enabled' },
];

const SAFE_ALIAS_RE = /^[a-z][a-z0-9]*$/;

// What sits at the other end of a relationship: an ACCOUNT (a Principals row —
// a group's owners, a person's accounts), a PERSON (an Identities row — a
// person's manager or direct reports), a CONTEXT (a Contexts row — the
// application or organisation unit a resource belongs to) or a role HOLDER
// (whoever answers for a context: an account or a person, read as one row with
// the fields both carry — lib/linkedHops.js builds that row). A person has the
// account fields the Identities table also carries, plus its own
// extendedAttributes; a context and a holder offer only their core fields.
const PERSON_FIELD_NAMES = new Set(['displayName', 'email', 'department', 'jobTitle', 'companyName', 'employeeId']);
export const LINKED_PERSON_FIELDS = LINKED_ACCOUNT_FIELDS.filter((f) => PERSON_FIELD_NAMES.has(f.field));
export const LINKED_CONTEXT_FIELDS = [
  { field: 'displayName', label: 'Name' },
  { field: 'contextType', label: 'Type' },
  { field: 'description', label: 'Description' },
];
const TARGETS = {
  account: { table: 'Principals', labels: 'principal', core: LINKED_ACCOUNT_FIELDS },
  person: { table: 'Identities', labels: 'identity', core: LINKED_PERSON_FIELDS },
  context: { core: LINKED_CONTEXT_FIELDS },
  holder: { core: LINKED_PERSON_FIELDS },
};
const targetOf = (target) => (Object.hasOwn(TARGETS, target) ? TARGETS[target] : null);

/** The core fields of a target ('account', 'person', 'context', 'holder'), without discovered attributes. */
export function linkedCoreFields(target = 'account') {
  return targetOf(target)?.core ?? [];
}

/**
 * The list entry for a field name, or null when it is not a linked field. An
 * `ext.<key>` name is one when extKeys accepts the key and the target has a
 * table of its own to discover attributes in; its label is the key. `target`
 * is 'account' (default), 'person', 'context' or 'holder'; an unknown target
 * has no fields.
 */
export function linkedFieldOf(name, target = 'account') {
  const t = targetOf(target);
  if (!t) return null;
  const core = t.core.find((f) => f.field === name);
  if (core) return core;
  if (!t.table) return null;
  const key = extKeyOf(name);
  return key === null ? null : { field: name, label: stripExtensionPrefix(key), extKey: key };
}

/**
 * The text value of one linked field on the row `<alias>` (a Principals row, or
 * an Identities row for target 'person'), or null when the field or alias is
 * refused. A boolean reads as Yes / No, so every linked value is text and
 * several of them can be joined in one cell.
 */
export function linkedValueSql(name, alias, target = 'account') {
  const f = linkedFieldOf(name, target);
  if (!f || !SAFE_ALIAS_RE.test(alias)) return null;
  if (f.extKey) return `(${extValueSql(f.extKey, alias)})`;
  if (f.field === 'accountEnabled') {
    return `(CASE ${alias}."accountEnabled" WHEN true THEN 'Yes' WHEN false THEN 'No' END)`;
  }
  // The column name written into the SQL is the one from the fixed core list,
  // never the name that was asked for.
  const core = linkedCoreFields(target).find((c) => c.field === f.field);
  return `${alias}."${core.field}"`;
}

/** How many distinct values one cell lists at most, so a group of 50,000 members stays a cell. */
export const MAX_LINKED_VALUES = 25;
export const LINKED_VALUE_SEPARATOR = '; ';

/** A linked field's value as a report cell shows it (booleans as Yes / No). */
export function linkedCellValue(name, value) {
  if (value === null || value === undefined || value === '') return null;
  if (name === 'accountEnabled') return value ? 'Yes' : 'No';
  return String(value);
}

/** One linked field of an account row read by fetchLinkedAccounts, as a cell shows it. */
export function linkedAccountValue(account, name) {
  const f = linkedFieldOf(name);
  if (!f || !account) return null;
  if (!f.extKey) return linkedCellValue(f.field, account[f.field]);
  const attrs = account.extendedAttributes;
  if (!attrs || typeof attrs !== 'object' || !Object.hasOwn(attrs, f.extKey)) return null;
  const v = attrs[f.extKey];
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return linkedCellValue(name, typeof v === 'string' ? v.trim() : v);
}

/**
 * The linked fields of these accounts, read in ONE statement: id → `{ <field>: value }`.
 * Ids that are not UUIDs (an owner known only by the source's own name) are skipped.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function fetchLinkedAccounts(conn, ids) {
  const uuids = [...new Set((ids || []).filter(id => typeof id === 'string' && UUID_RE.test(id)))];
  if (!uuids.length) return new Map();
  const cols = [...LINKED_ACCOUNT_FIELDS.map(f => `p."${f.field}"`), 'p."extendedAttributes"'].join(', ');
  const { rows } = await conn.query(`SELECT p.id, ${cols} FROM "Principals" p WHERE p.id = ANY($1::uuid[])`, [uuids]);
  return new Map(rows.map(r => [r.id, r]));
}

// The accounts' (or persons') own attributes, discovered from the data.
// Discovery reads the whole table, and the answer only changes when a crawler
// runs, so it is kept for a few minutes, per target.
const EXT_CACHE_MS = 5 * 60 * 1000;
const extCache = new Map();
export function clearLinkedFieldCache() { extCache.clear(); }

/**
 * Every field a linked account can show: the core list, then each scalar
 * `extendedAttributes` key the accounts carry, labelled the way the Users list
 * labels it. `[{ field, label }]`. A failed discovery still yields the core list.
 */
export function linkedAccountFieldList() {
  return linkedFieldList('account');
}

/**
 * The same for any target: 'account' (Principals), 'person' (Identities,
 * labelled the way the Identities list labels its attributes), or 'context' /
 * 'holder', which have no attributes to discover and give their core fields.
 */
export async function linkedFieldList(target = 'account') {
  const t = targetOf(target);
  if (!t) return [];
  if (!t.table) return t.core;
  const hit = extCache.get(target);
  if (hit && Date.now() - hit.at <= EXT_CACHE_MS) return [...t.core, ...hit.ext];
  try {
    const [keys, labels] = await Promise.all([discoverExtendedAttrKeys(t.table), getAttributeLabels(t.labels)]);
    const ext = keys.map(k => ({ field: `ext.${k}`, label: labels[k] || `${stripExtensionPrefix(k)} (ext)` }));
    extCache.set(target, { at: Date.now(), ext });
    return [...t.core, ...ext];
  } catch (err) {
    console.error('linked-field attribute discovery failed:', err.message);
    return t.core;
  }
}
