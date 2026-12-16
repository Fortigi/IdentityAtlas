// Search anything — the one box on the Home page.
//
// One term, looked up across everything a reader can open: people, accounts,
// resources, business roles, contexts, tags, saved matrices, systems and
// reports. People, accounts, resources and contexts are matched on every
// attribute, extendedAttributes included, through lib/entitySearch.js — the
// expression of the trigram index of migration 091, so a lookup and not a scan.
//
// Besides single records, a term that is an attribute VALUE ("Finance") also
// answers with the groups it names: "84 people where department is Finance".
// Those come from the few HR columns people search by.
//
// Each group returns at most GROUP_LIMIT rows plus its full count, so the
// page can say "Show all 104".

import { createParams, likeContains } from '../db/sqlParams.js';
import { buildSearchWhere, matchedFields } from '../lib/entitySearch.js';
import { visibleResourceTypesSql } from '../lib/resourceVisibility.js';
import { NOT_TAG_ROOT_SQL } from '../lib/tagRoot.js';

export const GROUP_LIMIT = 5;
export const VALUE_LIMIT = 4;
export const MIN_TERM_LENGTH = 2;
export const MAX_TERM_LENGTH = 200;

// The columns an attribute-value hit is offered for, per table.
export const VALUE_COLUMNS = {
  identity: ['department', 'jobTitle', 'companyName', 'officeLocation', 'city', 'country'],
  principal: ['department', 'jobTitle', 'companyName'],
};

// The trimmed term, or null when it is too short to search.
export function normalizeTerm(raw) {
  const t = String(raw ?? '').trim().slice(0, MAX_TERM_LENGTH);
  return t.length >= MIN_TERM_LENGTH ? t : null;
}

const exactFirst = (alias, term, bind) => `(lower(${alias}."displayName") = lower(${bind(term)})) DESC, ${alias}."displayName"`;

// One group's SQL. An entity group selects the whole row, so the "matched on"
// check below sees every searched column; `extra` adds joined columns.
// `total` is the full number of matches, before the LIMIT.
function groupSql({ entity, alias, extra = '', from, where }, term) {
  const { params, bind } = createParams();
  const search = entity
    ? buildSearchWhere(entity, alias, term, { extended: true }, bind)
    : ` AND (${alias}."displayName" ILIKE ${bind(likeContains(term))} ESCAPE '\\')`;
  const sql = `SELECT ${alias}.*${extra}, COUNT(*) OVER () AS "total"
                 FROM ${from}
                WHERE ${where}${search}
                ORDER BY ${exactFirst(alias, term, bind)}
                LIMIT ${GROUP_LIMIT}`;
  return { sql, params };
}

const SYSTEM_NAME = ', s."displayName" AS "systemName"';
const SYSTEM_JOIN = (alias) => `LEFT JOIN "Systems" s ON s.id = ${alias}."systemId"`;

// `fields`: what each result carries back to the page — never the whole row.
export const GROUPS = {
  people: {
    entity: 'identity',
    alias: 'i',
    from: '"Identities" i',
    where: 'TRUE',
    fields: ['id', 'displayName', 'jobTitle', 'department', 'email'],
  },
  accounts: {
    entity: 'principal',
    alias: 'p',
    extra: SYSTEM_NAME,
    from: `"Principals" p ${SYSTEM_JOIN('p')}`,
    where: 'p."deletedAt" IS NULL',
    fields: ['id', 'displayName', 'email', 'principalType', 'systemName'],
  },
  resources: {
    entity: 'resource',
    alias: 'r',
    extra: SYSTEM_NAME,
    from: `"Resources" r ${SYSTEM_JOIN('r')}`,
    where: `r."deletedAt" IS NULL AND ${visibleResourceTypesSql('r."resourceType"')}`,
    fields: ['id', 'displayName', 'resourceType', 'systemName'],
  },
  businessRoles: {
    entity: 'resource',
    alias: 'r',
    extra: SYSTEM_NAME,
    from: `"Resources" r ${SYSTEM_JOIN('r')}`,
    where: `r."deletedAt" IS NULL AND r."resourceType" = 'BusinessRole'`,
    fields: ['id', 'displayName', 'systemName'],
  },
  contexts: {
    entity: 'context',
    alias: 'c',
    from: '"Contexts" c',
    where: `c."contextType" <> 'Tag'`,
    fields: ['id', 'displayName', 'contextType', 'targetType'],
  },
  tags: {
    alias: 'c',
    from: '"Contexts" c',
    where: `c."contextType" = 'Tag' AND c.variant = 'manual' AND ${NOT_TAG_ROOT_SQL}`,
    fields: ['id', 'displayName', 'targetType'],
  },
  systems: {
    alias: 'x',
    from: '"Systems" x',
    where: 'TRUE',
    fields: ['id', 'displayName', 'systemType'],
  },
};

// Saved matrices have a name, not a displayName, and also match on their
// description. They are org-wide (migration 023): every reader may open one.
export function matricesSql(term) {
  const { params, bind } = createParams();
  const s = bind(likeContains(term));
  const sql = `SELECT f.id, f."name" AS "displayName", f.description, f."filter", COUNT(*) OVER () AS "total"
                 FROM "SavedMatrixFilters" f
                WHERE f."name" ILIKE ${s} ESCAPE '\\' OR f.description ILIKE ${s} ESCAPE '\\'
                ORDER BY (lower(f."name") = lower(${bind(term)})) DESC, f."name"
                LIMIT ${GROUP_LIMIT}`;
  return { sql, params };
}

// "N people where <column> is <value>" — a value of one of VALUE_COLUMNS that
// contains the term, most common first.
export function valuesSql(table, entity, term) {
  const { params, bind } = createParams();
  const s = bind(likeContains(term));
  const live = entity === 'principal' ? ' AND "deletedAt" IS NULL' : '';
  const parts = VALUE_COLUMNS[entity].map(col => `
    SELECT '${col}' AS field, "${col}" AS value, COUNT(*)::int AS count
      FROM "${table}" WHERE "${col}" ILIKE ${s} ESCAPE '\\'${live} GROUP BY "${col}"`);
  const sql = `SELECT field, value, count FROM (${parts.join(' UNION ALL ')}) v
                ORDER BY count DESC, value LIMIT ${VALUE_LIMIT}`;
  return { sql, params };
}

// Rows → { items, total }. `total` comes from the window count on every row.
export function shapeGroup(rows, mapRow = (r) => r) {
  const total = rows.length ? Number(rows[0].total) : 0;
  return { total, items: rows.map(({ total: _t, ...rest }) => mapRow(rest)) };
}

// A result row: its `fields`, plus — for an entity searched on every
// attribute — which attributes matched (the name itself goes without saying).
export function resultRow(group, term) {
  return (row) => {
    const out = Object.fromEntries(group.fields.map(f => [f, row[f] ?? null]));
    if (group.entity) out.matchedOn = matchedFields(group.entity, row, term).filter(f => f !== 'displayName');
    return out;
  };
}

// Built-in and custom reports, matched on name and description in memory —
// they are templates, not rows. `list` is registry.listAllReports.
export async function searchReports(list, term) {
  const t = term.toLowerCase();
  const all = await list();
  const hits = all.filter(r => `${r.displayName} ${r.description || ''}`.toLowerCase().includes(t));
  return {
    total: hits.length,
    items: hits.slice(0, GROUP_LIMIT).map(r => ({ id: r.name, displayName: r.displayName, description: r.description || '' })),
  };
}

async function runGroup(query, key, term) {
  const g = GROUPS[key];
  const { sql, params } = groupSql(g, term);
  const { rows } = await query(sql, params);
  return shapeGroup(rows, resultRow(g, term));
}

// `query(sql, params)` → { rows }; `listReports()` → report templates.
export async function globalSearch(query, term, { listReports }) {
  const keys = Object.keys(GROUPS);
  const matrices = matricesSql(term);
  const peopleValues = valuesSql('Identities', 'identity', term);
  const accountValues = valuesSql('Principals', 'principal', term);
  const [groups, matrixRows, pv, av, reports] = await Promise.all([
    Promise.all(keys.map(k => runGroup(query, k, term))),
    query(matrices.sql, matrices.params),
    query(peopleValues.sql, peopleValues.params),
    query(accountValues.sql, accountValues.params),
    searchReports(listReports, term),
  ]);
  const result = Object.fromEntries(keys.map((k, i) => [k, groups[i]]));
  result.matrices = shapeGroup(matrixRows.rows);
  result.reports = reports;
  result.peopleValues = pv.rows;
  result.accountValues = av.rows;
  return result;
}
