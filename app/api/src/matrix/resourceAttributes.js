// Extra resource columns on the matrix.
//
// The matrix wizard's Layout step lets the analyst add resource fields as
// columns beside the resource rows (`resourceColumns`) and sort the rows on them
// (`resourceSort`). The fields are the ones the Resources list page offers in
// its Columns dialog — real columns, `ext.<key>`, the source system and fields
// of linked objects (`rel.owners.department`, …) — and they resolve through the
// same builder (lib/listColumns.js), so anything the dialog offers has values.
//
// The flat /matrix/data payload carries one row per assignment, so the values
// ship as a per-resource sidecar instead of being repeated on every assignment:
// one query, scoped to the resources on the grid.
//
// A row sort may also name a built-in key the client already has on the row
// (displayName, contexts, memberCount, …). Those need no lookup: a key that does
// not resolve is skipped rather than failing the matrix.

import { timedQuery } from '../perf/sqlTimer.js';
import { isUuid } from './contextRollup.js';
import { normaliseColumnKeys, buildListColumns, attachListColumns } from '../lib/listColumns.js';

// Sort levels are capped tight: a fourth tie-breaker on a resource list never
// changes the order a person sees. Columns share the list pages' cap.
export const MAX_RESOURCE_SORT = 3;

export const normaliseResourceColumns = normaliseColumnKeys;

// [{ attribute, dir }] — empty means "the default order" (business-role
// staircase), not an error.
export function normaliseResourceSort(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const s of arr) {
    if (!s || typeof s.attribute !== 'string' || !s.attribute) continue;
    if (out.some(o => o.attribute === s.attribute)) continue;
    out.push({ attribute: s.attribute, dir: s.dir === 'desc' ? 'desc' : 'asc' });
    if (out.length === MAX_RESOURCE_SORT) break;
  }
  return out;
}

// The fields whose values the grid needs: the shown columns plus anything the
// rows are sorted on.
export function requestedResourceAttributes(filter) {
  const names = [...(filter?.resourceColumns || [])];
  for (const s of filter?.resourceSort || []) {
    if (!names.includes(s.attribute)) names.push(s.attribute);
  }
  return names;
}

// SELECT for the resolvable fields; null when none resolve.
export function buildResourceAttributesSql(attributes, resourceCols) {
  const colNames = new Set((resourceCols || []).map(c => c.name));
  const { selectSql, keys } = buildListColumns(attributes, { table: 'resources', alias: 'r', colNames });
  if (!keys.length) return null;
  return {
    keys,
    sql: `SELECT r.id::text AS "resourceId"${selectSql}
            FROM "Resources" r
           WHERE r.id = ANY($1::uuid[])`,
  };
}

// Flat rows → [{ resourceId, values: { field: value } }]. Empty values are left
// out so the client can treat "missing" and "blank" alike.
export function groupResourceAttributes(rows, keys) {
  return (rows || []).filter(row => row?.resourceId).map(row => {
    const { columns } = attachListColumns(row, keys);
    const values = {};
    for (const key of keys) {
      const v = columns[key];
      if (v !== null && v !== undefined && v !== '') values[key] = v;
    }
    return { resourceId: row.resourceId, values };
  });
}

// The sidecar. Tolerant like the contexts sidecar: a failed lookup means no
// extra values, never a failed matrix.
export async function fetchResourceAttributes(p, res, resourceIds, attributes, resourceCols) {
  const ids = [...new Set((resourceIds || []).filter(isUuid))];
  if (!ids.length) return [];
  const built = buildResourceAttributesSql(attributes, resourceCols);
  if (!built) return [];
  try {
    const result = await timedQuery(p, 'matrix-data-resource-attributes', res, built.sql, [ids]);
    return groupResourceAttributes(result.rows, built.keys);
  } catch {
    return [];
  }
}
