import { Router } from 'express';
import * as db from '../db/connection.js';
import { timedQuery } from '../perf/sqlTimer.js';
import { catalogJoinSql } from '../lib/businessRoleCatalog.js';
import { lastReviewCtes } from '../lib/businessRoleReview.js';

const router = Router();
const useSql = process.env.USE_SQL === 'true';

// Helper: try query, return empty on failure (view/table may not exist)
async function safeQuery(pool, label, res, sql) {
  try {
    const r = await timedQuery(pool, label, res, sql, []);
    return r.rows;
  } catch {
    return [];
  }
}

// Per business role: its newest review campaign and how it went
// (lib/businessRoleReview.js, the one definition). A business role deleted in
// the source (soft delete, migration 040) is history: it no longer counts
// toward review compliance.
const LAST_REVIEW_CTE = `
WITH ${lastReviewCtes(`WHERE NOT EXISTS (SELECT 1 FROM "Resources" dr
                      WHERE dr.id = cd."resourceId" AND dr."deletedAt" IS NOT NULL)`)}`;

// ────────────────────────────────────────────────────────────────
// GET /api/governance/summary — AP-centric review compliance KPIs
// ────────────────────────────────────────────────────────────────
router.get('/governance/summary', async (req, res) => {
  if (!useSql) return res.json({});
  try {
    const pool = await db.getPool();

    const rows = await safeQuery(pool, 'gov-summary', res,
      `${LAST_REVIEW_CTE}
      SELECT
        COUNT(*)::int AS "totalAPs",
        SUM(CASE WHEN "complianceStatus" = 'Compliant'    THEN 1 ELSE 0 END)::int AS compliant,
        SUM(CASE WHEN "complianceStatus" = 'Missed'       THEN 1 ELSE 0 END)::int AS overdue,
        SUM(CASE WHEN "complianceStatus" = 'Reviewed Late' THEN 1 ELSE 0 END)::int AS "reviewedLate",
        SUM(CASE WHEN "complianceStatus" = 'In Progress'  THEN 1 ELSE 0 END)::int AS "inProgress"
      FROM "LastReviewPerAP"`);

    const s = rows[0] || {};

    res.json({
      totalAPs: s.totalAPs || 0,
      compliant: s.compliant || 0,
      overdue: s.overdue || 0,
      reviewedLate: s.reviewedLate || 0,
      inProgress: s.inProgress || 0,
    });
  } catch (err) {
    console.error('Error fetching governance summary:', err.message);
    res.status(500).json({ error: 'Failed to fetch governance summary' });
  }
});

// ────────────────────────────────────────────────────────────────
// GET /api/governance/review-compliance — Per-AP last review status
// ?filter=compliant|overdue|reviewed-late|in-progress (optional)
// ?category=categoryId (optional)
// ────────────────────────────────────────────────────────────────
router.get('/governance/review-compliance', async (req, res) => {
  if (!useSql) return res.json([]);
  try {
    const filter = req.query.filter;
    const categoryId = req.query.category;

    let filterClause = '';
    if (filter === 'overdue') {
      filterClause = `AND lr."complianceStatus" = 'Missed'`;
    } else if (filter === 'reviewed-late') {
      filterClause = `AND lr."complianceStatus" = 'Reviewed Late'`;
    } else if (filter === 'compliant') {
      filterClause = `AND lr."complianceStatus" = 'Compliant'`;
    } else if (filter === 'in-progress') {
      filterClause = `AND lr."complianceStatus" = 'In Progress'`;
    }

    let categoryClause = '';
    const params = [];
    if (categoryId) {
      if (categoryId === 'uncategorized') {
        categoryClause = `AND ca."categoryId" IS NULL`;
      } else {
        params.push(parseInt(categoryId, 10));
        categoryClause = `AND ca."categoryId" = $${params.length}`;
      }
    }

    const result = await db.query(
      `${LAST_REVIEW_CTE}
      SELECT
        ap.id AS "resourceId",
        ap."displayName"   AS "accessPackageName",
        c."displayName"    AS "catalogName",
        cat.name           AS "categoryName",
        cat.color          AS "categoryColor",
        lr."complianceStatus",
        lr.deadline,
        lr."daysOverdue",
        lr."totalDecisions",
        lr."onTime",
        lr."reviewedLate",
        lr."notReviewed",
        lr."lastReviewDate" AS "lastReviewedDate",
        lr."lastReviewedBy",
        lr."campaignStatus"
      FROM "LastReviewPerAP" lr
        INNER JOIN "Resources" ap ON lr."resourceId" = ap.id AND ap."resourceType" = 'BusinessRole'
        ${catalogJoinSql('ap.id')}
        LEFT JOIN "GovernanceCategoryAssignments" ca ON LOWER(ap.id::text) = LOWER(ca."resourceId")
        LEFT JOIN "GovernanceCategories" cat ON ca."categoryId" = cat.id
      WHERE 1=1 ${filterClause} ${categoryClause}
      ORDER BY
        CASE lr."complianceStatus"
          WHEN 'Missed'        THEN 1
          WHEN 'Reviewed Late' THEN 2
          WHEN 'In Progress'   THEN 3
          WHEN 'Compliant'     THEN 4
          ELSE 5
        END,
        lr."daysOverdue" DESC`, params);
    res.json(result.rows);
  } catch (err) {
    console.error('review-compliance failed:', err.message);
    res.json([]);
  }
});

// ────────────────────────────────────────────────────────────────
// GET /api/governance/categories — Available categories for filtering
// ────────────────────────────────────────────────────────────────
router.get('/governance/categories', async (req, res) => {
  if (!useSql) return res.json([]);
  try {
    const pool = await db.getPool();
    const rows = await safeQuery(pool, 'gov-categories', res,
      `SELECT id, name, color FROM "GovernanceCategories" ORDER BY name`);
    res.json(rows);
  } catch {
    res.json([]);
  }
});

export default router;
