// The fields the Business roles page can add as table columns.
//
// Business roles are Resources rows (resourceType 'BusinessRole'), so their
// columns are read by the same machinery as the Resources list
// (lib/listColumns.js); only the OFFER differs. The Resources field list holds
// every attribute any resource carries, mostly groups' and app roles', which
// would be noise here, so this list is built from business roles alone: the
// Resources columns and extendedAttributes keys that have a value on one, the
// source system, and the relations a business role has (Members, Owners,
// Role portfolios and one step further, such as a role portfolio's Accountable).
//
// Rows have the shape of the columns endpoints ({ column, values, label?,
// fields? }), so the UI turns them into picker entries the same way.

import { getResourceColumns, discoverScopedColumnValues } from '../db/columnCache.js';
import { discoverReferenceFields } from './referenceFilters.js';
import { addSystemColumn } from './systemFilter.js';
import { withAttributeLabels } from './attributeLabels.js';

export const BUSINESS_ROLE_TYPE = 'BusinessRole';

// A fixed fragment (no request text): the live business roles.
export const BUSINESS_ROLE_ROWS = `"resourceType" = '${BUSINESS_ROLE_TYPE}' AND "deletedAt" IS NULL`;

// The same on every business role, so never worth a column.
const CONSTANT_COLUMNS = new Set(['resourceType', 'governanceResource']);

export async function businessRoleColumns() {
  const cols = await getResourceColumns(null);
  const { values } = await discoverScopedColumnValues('Resources', cols, BUSINESS_ROLE_ROWS);
  const grouped = {};
  for (const [column, vals] of Object.entries(values)) {
    if (!CONSTANT_COLUMNS.has(column)) grouped[column] = vals;
  }
  await addSystemColumn(grouped);
  const columns = Object.entries(grouped).map(([column, vals]) => ({ column, values: vals }));
  columns.push(...await discoverReferenceFields('resources', { resourceType: BUSINESS_ROLE_TYPE }));
  return withAttributeLabels(columns, 'resource');
}
