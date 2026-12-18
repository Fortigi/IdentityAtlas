// The resource each matrix row belongs to (#1783): the application of an app
// role or permission, the group or app an ownership row is the owners of.
//
// Shipped as a sidecar next to `resourceContexts` on /api/matrix/data, so the
// row can say "in <application>" without a per-row fetch. Two applications with
// the same name (prod and non-prod) otherwise give two identical-looking rows.
//
// Only the relationships in lib/childResources.js count: `Contains` and
// `GrantsAccessTo` link a resource to something it is reached through, not to
// what it is part of. A soft-deleted parent is left out — a live row is named
// after its live parent.
//
// The parent's name alone is not always enough: an app role is called
// "<role> on <application>", so two same-named roles come from two same-named
// applications. When two DIFFERENT parents in one answer share a name, each
// gets a short `distinguisher` (the start of its appId, else of its id) so the
// two rows read differently.

import { timedQuery } from '../perf/sqlTimer.js';
import { isUuid } from './contextRollup.js';
import { CHILD_RELATIONSHIP_TYPES_SQL } from '../lib/childResources.js';

export const RESOURCE_PARENTS_SQL = `
  SELECT rr."childResourceId"::text AS "resourceId", pr.id::text AS id,
         pr."displayName", pr."resourceType", rr."relationshipType",
         pr."extendedAttributes" ->> 'appId' AS "appId"
    FROM "ResourceRelationships" rr
    JOIN "Resources" pr ON pr.id = rr."parentResourceId"
   WHERE rr."childResourceId" = ANY($1::uuid[])
     AND rr."relationshipType" IN ${CHILD_RELATIONSHIP_TYPES_SQL}
     AND pr."deletedAt" IS NULL
   ORDER BY rr."childResourceId", pr."displayName", pr.id`;

export const DISTINGUISHER_LENGTH = 8;

// The names carried by more than one distinct parent id among these rows.
function sharedNames(rows) {
  const idsByName = new Map();
  for (const r of rows) {
    if (!idsByName.has(r.displayName)) idsByName.set(r.displayName, new Set());
    idsByName.get(r.displayName).add(r.id);
  }
  return new Set([...idsByName].filter(([, ids]) => ids.size > 1).map(([name]) => name));
}

function toParent(row, shared) {
  const parent = {
    id: row.id,
    displayName: row.displayName,
    resourceType: row.resourceType,
    relationshipType: row.relationshipType,
  };
  if (row.appId) parent.appId = row.appId;
  if (shared.has(row.displayName)) parent.distinguisher = String(row.appId || row.id).slice(0, DISTINGUISHER_LENGTH);
  return parent;
}

// Flat rows → [{ resourceId, parents:[{ id, displayName, resourceType, relationshipType, appId?, distinguisher? }] }].
export function groupResourceParents(rows) {
  const valid = (rows || []).filter((row) => row?.resourceId && row.id);
  const shared = sharedNames(valid);
  const byResource = new Map();
  for (const row of valid) {
    if (!byResource.has(row.resourceId)) byResource.set(row.resourceId, []);
    byResource.get(row.resourceId).push(toParent(row, shared));
  }
  return [...byResource.entries()].map(([resourceId, parents]) => ({ resourceId, parents }));
}

// One indexed query for every resource on the grid. Tolerant: a failure leaves
// the rows without a parent label rather than failing the matrix.
export async function fetchResourceParents(p, res, resourceIds) {
  const ids = [...new Set((resourceIds || []).filter(isUuid))];
  if (ids.length === 0) return [];
  try {
    const result = await timedQuery(p, 'matrix-data-resource-parents', res, RESOURCE_PARENTS_SQL, [ids]);
    return groupResourceParents(result.rows);
  } catch {
    return [];
  }
}
