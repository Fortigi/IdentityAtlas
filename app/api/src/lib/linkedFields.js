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

/**
 * The list entry for a field name, or null when it is not a linked field. An
 * `ext.<key>` name is one when extKeys accepts the key; its label is the key.
 */
export function linkedFieldOf(name) {
  const core = LINKED_ACCOUNT_FIELDS.find((f) => f.field === name);
  if (core) return core;
  const key = extKeyOf(name);
  return key === null ? null : { field: name, label: stripExtensionPrefix(key), extKey: key };
}

/**
 * The text value of one linked field on the Principals row `<alias>`, or null
 * when the field or alias is refused. A boolean reads as Yes / No, so every
 * linked value is text and several of them can be joined in one cell.
 */
export function linkedValueSql(name, alias) {
  const f = linkedFieldOf(name);
  if (!f || !SAFE_ALIAS_RE.test(alias)) return null;
  if (f.extKey) return `(${extValueSql(f.extKey, alias)})`;
  if (f.field === 'accountEnabled') {
    return `(CASE ${alias}."accountEnabled" WHEN true THEN 'Yes' WHEN false THEN 'No' END)`;
  }
  return `${alias}."${f.field}"`;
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

// The accounts' own attributes, discovered from the data. Discovery reads the
// whole Principals table, and the answer only changes when a crawler runs, so
// it is kept for a few minutes.
const EXT_CACHE_MS = 5 * 60 * 1000;
let extCache = null;
export function clearLinkedFieldCache() { extCache = null; }

/**
 * Every field a linked account can show: the core list, then each scalar
 * `extendedAttributes` key the accounts carry, labelled the way the Users list
 * labels it. `[{ field, label }]`. A failed discovery still yields the core list.
 */
export async function linkedAccountFieldList() {
  if (!extCache || Date.now() - extCache.at > EXT_CACHE_MS) {
    try {
      const [keys, labels] = await Promise.all([discoverExtendedAttrKeys('Principals'), getAttributeLabels('principal')]);
      const ext = keys.map(k => ({ field: `ext.${k}`, label: labels[k] || `${stripExtensionPrefix(k)} (ext)` }));
      extCache = { at: Date.now(), ext };
    } catch (err) {
      console.error('linked-field attribute discovery failed:', err.message);
      return LINKED_ACCOUNT_FIELDS;
    }
  }
  return [...LINKED_ACCOUNT_FIELDS, ...extCache.ext];
}
