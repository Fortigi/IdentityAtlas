// Where a tag is used: the saved matrices, matrix shares and report views that
// name it. A tag is a context, and all three refer to a context by its id, so
// "is this tag still in use anywhere?" is a scan of what people saved.
//
// These are small tables (what people saved by hand), read whole once per tag
// list. Nothing here writes.

import * as db from '../../db/connection.js';
import { collectContextIds, UUID_RE } from '../../matrix/filterSql.js';

export const REFERENCE_KINDS = Object.freeze(['matrix', 'share', 'reportView']);

// Every context a matrix filter names (matrix/filterSql.js owns that shape).
const matrixIds = (row) => collectContextIds(row.filter);

// A report view stores the parameters its template declared; which of them hold
// a context id differs per report, so take every uuid in there.
export function uuidsIn(value, found = new Set()) {
  if (typeof value === 'string') {
    if (UUID_RE.test(value)) found.add(value.toLowerCase());
  } else if (Array.isArray(value)) {
    for (const v of value) uuidsIn(v, found);
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) uuidsIn(v, found);
  }
  return found;
}

const SOURCES = [
  { kind: 'matrix', sql: `SELECT id, "name", "filter" FROM "SavedMatrixFilters"`, ids: matrixIds },
  // A share of a saved matrix is that matrix (migration 067); only an older
  // share that carries its own filter is a reference of its own.
  { kind: 'share', sql: `SELECT id, "name", "filter" FROM "MatrixShares" WHERE "revokedAt" IS NULL AND "savedFilterId" IS NULL`, ids: matrixIds },
  { kind: 'reportView', sql: `SELECT id, "name", "params" FROM "ReportViews"`, ids: (row) => [...uuidsIn(row.params)] },
];

/**
 * What refers to each of these tags.
 * @param {string[]} tagIds
 * @returns {Promise<Map<string, {kind: string, id: string, name: string}[]>>} only tags with a reference have an entry
 */
export async function tagReferences(tagIds) {
  const wanted = new Set(tagIds.map(id => String(id).toLowerCase()));
  const byTag = new Map();
  if (wanted.size === 0) return byTag;

  const results = await Promise.all(SOURCES.map(src => db.query(src.sql)));
  SOURCES.forEach((src, i) => {
    for (const row of results[i].rows) {
      for (const id of new Set(src.ids(row).map(x => x.toLowerCase()))) {
        if (!wanted.has(id)) continue;
        if (!byTag.has(id)) byTag.set(id, []);
        byTag.get(id).push({ kind: src.kind, id: row.id, name: row.name });
      }
    }
  });
  for (const refs of byTag.values()) refs.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return byTag;
}
