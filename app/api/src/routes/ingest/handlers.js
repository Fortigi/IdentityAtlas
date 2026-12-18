// Ingest route handlers — the generic per-entity ingest endpoints (built by
// createIngestHandler) plus principals-presence, sync-log and the
// classify-business-role-assignments endpoints.
//
// Extracted verbatim from routes/ingest.js (audit finding C1). Mounted by
// routes/ingest.js via router.use() so the public paths are unchanged. No
// behaviour change — pure code move.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { writeSyncLog } from '../../ingest/engine.js';
import { normalizeRecords, extendedAttributesBoundsError } from '../../ingest/normalization.js';
import {
  repairManagerLinks, managerLinkWarning, batchHasManagerLink, clearExplicitManagerLinks,
} from '../../ingest/managerLinks.js';
import { deriveIdentityManagersAfterLoad } from '../../ingest/identityManagers.js';
import { reconcileBatchAccountables } from '../../ingest/contextOwners.js';
import { reapplyAfterSync } from '../../contexts/adjustments/afterSync.js';
import {
  restrictedSystemIds, writableCoreColumns, systemBoundaryDenial,
  preservedOwnerColumns,
} from '../../ingest/systemBoundary.js';
import { validateEnvelope, validateRecords, ENTITY_TABLE_MAP, ENTITY_KEY_MAP, ENTITY_SCOPE_MAP } from '../../ingest/validation.js';
import { crawlerHasSystemAccess, crawlerHasPermission } from '../../middleware/crawlerAuth.js';
import { normalizePresenceQuery, lookupCrawlerPresence } from '../../ingest/crawlerPresence.js';
import { normalizeSidQuery, lookupDirectorySids, MAX_SIDS_PER_REQUEST } from '../../ingest/directorySidLookup.js';
import { parseReconcileRequest, reconcileStale, countTouched, ReconcileRequestError } from '../../ingest/reconcileStale.js';
import { oneLineForLog } from '../../lib/oneLineForLog.js';
import { validateDeletedKeys } from '../../ingest/deleteByKeys.js';
import { viewRefresh } from './matrixViews.js';
import { buildSyncLogRow, classifyScope, classifyStatements } from './dataPlane.js';
import {
  applyIngestDefaults, coerceSystemsSyncMode, recoverSystemPrefix, buildScope, conflictFilterFor, discoverCoreColumns,
  handleSessionPath, applyDeletes, lookupSystemIds, linkSystemDirectories, writeAuditLog, ingestErrorResponse, ingestBatch,
  unownedContextWarning,
} from './helpers.js';

const router = Router();
const useSql = process.env.USE_SQL === 'true';

// The envelope checks, then the deletedKeys entries — those need the entity's
// key spec, so they live with the delete itself (ingest/deleteByKeys.js).
// Returns an array of error strings, empty when the envelope passes.
export function envelopeErrors(body, entityType) {
  const env = validateEnvelope(body, entityType);
  return env.valid ? validateDeletedKeys(body, entityType) : env.errors;
}

// Checks on the normalized batch before anything is written: the extendedAttributes
// bounds (every caller, L-16) and, for a key restricted to specific systems, the
// per-system boundary (H-04). Returns { status, error } or null.
async function batchBoundaryError(req, body, allowed, ctx) {
  const boundsErr = extendedAttributesBoundsError(ctx.normalized);
  if (boundsErr) return { status: 400, error: boundsErr };
  if (!allowed) return null;
  const denial = await systemBoundaryDenial({ ...ctx, records: ctx.normalized, syncMode: body.syncMode, allowed });
  if (!denial) return null;
  console.warn('Ingest denied for crawler %s: %s', req?.crawler?.id, oneLineForLog(denial));
  return { status: 403, error: denial };
}

// The advisory part of a successful ingest response: the systems it touched, the
// manager links it had to clear, the Accountables a contexts batch stated from
// its owners, and the human-readable warnings. Each
// key is present only when there is something to say, so a clean load answers
// with counts alone. Also logs the warnings, which is the only record a crawler
// that ignores the body leaves behind.
function ingestNotices(entityType, body, { systemIds, managerLinks, accountable }) {
  const ownerWarning = unownedContextWarning(entityType, body.records, body.systemId);
  if (ownerWarning) console.warn('Ingest contexts: %s', oneLineForLog(ownerWarning));
  const managerWarning = managerLinkWarning(managerLinks);
  if (managerWarning) console.warn('Ingest %s: %s', entityType, managerWarning);

  const warnings = [ownerWarning, managerWarning].filter(Boolean);
  return {
    ...(systemIds ? { systemIds } : {}),
    ...(managerLinks ? { managerLinks } : {}),
    ...(accountable ? { accountable } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
}

// The checks before anything is written: the envelope, the caller's access to
// the batch's system, the defaults, and every record. Returns { status, body }
// to answer with, or null when the batch may be written. Applies the defaults
// and the systems sync-mode coercion to `body` in place.
function admitBatch(entityType, body, hasSystemAccess) {
  const envErrors = envelopeErrors(body, entityType);
  if (envErrors.length) {
    console.warn(`Ingest validation failed [${entityType}]:`, envErrors);
    return { status: 400, body: { error: 'Validation failed', details: envErrors } };
  }
  if (entityType !== 'systems' && !hasSystemAccess(body.systemId)) {
    return { status: 403, body: { error: `Crawler does not have access to system ${body.systemId}` } };
  }

  applyIngestDefaults(entityType, body);

  const recResult = validateRecords(body.records, entityType, body.idGeneration, body.syncMode);
  if (!recResult.valid) {
    // Both branches are hardcoded literals so syncMode is never tainted (log-injection fix).
    const syncMode = body.syncMode === 'delta' ? 'delta' : 'full';
    console.warn(`Ingest record validation failed (${syncMode} mode): ${recResult.errors.length} error(s)`);
    return { status: 400, body: { error: 'Record validation failed', details: recResult.errors } };
  }
  coerceSystemsSyncMode(entityType, body);
  return null;
}

/**
 * Validate and write one ingest batch — everything POST /api/ingest/<entity>
 * does after authenticating the crawler. Shared with in-process writers that
 * hold their own permission (the context upload, routes/contexts/uploads.js),
 * so a source that is not a crawler still goes through the one ingest path.
 *
 * @param {string} entityType  an ENTITY_TABLE_MAP key ('contexts', 'context-members', …)
 * @param {object} body        the ingest envelope; defaults are applied to it in place
 * @param {object} [ctx]
 * @param {number[]|null} [ctx.allowed]  systems a restricted key may write (null = unrestricted)
 * @param {(systemId:number)=>boolean} [ctx.hasSystemAccess]  defaults to allowing every system
 * @param {object|null} [ctx.req]  the crawler request, for the per-crawler log and audit row
 * @returns {Promise<{status:number, body:object}>}
 */
export async function runIngest(entityType, body, ctx = {}) {
  const { allowed = null, hasSystemAccess = () => true, req = null } = ctx;
  const refused = admitBatch(entityType, body, hasSystemAccess);
  if (refused) return refused;

  const startTime = new Date();
  try {
    return await writeBatch(entityType, body, { allowed, req, startTime });
  } catch (err) {
    const safeErrMessage = oneLineForLog(err?.message);
    console.error('Ingest error (%s): %s', entityType, safeErrMessage);
    await writeSyncLog(null, `API-${entityType}`, ENTITY_TABLE_MAP[entityType], startTime,
                       body.records?.length || 0, 0, 0, 0, safeErrMessage).catch(() => {});
    // 422 for a context-cycle rejection (migration 059's trigger), else 500.
    return ingestErrorResponse(err);
  }
}

async function writeBatch(entityType, body, { allowed, req, startTime }) {
  const tableName = ENTITY_TABLE_MAP[entityType];   // snake_case in v5
  const keyColumns = ENTITY_KEY_MAP[entityType];     // camelCase from caller; engine converts
  const scopeColumns = ENTITY_SCOPE_MAP[entityType] || [];

  const coreColumns = writableCoreColumns(await discoverCoreColumns(tableName));
  const { idPrefix, systemPrefix } = recoverSystemPrefix(entityType, body.idPrefix);
  const normalized = normalizeRecords(body.records, coreColumns, {
    idGeneration: body.idGeneration || 'native', idPrefix, systemPrefix, systemId: body.systemId,
  });
  const scope = buildScope(body.scope, scopeColumns);
  const conflictFilter = conflictFilterFor(entityType);
  const scopeDeleteFilter = conflictFilter;

  const boundaryErr = await batchBoundaryError(req, body, allowed, { tableName, keyColumns, normalized, scope, conflictFilter });
  if (boundaryErr) return { status: boundaryErr.status, body: { error: boundaryErr.error } };

  // A system that declares a directorySystemId reads the directory's principals
  // and resources; it does not own them. Resolved once per batch — one PK lookup
  // on a table with a handful of rows — and applied to both write paths (#1247).
  const preserveColumns = await preservedOwnerColumns(tableName, body.systemId);

  // ── Session paths ─────────────────────────────────────────────
  const sessionRes = await handleSessionPath(body, {
    tableName, keyColumns, normalized, scope, scopeDeleteFilter, conflictFilter, preserveColumns,
    crawlerId: req?.crawler?.id, isWorker: !!req && crawlerHasPermission(req, 'admin'), restrictSystemIds: allowed,
  });
  if (sessionRes) return sessionRes;

  // ── Single-batch path ─────────────────────────────────────────
  // Called even for an empty batch: ingest() owns what "no records" means,
  // and the answer differs by sync mode. An empty DELTA does nothing; an
  // empty FULL says "this scope is empty now" and reconciles its rows away,
  // which is how a crawler clears a source that no longer serves anything.
  // Short-circuiting here meant that batch was accepted and silently ignored.
  const result = await ingestBatch(entityType, tableName, keyColumns, normalized, {
    syncMode: body.syncMode || 'delta', systemId: body.systemId, scope, scopeDeleteFilter, conflictFilter,
    restrictSystemIds: allowed, preserveColumns,
  });

  const delErr = await applyDeletes(body, entityType, tableName, result, allowed);
  if (delErr) return delErr;

  // A delta can still clear a manager by naming it null (#1627); the delta
  // upsert above kept the stored one, so clear it here, before the sweep.
  await clearExplicitManagerLinks(db, tableName, body.systemId, body.syncMode || 'delta', normalized);
  // A single batch IS the whole principals load (a crawler that needs more
  // than one opens a session instead), so this is the point at which a
  // manager link can be told apart from one whose manager had not arrived.
  const touchedManager = batchHasManagerLink(normalized, tableName);
  const managerLinks = await repairManagerLinks(db, tableName, body.systemId, touchedManager);
  // Then the person-level manager, derived from the accounts (#1640).
  await deriveIdentityManagersAfterLoad(db, tableName, touchedManager);
  // Contexts only: the owner a source names becomes the synced context's
  // Accountable (ingest/contextOwners.js). Null for every other table.
  const accountable = await reconcileBatchAccountables(db, tableName, normalized);
  // The analyst's adjustments of the trees this source feeds, applied again on
  // top of what the sync just wrote (docs/architecture/adjust-tree.md).
  await reapplyAfterSync(db, tableName, body.systemId);

  // Context-tree acyclicity is enforced at the database (migration 059's
  // deferred trigger) — a cyclic batch aborts the ingest() commit above and is
  // handled in runIngest's catch. The old post-ingest breakCycles repair is gone:
  // it silently NULLed an edge instead of surfacing the malformed input.

  await writeSyncLog(null, `API-${entityType}`, tableName, startTime,
                     body.records.length, result.inserted, result.updated, result.deleted, null);
  if (req) writeAuditLog(req, body);

  const durationMs = Date.now() - startTime.getTime();
  await linkSystemDirectories(entityType);
  const systemIds = await lookupSystemIds(entityType, body.records);
  const notices = ingestNotices(entityType, body, { systemIds, managerLinks, accountable });

  return {
    status: 201,
    body: {
      table: tableName,
      inserted: result.inserted,
      updated: result.updated,
      deleted: result.deleted,
      records: body.records.length,
      durationMs,
      ...notices,
    },
  };
}

function createIngestHandler(entityType) {
  return async (req, res) => {
    if (!useSql) return res.status(503).json({ error: 'SQL not configured' });
    if (!crawlerHasPermission(req, 'ingest')) return res.status(403).json({ error: 'Insufficient permissions' });
    const out = await runIngest(entityType, req.body, {
      allowed: restrictedSystemIds(req.crawler),
      hasSystemAccess: (systemId) => crawlerHasSystemAccess(req, systemId),
      req,
    });
    return res.status(out.status).json(out.body);
  };
}

router.post('/ingest/systems',                  createIngestHandler('systems'));
router.post('/ingest/principals',               createIngestHandler('principals'));
router.post('/ingest/resources',                createIngestHandler('resources'));
router.post('/ingest/resource-assignments',          createIngestHandler('resource-assignments'));
router.post('/ingest/resource-assignments-identity', createIngestHandler('resource-assignments-identity'));
router.post('/ingest/resource-relationships',   createIngestHandler('resource-relationships'));
router.post('/ingest/principal-relationships',  createIngestHandler('principal-relationships'));
router.post('/ingest/identities',               createIngestHandler('identities'));
router.post('/ingest/identity-members',         createIngestHandler('identity-members'));
router.post('/ingest/contexts',                 createIngestHandler('contexts'));
router.post('/ingest/context-members',          createIngestHandler('context-members'));
router.post('/ingest/governance/policies',      createIngestHandler('governance/policies'));
router.post('/ingest/governance/requests',      createIngestHandler('governance/requests'));
router.post('/ingest/governance/certifications', createIngestHandler('governance/certifications'));
router.post('/ingest/governance/certification-campaigns', createIngestHandler('governance/certification-campaigns'));
router.post('/ingest/governance/certification-reviewers', createIngestHandler('governance/certification-reviewers'));
router.post('/ingest/principal-activity',       createIngestHandler('principal-activity'));

// POST /api/ingest/principals-presence — given a set of Azure AD objectIds and a
// tenantId, return which of them the crawler has already loaded from Entra ID (as a
// Principal, or as a Resource such as a group). The Azure RM crawler uses this to
// filter or flag role-assignment holders the Entra crawler hasn't loaded — deleted
// SPs with dangling assignments, or principals outside a scoped (e.g. admins-only)
// Entra crawl. `crawlerDataAvailable=false` means the crawler has loaded no Entra
// data for that tenant yet, so the caller must NOT treat everything as orphaned.
router.post('/ingest/principals-presence', async (req, res) => {
  if (!useSql) return res.status(503).json({ error: 'SQL not configured' });
  if (!crawlerHasPermission(req, 'ingest')) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }
  const { tenantId, ids, systemId } = normalizePresenceQuery(req.body);
  if (!tenantId) return res.status(400).json({ error: 'tenantId is required' });
  try {
    // A key restricted to specific systems only sees presence in those systems
    // (SEC-2026-09 M-05); an unrestricted key keeps the tenant-wide lookup. The
    // caller's own systemId (optional) resolves its declared directory (#1247).
    res.json(await lookupCrawlerPresence(db, tenantId, ids, restrictedSystemIds(req.crawler), systemId));
  } catch (err) {
    console.error('principals-presence lookup failed:', err.message);
    res.status(500).json({ error: 'Lookup failed' });
  }
});

// POST /api/ingest/directory-sids — turn Windows SIDs into the accounts and groups
// the caller's linked Active Directory already holds (ingest/directorySidLookup.js).
// A file-server crawler sends every trustee SID of its ACLs and references the ids
// it gets back, instead of writing its own copies of the accounts.
router.post('/ingest/directory-sids', async (req, res) => {
  if (!useSql) return res.status(503).json({ error: 'SQL not configured' });
  if (!crawlerHasPermission(req, 'ingest')) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }
  const { systemId, sids, tooMany } = normalizeSidQuery(req.body);
  if (systemId === null) return res.status(400).json({ error: 'systemId is required' });
  if (tooMany) return res.status(400).json({ error: `At most ${MAX_SIDS_PER_REQUEST} SIDs per request` });
  if (!crawlerHasSystemAccess(req, systemId)) return res.status(403).json({ error: 'No access to this system' });
  try {
    res.json(await lookupDirectorySids(db, systemId, sids, restrictedSystemIds(req.crawler)));
  } catch (err) {
    console.error('directory-sids lookup failed:', err.message);
    res.status(500).json({ error: 'Lookup failed' });
  }
});

// The checks /ingest/reconcile and /ingest/count share: SQL on, the ingest
// permission, a well-formed { entity, systemId, before }, access to that system.
// Answers the request itself and returns null when one fails; otherwise returns
// the parsed request with its scope reduced to the entity's scope keys.
function scopedTimestampRequest(req, res) {
  if (!useSql) { res.status(503).json({ error: 'SQL not configured' }); return null; }
  if (!crawlerHasPermission(req, 'ingest')) { res.status(403).json({ error: 'Insufficient permissions' }); return null; }
  let parsed;
  try { parsed = parseReconcileRequest(req.body); }
  catch (err) { res.status(400).json({ error: err.message }); return null; }
  if (!crawlerHasSystemAccess(req, parsed.systemId)) {
    res.status(403).json({ error: `Crawler does not have access to system ${parsed.systemId}` });
    return null;
  }
  return { ...parsed, scope: buildScope(req.body.scope, ENTITY_SCOPE_MAP[parsed.entity] || []) };
}

// POST /api/ingest/count — verification for a STREAMED sync. The live rows of one
// system + scope that an ingest touched at or after `before` (the run's start),
// counted in the database. Read-only; same request shape and bounds as
// /ingest/reconcile. A crawler compares it with what its source returned, so a
// run that lost or collapsed rows fails instead of reporting success. See
// countTouched in ingest/reconcileStale.js.
router.post('/ingest/count', async (req, res) => {
  const parsed = scopedTimestampRequest(req, res);
  if (!parsed) return undefined;
  const { entity, tableName, systemId, before, scope } = parsed;
  try {
    const count = await countTouched(tableName, {
      systemId, scope, since: before, scopeDeleteFilter: conflictFilterFor(entity), restrictSystemIds: restrictedSystemIds(req.crawler),
    });
    return res.json({ table: tableName, count, since: before });
  } catch (err) {
    if (err instanceof ReconcileRequestError) return res.status(400).json({ error: err.message });
    console.error('Count error: %s', err.message);
    return res.status(500).json({ error: 'Count failed' });
  }
});

// POST /api/ingest/reconcile — the full-sync delete for a STREAMED sync.
//
// A crawler that cannot hold its source in memory (the SQL crawler's tens of
// millions of entitlement assignments) upserts independent delta chunks and then
// calls this once per (entity, scope): every row of that system + scope that no
// ingest has touched since `before` is reconciled away — soft-deleted on the
// soft-delete tables, removed elsewhere. `before` should be the `serverTime` the
// crawler read from GET /crawlers/whoami when its run started, so the comparison
// is against this container's clock, never the worker's. See ingest/reconcileStale.js.
router.post('/ingest/reconcile', async (req, res) => {
  const parsed = scopedTimestampRequest(req, res);
  if (!parsed) return undefined;
  const { entity, tableName, systemId, before, scope } = parsed;
  const startTime = new Date();
  try {
    const deleted = await reconcileStale(tableName, {
      systemId, scope, before, scopeDeleteFilter: conflictFilterFor(entity), restrictSystemIds: restrictedSystemIds(req.crawler),
    });
    await writeSyncLog(null, `API-${entity}-reconcile`, tableName, startTime, 0, 0, 0, deleted, null);
    return res.json({ table: tableName, deleted, before });
  } catch (err) {
    if (err instanceof ReconcileRequestError) return res.status(400).json({ error: err.message });
    // `entity` reaches here only after parseReconcileRequest matched it against a
    // fixed table map, so it is one of a known set — but it still arrives in the
    // request body. Keep it out of the format string and strip line breaks, so no
    // caller can garble or forge a log line (CWE-134 / CWE-117).
    console.error('Reconcile error (%s): %s', oneLineForLog(entity), oneLineForLog(err.message));
    return res.status(500).json({ error: 'Reconcile failed' });
  }
});

// POST /api/ingest/refresh-views — no-op in v5.
//
// In v4 we had a materialised table `mat_UserPermissionAssignments` that the
// crawler refreshed at end-of-sync. In postgres we don't need it: the views
// are unmaterialised, postgres MVCC keeps reads cheap during writes, and the
// recursive CTE is fast enough at our scale. The endpoint is kept for
// backward compatibility with crawler scripts that still call it.
// POST /api/ingest/sync-log — write a single GraphSyncLog row.
//
// Per-entity ingest calls already write their own GraphSyncLog rows (via
// writeSyncLog inside each handler), but those reflect only the *bulk insert*
// time, not the time the crawler spent fetching from Microsoft Graph. The
// crawler script calls this endpoint at the end of a run to record one row
// covering the *full* sync duration so the Sync Log page reflects reality.
router.post('/ingest/sync-log', async (req, res) => {
  if (!useSql) return res.status(503).json({ error: 'SQL not configured' });
  if (!crawlerHasPermission(req, 'ingest')) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }
  // The row is stamped with the authenticated crawler (and a system it may access),
  // so a key cannot write entries that pass for another crawler's (SEC-2026-09 M-05).
  const row = buildSyncLogRow(req.body, req.crawler);
  if (row.error) return res.status(row.status).json({ error: row.error });
  try {
    await db.query(
      `INSERT INTO "GraphSyncLog"
         ("SyncType", "TableName", "StartTime", "EndTime", "DurationSeconds", "RecordCount", "Status", "ErrorMessage",
          "crawlerId", "systemId")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      row.values
    );
    return res.status(201).json({ ok: true, durationSeconds: row.duration });
  } catch (err) {
    console.error('sync-log write failed:', err.message);
    return res.status(500).json({ error: 'Failed to write sync log' });
  }
});

// POST /api/ingest/classify-business-role-assignments — flag memberships in a
// governance resource (business role / access package) as governed=true. Flat
// importers (CSV) don't know which resources are governance resources at
// assignment-import time, so this marks them after the fact. The provisioning
// gap is DERIVED in the matrix matview from these governed memberships + the
// Contains relationships — nothing is materialised here.
//
// It ends by asking for a matview refresh, so it needs the refreshViews
// permission; the UPDATE is limited to the systems the caller may access. The
// refresh runs in the background through the shared coordinator (debounced,
// serialised with every other crawler-triggered refresh — SEC-2026-09 M-05), so
// this request returns as soon as the UPDATE has committed.
router.post('/ingest/classify-business-role-assignments', async (req, res) => {
  if (!useSql) return res.status(503).json({ error: 'SQL not configured' });
  if (!crawlerHasPermission(req, 'refreshViews')) {
    return res.status(403).json({ error: 'Insufficient permissions (requires refreshViews)' });
  }
  const scope = classifyScope(req.body, req.crawler);
  if (scope.error) return res.status(scope.status).json({ error: scope.error });
  try {
    const { removeCopies, markGoverned } = classifyStatements(scope.clause);
    const [removed, marked] = await db.tx(async (client) => [
      await client.query(removeCopies, scope.params),
      await client.query(markGoverned, scope.params),
    ]);
    // The matrix materialized views are now stale. Schedule the refresh; its
    // outcome is readable at GET /ingest/refresh-views.
    const refresh = viewRefresh.schedule('classify-business-role-assignments');
    return res.json({
      ok: true,
      governedMarked: marked.rowCount || 0,
      ungovernedCopiesRemoved: removed.rowCount || 0,
      viewRefresh: 'scheduled',
      refresh,
    });
  } catch (err) {
    console.error('classify-business-role-assignments failed:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/ingest/refresh-views — refresh the matrix materialized views.
//
// Called by the CSV crawler at end-of-sync (and by classify-business-role-
// assignments after regenerating governed-intent rows). Uses REFRESH MATERIALIZED
// VIEW CONCURRENTLY so reads during the refresh see the old data rather
// than blocking — the unique index created in migration 013 is required
// for CONCURRENTLY to work.
//
// REFRESH cannot run inside a transaction, so each matview is refreshed
// on a fresh connection.

export default router;
