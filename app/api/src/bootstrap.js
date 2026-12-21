// Auto-bootstrap: runs DB migrations + creates the built-in worker crawler
// on first startup. Idempotent — safe to run on every web container start.
//
// In v5 (postgres) the schema is created entirely by the migration files in
// db/migrations/. This file no longer creates tables — it just runs the
// migrations runner and seeds the built-in worker crawler if it's missing.
// MVCC means we no longer need to enable snapshot isolation explicitly; it's
// the default behavior in postgres.
//
// The built-in worker API key is also written to a file inside the shared
// `job_data` volume so the worker container can pick it up on startup
// without needing direct DB access. The file is written with restrictive
// permissions and only contains the plaintext key — the same value the
// worker would have read from WorkerConfig in v4.

import crypto from 'crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';
import * as db from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { stampSchemaVersion } from './updates/componentVersions.js';
import { ensureMasterKey } from './secrets/masterKeyStore.js';
import { rebindLegacySecrets } from './secrets/vault.js';
import { startScheduler } from './scheduler.js';
import { seedContextAlgorithms } from './contexts/seedAlgorithms.js';
import { migrateCrawlerSecretsToVault } from './secrets/migrateCrawlerSecrets.js';
import { purgeExpiredTombstones } from './ingest/tombstonePurge.js';
import { revokeIdleTokens } from './auth/readTokens.js';
import { capCrawlerAuditLog, resolveAuditLogCap } from './lib/crawlerAuditLogCap.js';
import { pruneAuditLog } from './audit/prune.js';
import { TAG_ROOT_MARKER, IS_TAG_ROOT_SQL, NOT_TAG_ROOT_SQL } from './lib/tagRoot.js';
import { startUpdateCheckJob } from './updates/job.js';

const WORKER_KEY_FILE = process.env.WORKER_KEY_FILE || '/data/uploads/.builtin-worker-key';

function writeWorkerKeyFile(apiKey) {
  try {
    mkdirSync(dirname(WORKER_KEY_FILE), { recursive: true });
    writeFileSync(WORKER_KEY_FILE, apiKey, { mode: 0o600, encoding: 'utf8' });
    console.log(`Built-in worker key written to ${WORKER_KEY_FILE}`);
  } catch (err) {
    console.warn(`Could not write worker key file (${WORKER_KEY_FILE}): ${err.message}`);
  }
}

const KEY_PREFIX = 'fgc_';
const KEY_RANDOM_BYTES = 32;
const BUILTIN_CRAWLER_NAME = 'Built-in Worker';
const BUILTIN_CRAWLER_PERMISSIONS = '["ingest","refreshViews","admin"]';

function generateApiKey() {
  const random = crypto.randomBytes(KEY_RANDOM_BYTES).toString('hex');
  return `${KEY_PREFIX}${random}`;
}

function hashKey(apiKey, salt) {
  return crypto.scryptSync(apiKey, salt, 64, { N: 16384, r: 8, p: 1 });
}

// Read the persisted worker key from the shared-volume file (the worker's
// source of truth). Returns the key, or null if absent/unreadable.
function readWorkerKeyFile() {
  try {
    const key = readFileSync(WORKER_KEY_FILE, 'utf8').trim();
    return key || null;
  } catch {
    return null;
  }
}

// Older versions let an admin disable the worker row or edit its permissions,
// which silently stops every crawler. Those edits are now refused by the API;
// re-enable / restore a row that was changed before the upgrade.
async function restoreBuiltinCrawlerAccess(existing) {
  const perms = Array.isArray(existing.permissions) ? existing.permissions : null;
  const needsRestore = existing.enabled === false || (perms !== null && !perms.includes('admin'));
  if (!needsRestore) return;
  await db.query(
    `UPDATE "Crawlers" SET enabled = TRUE, permissions = $1::jsonb WHERE id = $2`,
    [BUILTIN_CRAWLER_PERMISSIONS, existing.id]
  );
  console.log('Built-in Worker crawler re-enabled with its standard permissions');
}

// Ensure the built-in worker crawler exists and the worker has a valid API key.
//
// The key is persisted ONLY in two places: the scrypt hash in Crawlers (for
// auth verification) and the 0600 shared-volume file the worker reads. It is
// deliberately NOT stored in plaintext in the database — that copy was
// recoverable from a DB read (security finding H-02).
export async function ensureBuiltinCrawler() {
  // One-time scrub of the legacy plaintext key. Older versions persisted it in
  // WorkerConfig; it is no longer written or read, so remove it on upgrade.
  await db.query(`DELETE FROM "WorkerConfig" WHERE "configKey" = 'BUILTIN_CRAWLER_API_KEY'`).catch(() => {});

  // The worker row is identified by the bootstrap-owned isBuiltIn flag, never
  // by its display name (SEC-2026-09 M-06).
  const existing = await db.queryOne(
    `SELECT id, "apiKeyHash", "apiKeySalt", enabled, permissions FROM "Crawlers" WHERE "isBuiltIn" = TRUE`
  );

  if (existing) {
    await restoreBuiltinCrawlerAccess(existing);
    // Reuse the key on the shared volume IFF it still matches the stored scrypt
    // hash. Otherwise (file missing/stale, or a legacy 32-byte SHA-256 hash),
    // rotate: generate a new key, update the hash, and re-write the file.
    const fileKey = readWorkerKeyFile();
    const hash = existing.apiKeyHash;
    const salt = existing.apiKeySalt;
    const isScrypt = !!(hash && hash.length === 64 && salt);
    if (fileKey && isScrypt) {
      try {
        if (crypto.timingSafeEqual(hashKey(fileKey, salt), hash)) {
          return; // key on disk is valid — nothing to do
        }
      } catch { /* length mismatch etc. — fall through to rotate */ }
    }

    const apiKey = generateApiKey();
    const newSalt = crypto.randomBytes(32);
    const newHash = hashKey(apiKey, newSalt);
    const prefix = apiKey.slice(0, 8);
    await db.query(
      `UPDATE "Crawlers"
          SET "apiKeyHash" = $1, "apiKeySalt" = $2, "apiKeyPrefix" = $3,
              "lastRotatedAt" = (now() AT TIME ZONE 'utc')
        WHERE id = $4`,
      [newHash, newSalt, prefix, existing.id]
    );
    writeWorkerKeyFile(apiKey);
    console.log(`Built-in Worker key ${isScrypt ? 'rotated' : 'upgraded to scrypt'} (prefix: ${prefix})`);
    return;
  }

  console.log('Creating Built-in Worker crawler...');
  const apiKey = generateApiKey();
  const salt = crypto.randomBytes(32);
  const hash = hashKey(apiKey, salt);
  const prefix = apiKey.slice(0, 8);

  await db.query(
    `INSERT INTO "Crawlers"
       ("displayName", "description", "apiKeyHash", "apiKeySalt", "apiKeyPrefix", "createdBy", "permissions", "isBuiltIn")
     VALUES ($1, $2, $3, $4, $5, 'system-bootstrap', $6::jsonb, TRUE)`,
    [BUILTIN_CRAWLER_NAME, 'Auto-created crawler for the Docker worker container. Do not delete.',
     hash, salt, prefix, BUILTIN_CRAWLER_PERMISSIONS]
  );

  writeWorkerKeyFile(apiKey);
  console.log(`Built-in Worker crawler created (prefix: ${prefix})`);
}

// Periodic prune of the `_history` audit table AND finalisation of soft-deleted
// (tombstoned) rows. Reads ONE retention setting from WorkerConfig (default 180
// days): rows soft-deleted longer ago than that are hard-deleted, and history
// older than that is pruned. Runs once at startup (60s warm-up so it doesn't
// fight migrations) and then every 6 hours. Setting retention to 0 disables both.
function startHistoryPruneJob() {
  const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;
  const FIRST_RUN_DELAY_MS = 60 * 1000;
  const DEFAULT_DAYS = 180;
  const DEFAULT_TOKEN_IDLE_DAYS = 90;

  async function prune() {
    // Auto-revoke read API tokens (fgr_…) idle longer than READ_TOKEN_IDLE_DAYS
    // (default 90; 0 disables). Independent of history retention so it still runs
    // when that's switched off — keeps forgotten Power Query / BI credentials from
    // lingering as live read access.
    try {
      const idleCfg = await db.queryOne(
        `SELECT "configValue" FROM "WorkerConfig" WHERE "configKey" = $1`,
        ['READ_TOKEN_IDLE_DAYS']
      );
      const idleDays = idleCfg ? parseInt(idleCfg.configValue, 10) : DEFAULT_TOKEN_IDLE_DAYS;
      const revoked = await revokeIdleTokens(idleDays);
      for (const t of revoked) {
        console.log(`Read-token auto-revoke: revoked "${t.name}" (${t.tokenPrefix}…) — idle over ${idleDays} days`);
      }
    } catch (err) {
      console.error('Read-token idle revoke failed (will retry next interval):', err.message);
    }

    // Keep CrawlerAuditLog bounded per crawler (independent of history retention).
    try {
      const trimmed = await capCrawlerAuditLog(db, resolveAuditLogCap());
      if (trimmed > 0) console.log(`Crawler audit log: trimmed ${trimmed} row(s) beyond the per-crawler cap`);
    } catch (err) {
      console.error('Crawler audit log trim failed (will retry next interval):', err.message);
    }

    // The audit log of what people did has its own retention (Admin → Audit log).
    await pruneAuditLog();

    try {
      const r = await db.queryOne(
        `SELECT "configValue" FROM "WorkerConfig" WHERE "configKey" = $1`,
        ['HISTORY_RETENTION_DAYS']
      );
      const days = r ? parseInt(r.configValue, 10) : DEFAULT_DAYS;
      if (days <= 0) return; // disabled

      // Finalise tombstones first (the hard-delete writes the final 'D' history),
      // then prune the history table itself to the same window.
      const { purged } = await purgeExpiredTombstones(db, days);
      for (const [table, n] of Object.entries(purged)) {
        console.log(`Tombstone purge: hard-deleted ${n} ${table} soft-deleted over ${days} days ago`);
      }

      const del = await db.query(
        `DELETE FROM "_history" WHERE "changedAt" < now() - ($1::int * interval '1 day')`,
        [days]
      );
      if (del.rowCount > 0) {
        console.log(`History prune: deleted ${del.rowCount} row(s) older than ${days} days`);
      }
    } catch (err) {
      console.error('History/tombstone prune failed (will retry next interval):', err.message);
    }
  }

  setTimeout(prune, FIRST_RUN_DELAY_MS);
  setInterval(prune, PRUNE_INTERVAL_MS);
}

// ─── Tag-root bootstrap ─────────────────────────────────────────────────────
// Tags are stored as Contexts (contextType='Tag', variant='manual'). Without
// a parent they all sit at the top of the tree selector — one root per tag
// — which clutters the UI fast. We group them under a synthetic "Tags" root
// per targetType (Principal for user-tags, Resource for resource-tags). The
// same-targetType-throughout-a-tree invariant means we need one root per
// targetType rather than a single shared root.
//
// The root is itself a Tag context (contextType='Tag', contextCategory='Tag')
// carrying the extendedAttributes.tagRoot = true marker (lib/tagRoot.js) — a
// root is a context without a parent, not a type of its own.
//
// Idempotent: creates the roots if missing, reparents any orphan tags
// (parentContextId IS NULL, the root itself excluded) on every boot. Tags
// created via /api/tags after this also attach under the right root.
async function findTagRoot(targetType) {
  const row = await db.queryOne(
    `SELECT id FROM "Contexts"
      WHERE "contextType" = 'Tag'
        AND ${IS_TAG_ROOT_SQL}
        AND "targetType"  = $1
        AND "parentContextId" IS NULL
      LIMIT 1`,
    [targetType]
  );
  return row ? row.id : null;
}

async function insertTagRoot(targetType, description) {
  const id = crypto.randomUUID();
  await db.query(
    `INSERT INTO "Contexts"
       (id, variant, "targetType", "contextType", "contextCategory", "displayName", description,
        "createdByUser", "extendedAttributes")
     VALUES ($1, 'manual', $2, 'Tag', 'Tag', 'Tags', $3, 'system-bootstrap', $4::jsonb)`,
    [id, targetType, description, JSON.stringify(TAG_ROOT_MARKER)]
  );
  return id;
}

async function ensureTagRoots() {
  const TARGET_TYPES = ['Principal', 'Resource', 'Identity'];
  for (const targetType of TARGET_TYPES) {
    let rootId = await findTagRoot(targetType);
    if (!rootId) {
      rootId = await insertTagRoot(targetType, `Synthetic root grouping all ${targetType} tags. Created by bootstrap.`);
      console.log(`Tag-root: created Tags root for ${targetType}`);
    }
    const r = await db.query(
      `UPDATE "Contexts"
          SET "parentContextId" = $1
        WHERE "contextType"     = 'Tag'
          AND ${NOT_TAG_ROOT_SQL}
          AND "targetType"      = $2
          AND "parentContextId" IS NULL`,
      [rootId, targetType]
    );
    if (r.rowCount > 0) {
      console.log(`Tag-root: reparented ${r.rowCount} orphan ${targetType} tag(s)`);
    }
  }
}

// Used by tags.js POST. Returns the id of the Tags-group root for a given
// targetType, creating it if missing. Concurrency-safe: a duplicate INSERT
// is impossible because the SELECT-INSERT path runs inside one HTTP request
// and ensureTagRoots() at boot has already created the rows in practice.
export async function getOrCreateTagRoot(targetType) {
  const existing = await findTagRoot(targetType);
  if (existing) return existing;
  return insertTagRoot(targetType, `Synthetic root grouping all ${targetType} tags. Created on demand.`);
}

// Run database migrations as a hard startup prerequisite. This MUST complete
// before the HTTP server binds its port: the worker container starts polling
// the job-claim endpoint the moment the web port is up, and a crawler running
// against a mid-migration schema deadlocks against the migration's DDL locks
// (this is what hit a customer during a version upgrade). Migrating first
// guarantees a newer version always upgrades the schema before anything else
// touches the database.
// The assistants that use the report generator, each warmed only where its own
// feature is on and a model server is configured (their warmAtStartup decides).
// The paths are literals on purpose: the portable build bundles the API with
// esbuild, which only follows import() of a literal, so a path in a variable
// there resolves to a file that does not exist and the warm-up never ran.
export const GENERATOR_WARMUPS = [
  () => import('./nlreports/service.js'),
  () => import('./contextAssistant/service.js'),
];

// One after the other: the server has a single slot, so preparing both prompts at
// once would only queue behind itself. A failure in one never stops the next.
export async function warmReportGenerators(loaders = GENERATOR_WARMUPS, warn = console.warn) {
  for (const load of loaders) {
    try {
      const { warmAtStartup } = await load();
      await warmAtStartup();
    } catch (err) {
      warn('Report generator warm-up skipped:', err.message);
    }
  }
}

export async function migrateDatabase() {
  if (process.env.USE_SQL !== 'true') return;
  const pool = await db.getPool();
  await runMigrations(pool);
  // Stamp the DB's schema version now that migrations are confirmed applied.
  // Best-effort — a stamp failure must never block startup (it's a display value,
  // not a correctness gate; the runner already prevents double-running migrations).
  try {
    const stamped = await stampSchemaVersion();
    if (stamped) console.log(`Database schema version stamped: ${stamped}`);
  } catch (err) {
    console.warn('Schema-version stamp skipped:', err.message);
  }
}

// Reap stale jobs: mark ALL jobs stuck in 'running' or 'queued' as failed. After
// a container restart no worker process is continuing them; they're dead.
//
// index.js calls this after the migrations and BEFORE markSchemaReady(). That
// order is what makes the blanket WHERE safe: until the schema is ready the /api
// gate refuses every request that could queue a job, and the scheduler starts
// later still, in bootstrapWorker(). So every job seen here was left over from
// before this process started. It used to run inside bootstrapWorker(), after
// the gate had opened, and failed jobs a caller had only just queued (#1918).
//
// Never throws: a failed clean-up must not keep the schema gate closed.
export async function reapStaleJobs() {
  if (process.env.USE_SQL !== 'true') return 0;
  try {
    const reaped = await db.query(`
      UPDATE "CrawlerJobs"
         SET status = 'failed',
             "errorMessage" = 'Marked as failed by bootstrap — container restarted while job was running',
             "completedAt" = now()
       WHERE status IN ('running', 'queued')
    `);
    const count = reaped?.rowCount ?? 0;
    if (count > 0) console.log(`Reaped ${count} stale job(s) left over from before this start`);
    return count;
  } catch (err) {
    console.warn('Stale-job reap skipped:', err.message);
    return 0;
  }
}

export async function bootstrapWorker() {
  if (process.env.USE_SQL !== 'true') return;
  try {
    await ensureMasterKey();
    await ensureBuiltinCrawler();
    // Move any legacy plaintext crawler clientSecrets into the encrypted vault.
    try {
      await migrateCrawlerSecretsToVault();
    } catch (err) {
      console.warn('Crawler secret migration skipped:', err.message);
    }
    // Bind any pre-AAD vault rows to their id + scope (SEC-2026-09 L-04).
    try {
      await rebindLegacySecrets();
    } catch (err) {
      console.warn('Vault re-bind skipped:', err.message);
    }
    try {
      await seedContextAlgorithms();
    } catch (err) {
      // Non-critical: the ContextAlgorithms table is created by migration 018
      // so this can fail on fresh boots if that migration hasn't run yet —
      // it just means the Contexts plugins picker will be empty until next boot.
      console.warn('Context-algorithm seeding skipped:', err.message);
    }
    try {
      await ensureTagRoots();
    } catch (err) {
      console.warn('Tag-root bootstrap skipped:', err.message);
    }
    startHistoryPruneJob();
    startUpdateCheckJob();
    // Stale jobs from before this start were already reaped: index.js runs
    // reapStaleJobs() before the schema gate opens.
    startScheduler();

    // Staged loads live in memory; any stage table left by a previous run is
    // unreachable now (see ingest/stages.js).
    try {
      const { dropAbandonedStages } = await import('./ingest/stages.js');
      const dropped = await dropAbandonedStages();
      if (dropped) console.log(`Dropped ${dropped} abandoned ingest stage table(s)`);
    } catch (err) {
      console.warn('Stage cleanup skipped:', err.message);
    }

    // Migration 013 creates the matrix materialized views WITH NO DATA, so on
    // first boot they are empty until something builds them — and a view that was
    // refreshed once while the database was still empty stays populated-AND-empty
    // forever, because `ispopulated` says it is fine. Build them here in those two
    // cases only. A populated, non-empty view is NOT refreshed on start: at scale
    // that is minutes of work and gigabytes of result, and it used to run on every
    // restart — including the restart after a crash (scale-rehearsal.md).
    //
    // The rebuild runs in the background, so nothing here can hold up the port
    // index.js has already bound.
    try {
      const { ensureMatrixViewsPopulated } = await import('./routes/ingest.js');
      const outcome = await ensureMatrixViewsPopulated();
      console.log(`Matrix views at startup: ${outcome}`);
    } catch (err) {
      console.warn('Matrix-view population skipped:', err.message);
    }
    // Report generator (experimental): prepare the model's prompt cache in the
    // background. Never blocks startup.
    void warmReportGenerators();
    console.log('Bootstrap complete');
  } catch (err) {
    console.error('Bootstrap failed (will retry on next request):', err.message);
  }
}
