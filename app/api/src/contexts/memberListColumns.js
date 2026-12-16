// Extra columns on a context's member list — the same fields and linked items
// the Users, Resources and Identities lists can show (lib/listColumns.js), for
// the kind of member the context holds. The member page query selects its
// subject as alias `m`.
//
// A context owner gets none: linked items (the owners' department, a manager's
// e-mail) name accounts outside what they may open, and the field catalogue the
// picker reads (/resource-columns, /user-columns-page, /identity-columns) is
// not theirs either.

import { buildListColumns } from '../lib/listColumns.js';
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
export async function memberListColumns(targetType, requested, { contextOwner = false } = {}) {
  const subject = SUBJECTS[targetType];
  if (contextOwner || !subject || !requested?.length) return NONE;
  return buildListColumns(requested, {
    table: subject.table, alias: 'm', colNames: new Set(await subject.colNames()), hasSystem: subject.hasSystem ?? true,
  });
}
