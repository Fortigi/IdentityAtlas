// Assignments the API derives from a grant a group holds (#1785, migration 123,
// groupGrantExpansion.js). Declared once for every ingest path that has to
// respect them:
//   * no source reconcile removes one (engine.reconcileBounds, deleteByKeys);
//   * a source that sends the same key takes the row over (engine.buildUpdateSet,
//     stages.updateChanged);
//   * no crawler can write the flag (systemBoundary.SERVER_MANAGED_COLUMNS).

export const DERIVED_TABLE = 'ResourceAssignments';
export const DERIVED_TAKEOVER = '"derived" = false';
export const NOT_DERIVED = (alias) => `${alias}."derived" IS NOT TRUE`;
