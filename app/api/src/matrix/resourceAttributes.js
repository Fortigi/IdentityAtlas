// Extra resource columns on the matrix (#matrix resource columns).
//
// The matrix wizard's Layout step lets the analyst add resource attributes as
// columns beside the resource rows (`resourceColumns`) and sort the rows on
// them (`resourceSort`). The flat /matrix/data payload carries one row per
// assignment, so the values ship as a per-resource sidecar instead of being
// repeated on every assignment — one query, scoped to the resources on the grid.
//
// A row sort may also name a built-in key the client already has on the row
// (displayName, systemName, contexts, memberCount, …). Those need no lookup, so
// an attribute that does not resolve to a real Resources column or an `ext.*`
// key is skipped here rather than failing the matrix.

import { timedQuery } from '../perf/sqlTimer.js';
import { isUuid } from './contextRollup.js';
import { resolveAttrExpr } from './attrExpr.js';

// Each extra column is another column on every row; more than this stops
// being readable. Sort levels are capped tighter: a fourth tie-breaker on a
// resource list never changes the order a person sees.
export const MAX_RESOURCE_COLUMNS = 6;
export const MAX_RESOURCE_SORT = 3;

// Unique non-empty attribute names, in the order chosen, capped.
export function normaliseResourceColumns(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const a of arr) {
    if (typeof a !== 'string' || !a || out.includes(a)) continue;
    out.push(a);
    if (out.length === MAX_RESOURCE_COLUMNS) break;
  }
  return out;
}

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

// The attributes whose values the grid needs: the shown columns plus anything
// the rows are sorted on.
export function requestedResourceAttributes(filter) {
  const names = [...(filter?.resourceColumns || [])];
  for (const s of filter?.resourceSort || []) {
    if (!names.includes(s.attribute)) names.push(s.attribute);
  }
  return names;
}

// SELECT for the resolvable attributes; null when none resolve. Values come
// back under positional aliases ("a0", "a1", …) so an attribute name never
// reaches the SQL as an identifier the caller chose.
export function buildResourceAttributesSql(attributes, resourceCols) {
  const resolved = [];
  for (const attribute of attributes || []) {
    const r = resolveAttrExpr(attribute, 'r', resourceCols);
    if (!r.error) resolved.push({ attribute, expr: r.attrExpr });
  }
  if (!resolved.length) return null;
  const select = resolved.map((x, i) => `${x.expr} AS "a${i}"`).join(', ');
  return {
    attributes: resolved.map(x => x.attribute),
    sql: `SELECT r.id::text AS "resourceId", ${select}
            FROM "Resources" r
           WHERE r.id = ANY($1::uuid[])`,
  };
}

// Flat rows → [{ resourceId, values: { attribute: value } }]. Empty values are
// left out so the client can treat "missing" and "blank" alike.
export function groupResourceAttributes(rows, attributes) {
  return (rows || []).filter(row => row?.resourceId).map(row => {
    const values = {};
    attributes.forEach((attribute, i) => {
      const v = row[`a${i}`];
      if (v !== null && v !== undefined && v !== '') values[attribute] = v;
    });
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
    return groupResourceAttributes(result.rows, built.attributes);
  } catch {
    return [];
  }
}
