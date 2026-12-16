// Extra columns on a context's member list — the same fields and linked items
// the Users, Resources and Identities lists can show (lib/listColumns.js), for
// the kind of member the context holds. The member page query selects its
// subject as alias `m`.
//
// A context owner gets none: linked items (the owners' department, a manager's
// e-mail) name accounts outside what they may open, and the field catalogue the
// picker reads (/resource-columns, /user-columns-page, /identity-columns) is
// not theirs either.

import { buildListColumns, requestedWithSort } from '../lib/listColumns.js';
import { buildListOrderBy } from '../lib/listSort.js';
import { TAG_SORT_KEY, TAG_SORT_ORDER, hasTags } from '../lib/tagSort.js';
import { getResourceColumns, getPrincipalColumns } from '../db/columnCache.js';
import { IDENTITY_LIST_COLUMNS } from '../routes/identities/listQuery.js';

const NONE = Object.freeze({ selectSql: '', keys: [] });

// Per member kind: the lib/listColumns.js table, and its real column names.
const SUBJECTS = {
  Resource: { table: 'resources', colNames: async () => (await getResourceColumns()).map(c => c.name) },
  Principal: { table: 'principals', colNames: async () => (await getPrincipalColumns()).map(c => c.name) },
  Identity: { table: 'identities', hasSystem: false, colNames: async () => IDENTITY_LIST_COLUMNS },
};

/**
 * The extra SELECT list for these requested keys ({ selectSql, keys }, as
 * buildListColumns returns it), or none for a context owner, a kind of member
 * without a list page (System), or nothing asked.
 */
export async function memberListColumns(targetType, requested, { contextOwner = false, sort } = {}) {
  const subject = SUBJECTS[targetType];
  const asked = requestedWithSort(requested, sort, memberSorts(targetType, { tags: true }));
  if (contextOwner || !subject || !asked.length) return NONE;
  return buildListColumns(asked, {
    table: subject.table, alias: 'm', colNames: new Set(await subject.colNames()), hasSystem: subject.hasSystem ?? true,
  });
}

// The member page sorts on the whole result set, before it pages (as the entity
// lists do, lib/listSort.js). Its own sort keys are the columns the members
// table shows for that kind of member, by their name in the page query; any
// other key sorts by an added column (see memberListColumns: the key is then
// selected too). Ties go by id, so paging stays stable; "no value" sorts last.
const MEMBER_SORT_COLUMNS = {
  Resource: ['resourceType', 'description', 'enabled'],
  Principal: ['email', 'jobTitle', 'principalType', 'accountEnabled'],
  Identity: ['email', 'jobTitle', 'department'],
  System: ['description'],
};
export const MEMBER_DEFAULT_ORDER = '"displayName" ASC, "id" ASC';

/**
 * The allowlist (lib/listSort.js buildOrderBy) of a member page's own sort
 * keys; Tags too where the members carry them (memberTags).
 */
export function memberSorts(targetType, { tags = false } = {}) {
  const sorts = { displayName: '"displayName" {dir}, "id" ASC' };
  for (const col of MEMBER_SORT_COLUMNS[targetType] || []) sorts[col] = `"${col}" {dir} NULLS LAST, "id" ASC`;
  if (tags) sorts[TAG_SORT_KEY] = TAG_SORT_ORDER;
  return sorts;
}

// Whether a member page shows its members' tags: for accounts, resources and
// persons (systems carry none), and not for a context owner, who gets no
// role-mining extras on the list (as with the added columns above).
export function memberTags(targetType, { contextOwner = false } = {}) {
  return !contextOwner && hasTags(targetType);
}

/**
 * The ORDER BY of a member page, over the page query's output names: an own
 * sort key, an added column that was selected (`keys` from memberListColumns),
 * or the name.
 */
export function memberOrderBy(targetType, sort, dir, keys, { tags = false } = {}) {
  return buildListOrderBy(sort, dir, memberSorts(targetType, { tags }), keys, MEMBER_DEFAULT_ORDER);
}
