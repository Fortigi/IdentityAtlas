// Extra display columns for the entity list pages (Users, Resources,
// Identities).
//
// The list pages let a user add any field they can FILTER on as a table
// column. The filter bar's field keys come in four shapes, and this module
// turns each one into a SELECT expression over the list's subject alias:
//
//   <column>      a real column of the subject table (validated against the
//                 discovered column set, so the name is never user text)
//   ext.<key>     a value inside extendedAttributes (lib/extKeys.js rules)
//   __system      the display name of the row's source system
//   rel.<key>     the count of related rows — the same registry entry the
//                 `rel.*` filter uses (lib/referenceFilters.js)
//   rel.<key>.<field>  a field of the linked account(s) — the owners'
//                 department, the manager's email (lib/linkedFields.js)
//
// Anything else (tag keys, `__lastSignIn`, unknown names) is skipped: the page
// already shows those as built-in columns. Expressions are emitted with
// positional aliases ("_lc0", "_lc1", ...) — never the user's key — and
// attachListColumns() folds them back into `row.columns[<key>]` in JS, so a
// key with any character in it is harmless as an alias.

import { extKeyOf, extValueSql } from './extKeys.js';
import { relationCountSql, relationValuesSql } from './referenceFilters.js';
import { SYSTEM_FILTER_KEY } from './systemFilter.js';

export const MAX_LIST_COLUMNS = 30;
const MAX_KEY_LENGTH = 200;
const ALIAS_PREFIX = '_lc';
const SAFE_ALIAS_RE = /^[a-z][a-z0-9]*$/;

// Parse ?columns= — a JSON array of field keys. Bad JSON, a non-array, or
// non-string entries yield nothing; duplicates collapse; the list is capped.
export function parseColumnsParam(query) {
  const raw = query?.columns;
  if (typeof raw !== 'string' || raw === '') return [];
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const keys = [];
  for (const k of parsed) {
    if (typeof k !== 'string' || k === '' || k.length > MAX_KEY_LENGTH) continue;
    if (!keys.includes(k)) keys.push(k);
    if (keys.length >= MAX_LIST_COLUMNS) break;
  }
  return keys;
}

// The SELECT expression for one key, or null when the key can't be shown.
//   opts.table      'principals' | 'resources' | 'identities' (rel.* lookup)
//   opts.alias      the subject alias in the page query
//   opts.colNames   Set of the subject table's real column names
//   opts.hasSystem  whether the subject has a systemId (not Identities)
export function columnExprFor(key, { table, alias, colNames, hasSystem = true }) {
  if (!SAFE_ALIAS_RE.test(alias)) return null;
  const extKey = extKeyOf(key);
  if (extKey !== null) return extValueSql(extKey, alias);
  if (key === SYSTEM_FILTER_KEY) {
    return hasSystem
      ? `(SELECT _lcs."displayName" FROM "Systems" _lcs WHERE _lcs.id = ${alias}."systemId")`
      : null;
  }
  if (key.startsWith('rel.')) {
    // rel.<relation>.<field>: a field of the linked account(s), as text.
    if (key.indexOf('.', 4) !== -1) return relationValuesSql(table, key, alias);
    // count(*) is a bigint, which pg hands back as a string; a page of
    // counts is far below int range, so cast and return a number.
    const count = relationCountSql(table, key, alias);
    return count && `(${count})::int`;
  }
  if (colNames?.has(key) && !key.includes('"')) return `${alias}."${key}"`;
  return null;
}

// Build the extra SELECT list. Returns { selectSql, keys } where selectSql is
// either '' or a fragment starting with ', ' ready to append after the last
// built-in column, and keys[i] is the field shown by alias "_lc<i>".
export function buildListColumns(requested, opts) {
  const keys = [];
  const parts = [];
  for (const key of requested || []) {
    const expr = columnExprFor(key, opts);
    if (expr === null) continue;
    parts.push(`${expr} AS "${ALIAS_PREFIX}${keys.length}"`);
    keys.push(key);
  }
  return { selectSql: parts.length ? `, ${parts.join(', ')}` : '', keys };
}

// Sorting by an added column (?sort=<key> that is none of the page's own sort
// keys, `ownSorts`): the key joins the requested columns, so it is selected
// whether or not it is shown, and the page orders by its "_lc<i>" alias. That
// alias is an output name, so the same ORDER BY is valid in a page query and in
// an outer select over it. Returns `requested` unchanged when there is nothing to add.
export function requestedWithSort(requested, sort, ownSorts = {}) {
  const list = requested || [];
  if (typeof sort !== 'string' || sort === '' || sort.length > MAX_KEY_LENGTH) return list;
  if (Object.hasOwn(ownSorts, sort) || list.includes(sort)) return list;
  return [...list, sort];
}

// ORDER BY for an added column that was selected (`keys` from buildListColumns),
// "no value" last whichever way it runs, ties broken by "id" so paging stays
// stable when many rows share a value (a department, a system); null when
// `sort` is not one of them. Every list page selects its row id as "id".
export function listColumnOrderBy(sort, dir, keys) {
  const i = (keys || []).indexOf(sort);
  if (i < 0) return null;
  const direction = String(dir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  return `"${ALIAS_PREFIX}${i}" ${direction} NULLS LAST, "id" ASC`;
}

// Move the "_lc<i>" values of a result row into row.columns[<key>]. A row is
// returned unchanged (no `columns` property) when no extra columns were asked.
export function attachListColumns(row, keys) {
  if (!keys?.length) return row;
  const out = { ...row };
  const columns = {};
  keys.forEach((key, i) => {
    const alias = `${ALIAS_PREFIX}${i}`;
    columns[key] = out[alias] ?? null;
    delete out[alias];
  });
  out.columns = columns;
  return out;
}
