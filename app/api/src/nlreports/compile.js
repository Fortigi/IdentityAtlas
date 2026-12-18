// Natural-language reports (PROTOTYPE) — spec → parameterised SQL.
//
// Input is a spec that has already passed validateSpec(). Every identifier and
// SQL fragment comes from the catalog; every user- or model-supplied value goes
// into the params array. The compiler is deterministic: the same spec always
// yields the same SQL, which is what makes a saved report trustworthy.

import { ENTITIES, fieldsOf } from './catalog.js';
import { likeContains, likeEndsWith, likeStartsWith } from '../db/sqlParams.js';
import { COUNT_COLUMN, resolveColumn, resolveGroupBy } from './spec.js';
import { scopePredicate } from './scope.js';

import {
  COMPARE_COLUMNS, compareColumnLabel, compareColumnSql, compareConditions, comparePredicate,
} from './compare.js';

const CAST = { number: '::numeric', boolean: '::boolean', date: '', text: '', enum: '' };

// `extFields` rides along on the context because every field lookup below needs
// it: this deployment's discovered attributes are ordinary fields once they are
// resolved, and they can appear anywhere a catalog field can.
function createContext(extFields) {
  let n = 0;
  const params = [];
  return {
    alias: () => `t${n++}`,
    param: (v) => { params.push(v); return `$${params.length}`; },
    params,
    ctes: [],
    refCtes: new Map(),
    fieldCtes: new Set(),
    extFields,
    scopeRef: null,
  };
}

// ` AND <predicate>` restricting `alias` (a row of `entityName`'s table) to the
// caller's row scope (scope.js), or '' for an unscoped query. Applied to the
// root and to the target of every relation — in conditions and in columns — so
// nothing the query reads or counts lies outside the scope.
function scoped(entityName, alias, ctx) {
  return ctx.scopeRef ? ` AND ${scopePredicate(ENTITIES[entityName].table, alias, ctx.scopeRef)}` : '';
}

// A relation's FROM / WHERE with the scope folded into the WHERE — unless the
// read is name-only (see NAME_ONLY below).
function relationFrom(entityName, relationName, outer, inner, ctx, { nameOnly = false } = {}) {
  const rel = ENTITIES[entityName].relations[relationName];
  const { from, where } = rel.from(outer, inner, ctx.alias);
  return { rel, from, where: nameOnly ? where : `${where}${scoped(rel.target, inner, ctx)}` };
}

// What the app shows a context owner about the records a record they may open
// is related to: every one of them BY NAME, and how many there are (a held
// group's page lists all its members, the ones they may not open as grey text).
// A scoped query reads exactly that: a name list, a count, and a related
// record's name are not restricted. Everything that would say more — another
// field of a related record, a condition on one (it would match on its
// attributes), the ids behind a name list — stays inside the scope. The report's
// own rows are always scoped, so a name only appears where the app shows it.
function isNameOnly(colDef) {
  return colDef.kind === 'manyNames' || colDef.kind === 'manyCount'
    || (colDef.kind === 'oneRelationField' && colDef.field === 'displayName');
}


/**
 * A field's SQL expression on a table alias. A field that needs a shared lookup
 * computed once per query (the sign-in measurement moment per system) declares it
 * as `cte`; the first use adds it to the query, later uses reuse it.
 */
function fieldExpr(field, alias, ctx) {
  if (field.cte && !ctx.fieldCtes.has(field.cte.name)) {
    ctx.fieldCtes.add(field.cte.name);
    ctx.ctes.push(`${field.cte.name} AS (${field.cte.sql})`);
  }
  return field.sql(alias);
}

function fieldPredicate(field, expr, op, value, ctx) {
  const isText = field.type === 'text' || field.type === 'enum';
  const cast = CAST[field.type];
  switch (op) {
    case 'eq':
      return field.type === 'text'
        ? `lower(${expr}) = lower(${ctx.param(value)})`
        : `${expr} = ${ctx.param(value)}${cast}`;
    case 'neq':
      return field.type === 'text'
        ? `(${expr} IS NULL OR lower(${expr}) <> lower(${ctx.param(value)}))`
        : `(${expr} IS NULL OR ${expr} <> ${ctx.param(value)}${cast})`;
    // Lowercased on both sides, exactly like eq: a list must match the same
    // rows that the same values would match one at a time. The whole list is
    // ONE parameter — a list built per question would otherwise push a
    // different number of placeholders into the SQL text on every call.
    case 'in':
      return `lower(${expr}) = ANY(${ctx.param(value.map(v => String(v).toLowerCase()))})`;
    // ESCAPE '\\' + the shared like* helpers: a value containing % or _ matches
    // literally (routes/likeAudit.test.js enforces this across src/).
    case 'contains': return `${expr} ILIKE ${ctx.param(likeContains(value))} ESCAPE '\\'`;
    case 'notContains': return `(${expr} IS NULL OR ${expr} NOT ILIKE ${ctx.param(likeContains(value))} ESCAPE '\\')`;
    case 'startsWith': return `${expr} ILIKE ${ctx.param(likeStartsWith(value))} ESCAPE '\\'`;
    case 'endsWith': return `${expr} ILIKE ${ctx.param(likeEndsWith(value))} ESCAPE '\\'`;
    case 'isEmpty': return isText ? `(${expr} IS NULL OR ${expr} = '')` : `${expr} IS NULL`;
    case 'isNotEmpty': return isText ? `(${expr} IS NOT NULL AND ${expr} <> '')` : `${expr} IS NOT NULL`;
    case 'gt': return `${expr} > ${ctx.param(value)}::numeric`;
    case 'lt': return `${expr} < ${ctx.param(value)}::numeric`;
    case 'withinLastDays': return `${expr} >= now() - make_interval(days => ${ctx.param(value)}::int)`;
    case 'olderThanDays': return `${expr} < now() - make_interval(days => ${ctx.param(value)}::int)`;
    default: throw new Error(`unsupported operator ${op}`);
  }
}

function joinPredicates(parts, match) {
  if (parts.length === 0) return 'TRUE';
  if (parts.length === 1) return parts[0];
  return `(${parts.join(match === 'any' ? ' OR ' : ' AND ')})`;
}

function conditionSql(entityName, c, alias, ctx) {
  if (c.type === 'field') {
    const field = fieldsOf(entityName, ctx.extFields)[c.field];

    return fieldPredicate(field, fieldExpr(field, alias, ctx), c.op, c.value, ctx);
  }
  if (c.type === 'relation') {
    const inner = ctx.alias();
    const { rel, from, where } = relationFrom(entityName, c.relation, alias, inner, ctx);
    const innerPreds = c.conditions.map(ic => conditionSql(rel.target, ic, inner, ctx));
    const filter = innerPreds.length ? ` AND ${joinPredicates(innerPreds, c.match)}` : '';
    const exists = `EXISTS (SELECT 1 FROM ${from} WHERE ${where}${filter})`;
    return c.quantifier === 'none' ? `NOT ${exists}` : exists;
  }
  if (c.type === 'compare') return comparePredicate(entityName, c, alias, ctx);
  // group
  return joinPredicates(c.conditions.map(ic => conditionSql(entityName, ic, alias, ctx)), c.match);
}

function columnSql(entityName, colDef, alias, ctx) {
  if (colDef.kind === 'field') return fieldExpr(fieldsOf(entityName, ctx.extFields)[colDef.field], alias, ctx);

  if (colDef.kind === 'compare') return compareColumnSql(entityName, ctx.firstCompare, colDef.sub, alias, ctx);
  const inner = ctx.alias();
  const { rel, from, where } = relationFrom(entityName, colDef.relation, alias, inner, ctx, { nameOnly: isNameOnly(colDef) });
  if (colDef.kind === 'oneRelationField') {
    return `(SELECT ${fieldExpr(fieldsOf(rel.target, ctx.extFields)[colDef.field], inner, ctx)} FROM ${from} WHERE ${where} LIMIT 1)`;
  }
  if (colDef.kind === 'manyCount') return `(SELECT count(DISTINCT ${inner}."id") FROM ${from} WHERE ${where})`;
  if (colDef.kind === 'manyField') {
    // Distinct values as text, so a date, number or yes/no field joins too.
    const v = `(${fieldExpr(fieldsOf(rel.target, ctx.extFields)[colDef.field], inner, ctx)})::text`;
    return `(SELECT string_agg(DISTINCT ${v}, ', ' ORDER BY ${v}) FROM ${from} WHERE ${where} AND ${v} <> '')`;
  }
  return `(SELECT string_agg(DISTINCT ${inner}."displayName", ', ' ORDER BY ${inner}."displayName") FROM ${from} WHERE ${where})`;
}

/** Suffix of the companion column carrying a name list's ids. Not a real column. */
export const LINKS_SUFFIX = '__links';

/** The detail-page kind a name-list column's records belong to, or null. */
export function linkKind(entityName, colDef) {
  if (colDef.kind !== 'manyNames') return null;
  const rel = ENTITIES[entityName].relations[colDef.relation];
  return ENTITIES[rel.target].detailKind ?? null;
}

/**
 * The records behind a name-list column, as `{id, name}` pairs.
 *
 * A `manyNames` column renders as "ASML, AlisQI, Bestuur, …": one string built
 * by string_agg, with every id discarded. That reads fine and is useless for
 * anything else. A chat card could only link the whole run of names to the
 * ROW's own record — so a list of 27 groups became 27 names all pointing at the
 * account that owns them — and a follow-up question about "these groups" had no
 * ids to refer to, because the answer never contained any.
 *
 * Selecting the pairs alongside the string fixes both at the source. The
 * visible column value is unchanged byte for byte, so every existing consumer
 * carries on reading the same string; the pairs ride in a separate column that
 * only callers who know about it look at.
 *
 * DISTINCT is done in an inner SELECT rather than inside jsonb_agg, because
 * `jsonb_agg(DISTINCT x ORDER BY y)` requires the sort key to match the DISTINCT
 * expression — and here they differ deliberately: distinct by (id, name), so
 * two groups that share a name both survive, ordered by name so the list reads
 * in the same order as the string beside it.
 */
function linkColumnSql(entityName, colDef, alias, ctx) {
  if (!linkKind(entityName, colDef)) return null;
  const inner = ctx.alias();
  const { from, where } = relationFrom(entityName, colDef.relation, alias, inner, ctx);
  const pairs = ctx.alias();
  return `(SELECT jsonb_agg(jsonb_build_object('id', ${pairs}."id", 'name', ${pairs}."name") ORDER BY ${pairs}."name")
   FROM (SELECT DISTINCT ${inner}."id" AS "id", ${inner}."displayName" AS "name"
           FROM ${from} WHERE ${where}) ${pairs})`;
}

/** The catalog type of a column, so the route can format values. */
export function columnType(entityName, colDef, extFields) {
  const entity = ENTITIES[entityName];
  if (colDef.kind === 'field') return fieldsOf(entityName, extFields)[colDef.field].type;

  if (colDef.kind === 'compare') return COMPARE_COLUMNS[colDef.sub].type;
  if (colDef.kind === 'groupBy') return resolveGroupBy(entityName, colDef.field, extFields).def.type;
  if (colDef.kind === 'oneRelationField') {
    return fieldsOf(entity.relations[colDef.relation].target, extFields)[colDef.field].type;
  }
  if (colDef.kind === 'count') return 'number';
  return colDef.kind === 'manyCount' ? 'number' : 'text';
}

const direction = (d) => (d === 'desc' ? 'DESC' : 'ASC');

// Postgres truncates a column alias at 63 bytes and hands the row back under the
// truncated name, so a column addressed by its full name would read as empty. Only
// discovered attributes get that long — `ext.extension_<32 hex>_<name>` is already
// 47 characters before the name — and they are given a short positional alias
// instead. Shorter keys keep their own name, which keeps the SQL shown to the
// analyst readable.
const MAX_ALIAS_BYTES = 63;
const aliasFor = (key, i) => (Buffer.byteLength(key, 'utf8') <= MAX_ALIAS_BYTES ? key : `c${i}`);
// The companion column that carries a name list's ids (see linkColumnSql) is
// aliased on the same rule, with the suffix counted in: a key that fits on its
// own can still overrun once "__links" is appended.
const linksAliasFor = (key, i) => (
  Buffer.byteLength(`${key}${LINKS_SUFFIX}`, 'utf8') <= MAX_ALIAS_BYTES ? `${key}${LINKS_SUFFIX}` : `c${i}${LINKS_SUFFIX}`
);

/** One row per record: its id (for the detail link) and the picked columns. */
function rowSelect(spec, root, ctx) {
  const columns = spec.columns
    .map(ref => resolveColumn(spec.entity, ref, ctx.extFields))
    .map((cd, i) => ({ ...cd, alias: aliasFor(cd.key, i), linksAlias: linksAliasFor(cd.key, i) }));
  const select = [`${root}."id" AS "__id"`]
    .concat(columns.map(cd => `${columnSql(spec.entity, cd, root, ctx)} AS "${cd.alias}"`));
  for (const cd of columns) {
    const pairs = linkColumnSql(spec.entity, cd, root, ctx);
    if (pairs) select.push(`${pairs} AS "${cd.linksAlias}"`);
  }
  return { select, columns, groupClause: '', join: '' };
}


function rowOrder(spec, root, ctx) {
  // An entity may declare the order its rows are only useful in. `change` does:
  // a list of events sorted by name tells you nothing, and the newest change is
  // the entire point of asking. The request's own sort still wins.
  const sort = spec.sort ?? ENTITIES[spec.entity].defaultSort;
  if (sort) {
    const field = fieldsOf(spec.entity, ctx.extFields)[sort.field];
    return `${fieldExpr(field, root, ctx)} ${direction(sort.direction)} NULLS LAST, ${root}."id"`;
  }
  // A comparison report lists the closest matches first.
  const similarity = ctx.firstCompare
    ? `${compareColumnSql(spec.entity, ctx.firstCompare, 'similarity', root, ctx)} DESC NULLS LAST, `
    : '';
  return `${similarity}${root}."displayName" ASC NULLS LAST, ${root}."id"`;
}

/**
 * "How many users per department": one row per distinct value of the grouped
 * field, with how many records hold it. There is no `__id` — a row is a value,
 * not a record — which is what tells the caller not to offer a detail link.
 *
 * Records with no value are a group of their own rather than being dropped:
 * "312 users with no department" is one of the more useful answers this report
 * gives, and silently leaving it out would make the counts fail to add up.
 */
function groupedSelect(spec, root, ctx) {
  const { group, expr, join } = groupKey(spec, root, ctx);
  const alias = aliasFor(spec.groupBy, 0);
  return {
    select: [`${expr} AS "${alias}"`, `count(*) AS "${COUNT_COLUMN}"`],
    columns: [
      { key: spec.groupBy, alias, label: group.label, kind: 'groupBy', field: spec.groupBy },
      { key: COUNT_COLUMN, alias: COUNT_COLUMN, label: 'Count', kind: 'count' },
    ],
    groupClause: `\nGROUP BY ${expr}`,
    join,
    groupExpr: expr,
  };
}

/**
 * The value a grouped report counts per, as an expression on the rows the query
 * reads. A field of the record itself is read from the record: every condition
 * compiles to an EXISTS subquery, so the root table is never joined and
 * count(*) counts each record once.
 *
 * A field of a related record comes from a LEFT JOIN LATERAL that yields each
 * DIFFERENT value once per record: a group with two owners in Finance counts
 * once for Finance, a group with owners in Finance and IT once for each. A
 * record with no related record holding a value gets one empty row, so "no
 * owner with a department" is a group of its own, as for a plain field. The
 * related records are read inside the scope, as a column of them is; their
 * name is name-only (isNameOnly), as everywhere else.
 */
function groupKey(spec, root, ctx) {
  const group = resolveGroupBy(spec.entity, spec.groupBy, ctx.extFields);
  if (!group.relation) return { group, expr: fieldExpr(group.def, root, ctx), join: '' };
  const inner = ctx.alias();
  const { from, where } = relationFrom(spec.entity, group.relation, root, inner, ctx, { nameOnly: group.field === 'displayName' });
  const value = fieldExpr(group.def, inner, ctx);
  const lateral = ctx.alias();
  const pick = group.cardinality === 'one'
    ? `SELECT ${value} AS "v" FROM ${from} WHERE ${where} LIMIT 1`
    : `SELECT DISTINCT ${value} AS "v" FROM ${from} WHERE ${where} AND ${value} IS NOT NULL`;
  return { group, expr: `${lateral}."v"`, join: `\nLEFT JOIN LATERAL (${pick}) ${lateral} ON true` };
}


// Biggest group first unless asked otherwise, with the value as the tie-breaker so
// equal counts come out in a stable order instead of whatever the plan produced.
function groupedOrder(spec, expr) {
  const sort = spec.sort || { field: COUNT_COLUMN, direction: 'desc' };
  if (sort.field !== COUNT_COLUMN) return `${expr} ${direction(sort.direction)} NULLS LAST`;
  return `count(*) ${direction(sort.direction)} NULLS LAST, ${expr} ASC NULLS LAST`;
}



/** Why a scoped query refuses a comparison (see compileSpec). */
export const SCOPED_COMPARE_ERROR = 'comparing with a reference record is not available within a limited scope';

/**
 * @param {object} spec  a spec normalised by validateSpec()
 * @param {object} [extFields]  this deployment's discovered fields, by entity
 * @param {object} [options]
 * @param {object} [options.scope]  a row scope (scope.js createRowScope): only
 *   records in it are read, counted or named. Omitted, the SQL is exactly what
 *   it always was.
 * @returns {{ text: string, params: any[], columns: object[] }}
 */
export function compileSpec(spec, extFields, { scope = null } = {}) {
  const entity = ENTITIES[spec.entity];
  const ctx = createContext(extFields);
  const root = ctx.alias();
  const compares = compareConditions(spec);
  if (compares.some(c => !c.reference.id)) throw new Error('compare references must be resolved before compiling');
  // A comparison reads the reference record's own sets through compare.js,
  // outside the relation path the scope is folded into. Refused rather than
  // half-scoped.
  if (scope && compares.length) throw new Error(SCOPED_COMPARE_ERROR);
  // The scope's context ids are ONE parameter, taken first so every predicate
  // refers to it; an unscoped query adds nothing and keeps its parameter order.
  if (scope) ctx.scopeRef = `${ctx.param(scope.contextIds)}::uuid[]`;
  ctx.firstCompare = compares[0];

  // Select before conditions before order: each step can add a parameter or a CTE,
  // and the SQL a given spec compiles to must not depend on the order they run in.
  const grouped = !!spec.groupBy;
  const { select, columns, groupClause, join, groupExpr } = grouped ? groupedSelect(spec, root, ctx) : rowSelect(spec, root, ctx);

  const preds = spec.conditions.map(c => conditionSql(spec.entity, c, root, ctx));
  const where = `${entity.where(root)}${scoped(spec.entity, root, ctx)} AND ${joinPredicates(preds, spec.match)}`;
  const order = grouped ? groupedOrder(spec, groupExpr) : rowOrder(spec, root, ctx);

  // One extra row tells the caller the result was truncated.
  const limit = ctx.param(spec.limit + 1);
  const withClause = ctx.ctes.length ? `WITH ${ctx.ctes.join(',\n')}\n` : '';
  const text = `${withClause}SELECT ${select.join(',\n  ')}\nFROM "${entity.table}" ${root}${join}\nWHERE ${where}${groupClause}\nORDER BY ${order}\nLIMIT ${limit}`;
  return {
    text,
    params: ctx.params,
    columns: columns.map(cd => ({
      key: cd.key,
      alias: cd.alias,
      label: cd.kind === 'compare' ? compareColumnLabel(cd.sub, ctx.firstCompare) : cd.label,
      type: columnType(spec.entity, cd, extFields),
      // Only a name-list column carries these. Every other column — a field, a
      // count, a grouped value — keeps the four-key shape the rest of the
      // pipeline (and its tests) know, rather than two keys that say "none".
      ...(linkKind(spec.entity, cd) ? { linkKind: linkKind(spec.entity, cd), linksAlias: cd.linksAlias } : {}),
    })),

  };
}

