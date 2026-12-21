/**
 * Admin-feature registry — the API half.
 *
 * An admin feature declares what it registers in ONE file next to its code:
 * `src/features/<key>/manifest.js`. This module collects those manifests once
 * at module init and exposes the merged declarations the central lists derive
 * from, so adding a feature no longer means editing nine shared files:
 *
 *   auth/permissions.js          ← FEATURE_PERMISSIONS
 *   auth/permissionManifest.js   ← FEATURE_GATED_ENDPOINTS
 *   test-utils/routePermissions.js ← FEATURE_ROUTE_PERMISSIONS
 *   db/tableClassification.js    ← FEATURE_TABLES
 *   test-utils/cleanDatabaseSeed.js ← FEATURE_SEEDS
 *   routes/admin.js              ← loadFeatureRouters() (features/routers.js)
 *
 * The UI half of a feature (its admin sub-tab and page) lives next to the UI
 * code, in app/ui/src/components/admin/features/<key>.js: the frontend build
 * stages only app/ui/ + tools/crawlers, so one shared file would have to be
 * staged into three build pipelines. The two halves are tied together by
 * features.guard.test.js instead (decision principle C2: a copy that genuinely
 * cannot derive gets a guard that fails CI when the halves disagree).
 *
 * Nothing here is generated or committed — the lists are derived at load time,
 * like ingest/vocabularies.js and crawlerManifests.js. A malformed manifest
 * THROWS at startup naming the file: a permission catalog or route table built
 * from a half-read manifest would silently mis-gate the app, so crashing is the
 * honest failure. Zero manifests is valid — every derived list then equals its
 * base set and the app boots.
 */
import { readdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const FEATURES_DIR = path.dirname(fileURLToPath(import.meta.url));

/** The declared fields of a manifest. Anything else is a typo, and throws. */
export const MANIFEST_FIELDS = Object.freeze([
  'key', 'tab', 'router', 'permissions', 'gatedEndpoints', 'routePermissions', 'tables', 'seed',
]);

/** A catalog permission an admin feature may own. */
export const FEATURE_PERMISSION_KEY = /^admin\.[a-z][a-z0-9-]*$/;

/** A route-table key, exactly as test-utils/routeSweep.js lists it. */
const ROUTE_KEY = /^(GET|POST|PUT|PATCH|DELETE) \/\S*$/;

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';

function checkShape(manifest, key, bad) {
  if (!isPlainObject(manifest)) bad('its default export must be an object');
  const unknown = Object.keys(manifest).filter(k => !MANIFEST_FIELDS.includes(k));
  if (unknown.length) bad(`unknown field(s) ${unknown.join(', ')} (known: ${MANIFEST_FIELDS.join(', ')})`);
  if (manifest.key !== key) bad(`its key "${manifest.key}" must match its directory name "${key}"`);
  if (manifest.tab !== undefined && manifest.tab !== true) bad('`tab` is a marker: declare `tab: true` or leave it out');
  if (manifest.router !== undefined && manifest.router !== true) bad('`router` is a marker: declare `router: true` (and ship router.js) or leave it out');
  if (manifest.seed !== undefined && typeof manifest.seed !== 'function') bad('`seed` must be a function');
}

function checkPermissions(permissions, bad) {
  for (const [perm, def] of Object.entries(permissions || {})) {
    if (!FEATURE_PERMISSION_KEY.test(perm)) bad(`"${perm}" is not a well-formed admin permission key`);
    if (!isPlainObject(def) || !isText(def.label) || !isText(def.group) || !isText(def.description)) {
      bad(`permission "${perm}" needs a label, a group and a description`);
    }
  }
}

function checkGatedEndpoints(gatedEndpoints, bad) {
  for (const [perm, ep] of Object.entries(gatedEndpoints || {})) {
    if (!isPlainObject(ep) || !isText(ep.method) || !isText(ep.path)) bad(`gated endpoint "${perm}" needs a method and a path`);
  }
}

function checkRoutePermissions(routePermissions, bad) {
  for (const [route, perms] of Object.entries(routePermissions || {})) {
    if (!ROUTE_KEY.test(route)) bad(`route "${route}" must read "<METHOD> /<path>"`);
    if (!Array.isArray(perms) || perms.length === 0 || !perms.every(isText)) {
      bad(`route "${route}" needs a non-empty list of permissions`);
    }
  }
}

function checkTables(tables, bad) {
  for (const entry of tables || []) {
    if (!isPlainObject(entry) || !isText(entry.table) || !isText(entry.label) || !isText(entry.reason)) {
      bad('every table entry needs a table, a label and a reason');
    }
  }
}

/**
 * Validate one manifest and return it frozen. Throws an Error naming `where`
 * (the manifest's path) on anything wrong — exported so the guard test can run
 * it against deliberately broken fixtures.
 */
export function validateManifest(manifest, key, where) {
  const bad = (why) => { throw new Error(`Admin feature manifest ${where} is malformed: ${why}`); };
  checkShape(manifest, key, bad);
  checkPermissions(manifest.permissions, bad);
  checkGatedEndpoints(manifest.gatedEndpoints, bad);
  checkRoutePermissions(manifest.routePermissions, bad);
  checkTables(manifest.tables, bad);
  return Object.freeze(manifest);
}

/** The feature directories on disk, in a stable order. */
export function featureKeys(dir = FEATURES_DIR) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort();
}

const collected = [];
for (const key of featureKeys()) {
  const where = `src/features/${key}/manifest.js`;
  let mod;
  try {
    // A relative template specifier (not an absolute file:// URL) so bundlers
    // and the test runner keep these inside the module graph.
    mod = await import(`./${key}/manifest.js`);
  } catch (e) {
    throw new Error(`Admin feature manifest ${where} could not be loaded: ${e.message}`, { cause: e });
  }
  collected.push(validateManifest(mod.default, key, where));
}

/** Every admin-feature manifest, by directory order. */
export const FEATURE_MANIFESTS = Object.freeze(collected);

const mergeMaps = (pick) => Object.freeze(Object.assign({}, ...FEATURE_MANIFESTS.map(m => pick(m) || {})));

/** Catalog permissions the features own (merged into auth/permissions.js). */
export const FEATURE_PERMISSIONS = mergeMaps(m => m.permissions);

/** Representative gated endpoints (merged into auth/permissionManifest.js). */
export const FEATURE_GATED_ENDPOINTS = mergeMaps(m => m.gatedEndpoints);

/** Route → permission expectations (merged into test-utils/routePermissions.js). */
export const FEATURE_ROUTE_PERMISSIONS = mergeMaps(m => m.routePermissions);

/** Feature-owned tables (merged into db/tableClassification.js). */
export const FEATURE_TABLES = Object.freeze(FEATURE_MANIFESTS.flatMap(m => m.tables || []));

/** Feature seeds for the clean-database contract test, keyed for error messages. */
export const FEATURE_SEEDS = Object.freeze(
  FEATURE_MANIFESTS.filter(m => m.seed).map(m => Object.freeze({ key: m.key, seed: m.seed })));
