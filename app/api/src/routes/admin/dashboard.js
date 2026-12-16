// Dashboard read endpoints — /api/admin/dashboard-stats (one-shot overview),
// /api/admin/dashboard-timeseries (daily snapshot history for the Trends tab),
// /api/admin/dashboard-attention (what failed, ran late or waits: the Home "!"
// marker) and /api/admin/dashboard-breakdown (resources and accounts by kind,
// plus last week's totals for the weekly change).
//
// Extracted verbatim from routes/admin.js (audit finding C1). Mounted by
// routes/admin.js via router.use(), so the public paths are unchanged. No
// behaviour change — pure code move.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { requirePermission, holdsPermission } from '../../middleware/auth.js';
import { ALL_PERMISSION_KEYS } from '../../auth/permissions.js';
import { riskScoringEnabled } from '../../featureFlags.js';
import { loadAttention } from '../../dashboard/attention.js';

const router = Router();
// Shown to every mapped role on the Dashboard; a zero-role caller is refused
// (SEC-2026-09 M-01).
const readDashboard = requirePermission(...ALL_PERMISSION_KEYS);

// ─── Dashboard stats — one-shot overview of loaded data ────────────────────
//
// Used by the Dashboard / landing page to show a summary of what's in the
// system. Returns counts for every entity type, plus the risk-scoring
// feature status and a flag indicating whether any crawler has ever run.
//
// Single round-trip to the database: one multi-value SELECT. If any table
// doesn't exist yet (fresh install before migrations fully land) each
// subquery falls back to zero via COALESCE.
// The risk-scoring part of the stats. While the experimental riskScoring flag is
// off the dashboard says nothing about it: the risk counts are dropped from
// `stats` (mutated) and there is no llmConfigured. Exported for unit testing.
export const RISK_STAT_KEYS = ['riskScores', 'activeRiskProfile', 'activeClassifiers'];
export async function riskStatus(stats) {
  if (!(await riskScoringEnabled())) {
    for (const k of RISK_STAT_KEYS) delete stats[k];
    return {};
  }
  // Is the risk-scoring LLM configured? (needed for risk-scoring readiness)
  let llmConfigured = false;
  try {
    const cfg = await db.queryOne(
      `SELECT 1 FROM "WorkerConfig" WHERE "configKey" = 'LLM_CONFIG'`
    );
    const key = await db.queryOne(`SELECT 1 FROM "Secrets" WHERE id = 'llm.apikey'`);
    llmConfigured = !!(cfg && key);
  } catch { /* Secrets table may not exist on very old deployments */ }
  return { llmConfigured };
}

router.get('/admin/dashboard-stats', readDashboard, async (_req, res) => {
  if (process.env.USE_SQL !== 'true') return res.status(503).json({ error: 'SQL not configured' });
  try {
    // Two-pass approach to keep the Home page snappy on large datasets:
    //  1. Use `pg_class.reltuples` for the big tables where an exact count
    //     would require a sequential scan (ResourceAssignments is 1.5M rows
    //     in the load-test dataset and `SELECT COUNT(*)` takes ~1 second
    //     per query — 15 of these in a row is the bottleneck). reltuples
    //     is an estimate maintained by ANALYZE and is accurate to within
    //     a few percent for a dashboard. Good enough for Home.
    //  2. Use exact COUNT(*) only for the small tables and for filtered
    //     counts that can go through an index.
    //
    // The dashboard is never treated as a source of truth — detail pages
    // compute their own exact counts. For the landing page, fast + close
    // beats slow + perfect.
    //
    // The exact counts are of CURRENT rows: a soft-deleted ("deletedAt" set)
    // business role or assignment is history, not something the tenant has.
    // The reltuples estimates can't filter and are left as-is by design.
    const stats = await db.queryOne(`
      WITH estimates AS (
        SELECT relname, reltuples::bigint AS est
          FROM pg_class
         WHERE relname IN (
           'Systems','Resources','Principals','Identities',
           'ResourceAssignments','ResourceRelationships','Contexts',
           'IdentityMembers','CertificationDecisions','GraphSyncLog','RiskScores'
         )
           AND relkind = 'r'
      )
      SELECT
        (SELECT COUNT(*)::int FROM "Systems")                                                              AS "systems",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'Resources'), 0), 0)::int              AS "resources",
        (SELECT COUNT(*)::int FROM "Resources" WHERE "resourceType" = 'BusinessRole' AND "deletedAt" IS NULL) AS "businessRoles",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'Principals'), 0), 0)::int             AS "principals",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'Identities'), 0), 0)::int             AS "identities",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'ResourceAssignments'), 0), 0)::int    AS "assignments",
        (SELECT COUNT(*)::int FROM "ResourceAssignments" WHERE "governed" = true AND "deletedAt" IS NULL) AS "governedAssignments",
        (SELECT COUNT(*)::int FROM "ResourceAssignments" WHERE "identityId" IS NOT NULL AND "deletedAt" IS NULL) AS "identityAssignments",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'ResourceRelationships'), 0), 0)::int  AS "relationships",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'Contexts'), 0), 0)::int               AS "contexts",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'IdentityMembers'), 0), 0)::int       AS "identityMembers",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'CertificationDecisions'), 0), 0)::int AS "certifications",
        (SELECT COUNT(*)::int FROM "GraphSyncLog")                                                         AS "syncLogEntries",
        (SELECT MAX("StartTime") FROM "GraphSyncLog")                                          AS "lastSyncAt",
        GREATEST(COALESCE((SELECT est FROM estimates WHERE relname = 'RiskScores'), 0), 0)::int             AS "riskScores",
        (SELECT COUNT(*)::int FROM "RiskProfiles" WHERE "isActive")                            AS "activeRiskProfile",
        (SELECT COUNT(*)::int FROM "RiskClassifiers" WHERE "isActive")                         AS "activeClassifiers",
        (  (SELECT COUNT(*)::int FROM "CrawlerConfigs" WHERE enabled)
         + (SELECT COUNT(*)::int FROM "Crawlers" WHERE enabled AND NOT "isBuiltIn")
        )                                                                                      AS "enabledCrawlers",
        (SELECT COUNT(*)::int FROM "CrawlerJobs" WHERE status = 'running')                     AS "runningJobs"
    `);

    const risk = await riskStatus(stats);

    // pg_class.reltuples is always 0 in PGlite (no stats collector process),
    // so fall back to an exact COUNT when DESKTOP_MODE is set and reltuples says empty.
    let hasData = (stats.principals || 0) + (stats.resources || 0) > 0;
    if (!hasData && process.env.DESKTOP_MODE === 'true') {
      const check = await db.queryOne(
        `SELECT (SELECT COUNT(*)::int FROM "Principals") + (SELECT COUNT(*)::int FROM "Resources") AS total`
      );
      hasData = (check?.total || 0) > 0;
    }
    res.json({ ...stats, ...risk, hasData });
  } catch (err) {
    console.error('dashboard-stats failed:', err.message);
    res.status(500).json({ error: 'Failed to fetch dashboard stats' });
  }
});

// ─── Needs attention — the "!" marker on the Home page ─────────────────────
//
// Failed, late or waiting background work (dashboard/attention.js). Everyone
// who sees the Dashboard sees the list; a failed run's error text only goes to
// callers who may open that run's settings.
router.get('/admin/dashboard-attention', readDashboard, async (req, res) => {
  if (process.env.USE_SQL !== 'true') return res.json({ items: [] });
  try {
    const items = await loadAttention(db.query, { detail: (permission) => holdsPermission(req, permission) });
    res.json({ items });
  } catch (err) {
    console.error('dashboard-attention failed:', err.message);
    res.status(500).json({ error: 'Failed to check what needs attention' });
  }
});

// ─── Dashboard breakdown — the "What is loaded" detail ─────────────────────
//
// Resources and accounts by kind, plus the snapshot of a week ago so the totals
// can say what changed. Counts are of current rows (no soft-deleted history);
// business roles are left out of the resource kinds — they have their own tile.
export const BREAKDOWN_SQL = {
  resourceKinds: `
    SELECT "resourceType" AS kind, COUNT(*)::int AS count
      FROM "Resources"
     WHERE "deletedAt" IS NULL AND "resourceType" IS NOT NULL AND "resourceType" <> 'BusinessRole'
     GROUP BY "resourceType" ORDER BY count DESC`,
  accountKinds: `
    SELECT COALESCE("principalType", 'User') AS kind, COUNT(*)::int AS count
      FROM "Principals"
     WHERE "deletedAt" IS NULL
     GROUP BY 1 ORDER BY count DESC`,
  weekAgo: `
    SELECT "snapshotDate"::text AS date, "systems", "resources", "businessRoles", "principals",
           "identities", "assignments", "governedAssignments", "contexts"
      FROM "DashboardSnapshots"
     WHERE "snapshotDate" <= CURRENT_DATE - 7
     ORDER BY "snapshotDate" DESC LIMIT 1`,
};

router.get('/admin/dashboard-breakdown', readDashboard, async (_req, res) => {
  if (process.env.USE_SQL !== 'true') return res.status(503).json({ error: 'SQL not configured' });
  try {
    const [resourceKinds, accountKinds, weekAgo] = await Promise.all([
      db.query(BREAKDOWN_SQL.resourceKinds),
      db.query(BREAKDOWN_SQL.accountKinds),
      db.query(BREAKDOWN_SQL.weekAgo),
    ]);
    res.json({ resourceKinds: resourceKinds.rows, accountKinds: accountKinds.rows, weekAgo: weekAgo.rows[0] ?? null });
  } catch (err) {
    console.error('dashboard-breakdown failed:', err.message);
    res.status(500).json({ error: 'Failed to fetch dashboard breakdown' });
  }
});

// ─── Dashboard timeseries — daily snapshot history for the Trends tab ──────
//
// Returns the last N days of dashboard counts, written daily by the
// scheduler (see scheduler.js → captureDashboardSnapshotIfMissing). Used
// by the Trends tab to plot growth over time for users, resources,
// assignments, and the % of assignments that are governed.
//
// We deliberately do NOT backfill from history — the chart starts on the
// day migration 027 applied and grows from there.
router.get('/admin/dashboard-timeseries', readDashboard, async (req, res) => {
  if (process.env.USE_SQL !== 'true') return res.status(503).json({ error: 'SQL not configured' });
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 90, 1), 730);
    // Existence check — table won't exist on a fresh DB before migration 027.
    const exists = await db.queryOne(`SELECT to_regclass('"DashboardSnapshots"') AS t`);
    if (!exists?.t) return res.json({ days, data: [] });

    const result = await db.query(
      `SELECT
         "snapshotDate"::text AS date,
         "systems", "resources", "businessRoles", "principals",
         "identities", "assignments", "governedAssignments",
         "relationships", "contexts", "identityMembers", "certifications"
       FROM "DashboardSnapshots"
       WHERE "snapshotDate" >= (CURRENT_DATE - ($1 || ' days')::interval)
       ORDER BY "snapshotDate" ASC`,
      [String(days)],
    );
    res.json({ days, data: result.rows || [] });
  } catch (err) {
    console.error('dashboard-timeseries failed:', err.message);
    res.status(500).json({ error: 'Failed to fetch dashboard timeseries' });
  }
});

export default router;
