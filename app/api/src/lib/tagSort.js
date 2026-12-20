// Sorting a list on its Tags column (?sort=tags, or sortCol=tags on the
// Business roles list): by the names of a row's tags, A–Z, joined, so a row
// tagged "Finance" comes before one tagged "HR" and the untagged rows come last
// whichever way the list runs. The same column every list page shows; one
// definition so they all sort it alike.
//
// A tag is a manual Tag context and its members are ContextMembers rows (see
// routes/tags), read here by (memberType, memberId), which is indexed. The
// GraphTags view leaves the synthetic Tags root out.

export const TAG_SORT_KEY = 'tags';
export const TAG_SORT_ALIAS = '_tagSort';

// The ContextMembers memberType of a list's rows.
const MEMBER_TYPES = new Set(['Principal', 'Resource', 'Identity']);
// `<alias>.id` — the row id in the list query; never request text.
const ID_EXPR_RE = /^[a-z_]+\.id$/;

// One aggregate over the row's tags, A–Z.
function tagAggSql(agg, idExpr, memberType) {
  if (!MEMBER_TYPES.has(memberType)) throw new Error(`Unknown tag member type: ${memberType}`);
  if (!ID_EXPR_RE.test(idExpr)) throw new Error(`Invalid id expression: ${idExpr}`);
  return `(SELECT string_agg(${agg} ORDER BY tg."name")
             FROM "ContextMembers" tcm
             JOIN "GraphTags" tg ON tg.id = tcm."contextId"
            WHERE tcm."memberType" = '${memberType}' AND tcm."memberId" = ${idExpr})`;
}

/** The names of the row's tags, A–Z, as one text (NULL when it has none). */
export function tagNamesSql(idExpr, memberType) {
  return tagAggSql(`tg."name", ', '`, idExpr, memberType);
}

/**
 * The row's tags as `id:name:color|…`, A–Z — the string routes/tags parseTags
 * reads, as the list pages send it (a context's member list uses it).
 */
export function tagStringSql(idExpr, memberType) {
  return tagAggSql(`tg.id::text || ':' || tg."name" || ':' || tg."color", '|'`, idExpr, memberType);
}

/** Whether rows of this ContextMembers member type can carry tags. */
export function hasTags(memberType) {
  return MEMBER_TYPES.has(memberType);
}

// For a list paged in a CTE whose ORDER BY runs over its output names
// (lib/listSort.js): the allowlist entry, and the column to select for it —
// only when the list is sorted on tags, so no other read pays for it.
export const TAG_SORT_ORDER = `"${TAG_SORT_ALIAS}" {dir} NULLS LAST, "id" ASC`;

export function tagSortSelect(sort, idExpr, memberType) {
  return sort === TAG_SORT_KEY ? `, ${tagNamesSql(idExpr, memberType)} AS "${TAG_SORT_ALIAS}"` : '';
}

/** The row without the sort column, which is not part of what a list answers. */
export function withoutTagSort(row) {
  if (!Object.hasOwn(row, TAG_SORT_ALIAS)) return row;
  const out = { ...row };
  delete out[TAG_SORT_ALIAS];
  return out;
}
