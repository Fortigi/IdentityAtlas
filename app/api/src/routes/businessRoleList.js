// The Business roles list: GET /api/access-packages (business roles are
// Resources rows with resourceType 'BusinessRole') and the fields it can add as
// columns, GET /api/access-package-columns. A business role carries tags like
// any resource (manual Tag contexts, routes/tags); the categories it once had
// became tags in migration 132.

import { Router } from 'express';
import { likeContains } from '../db/sqlParams.js';
import { lastReviewCtes } from '../lib/businessRoleReview.js';
import { catalogJoinSql } from '../lib/businessRoleCatalog.js';
import { ACCESS_MODEL_AGGREGATES, deriveAccessModel, deriveControl, holderCountSql, resourceCountSql } from '../lib/businessRoleAccessModel.js';
import { parseColumnsParam, buildListColumns, attachListColumns } from '../lib/listColumns.js';
import { businessRoleColumns } from '../lib/businessRoleColumns.js';
import { getResourceColumns } from '../db/columnCache.js';
import { parseTags } from './tags.js';
import { UUID_RE } from './tags/shared.js';
import { TAG_SORT_KEY, tagNamesSql } from '../lib/tagSort.js';

const router = Router();
const useSql = process.env.USE_SQL === 'true';

let db = null;
if (useSql) {
  db = await import('../db/connection.js');
}

// The list's older assignment-type label, from the policy counts of one row.
function listAssignmentType(r) {
  if (!(r.policyCount > 0)) return null;
  const requestBasedCount = r.policyCount - r.autoAddCount - r.autoRemoveOnlyCount;
  if (r.autoAddCount > 0 && (requestBasedCount > 0 || r.autoRemoveOnlyCount > 0)) return 'Both';
  if (r.autoAddCount > 0) return 'Auto-assigned';
  if (r.autoRemoveOnlyCount > 0) return 'Request-based with auto-removal';
  return 'Request-based';
}

// A role's tags as `id:name:color|…` (parseTags), the same string the Resources
// list builds (routes/resources.js).
const TAG_STRING_SQL = `(SELECT string_agg(t.id::text || ':' || t."name" || ':' || t."color", '|' ORDER BY t."name")
                FROM "GraphTagAssignments" ta
                JOIN "GraphTags" t ON ta."tagId" = t.id AND t."entityType" IN ('resource', 'group')
               WHERE ta."entityId" = UPPER(ap.id::text))`;

// WHERE clause + bound params for the business-role list and its count query.
// Business roles deleted in the source are kept as history (soft delete,
// migration 040): hidden by default, revealed with ?includeDeleted=true — the
// same convention as the Resources list (resources/list.js).
export function buildAccessPackagesWhere(query, search) {
  const params = [];
  const where = [`ap."resourceType" = 'BusinessRole'`];
  if (query.includeDeleted !== 'true') where.push(`ap."deletedAt" IS NULL`);
  if (search) {
    params.push(likeContains(search));
    where.push(`(ap."displayName" ILIKE $${params.length} ESCAPE '\\' OR c."displayName" ILIKE $${params.length} ESCAPE '\\')`);
  }
  // ?tagId=: only the roles carrying that tag (a manual Tag context). An id
  // that is not a uuid matches nothing rather than being ignored.
  if (query.tagId) {
    if (UUID_RE.test(String(query.tagId))) {
      params.push(String(query.tagId).toLowerCase());
      where.push(`EXISTS (SELECT 1 FROM "ContextMembers" tm WHERE tm."contextId" = $${params.length}::uuid AND tm."memberId" = ap.id)`);
    } else {
      where.push('FALSE');
    }
  }
  return { params, whereSql: where.join(' AND ') };
}

// ─── GET /api/access-packages ────────────────────────────────────
// Paginated list of business roles (resources where resourceType='BusinessRole')
// with its role portfolio, policy and assignment counts and its tags.
router.get('/access-packages', async (req, res) => {
  try {
    if (!useSql) return res.json({ data: [], total: 0 });

    const search = (req.query.search || '').trim().slice(0, 200);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const SORT_COL_MAP = {
      displayName:      'ap."displayName"',
      totalAssignments: '"totalAssignments"',
      userCount:        '"userCount"',
      resourceCount:    '"resourceCount"',
      catalog:          'catalogName',
      [TAG_SORT_KEY]:   tagNamesSql('ap.id', 'Resource'),
    };
    // Own keys only — an inherited name is not a sort column (SEC-2026-09 L-15).
    const sortExpr = Object.hasOwn(SORT_COL_MAP, req.query.sortCol) ? SORT_COL_MAP[req.query.sortCol] : 'ap."displayName"';
    // An untagged role has no tag names: last, whichever way the list runs.
    const sortDir = (req.query.sortDir === 'desc' ? 'DESC' : 'ASC') + (req.query.sortCol === TAG_SORT_KEY ? ' NULLS LAST, ap.id' : '');

    const p = await db.getPool();

    const { params, whereSql } = buildAccessPackagesWhere(req.query, search);

    // Columns the user added to the table — a business role is a Resources row,
    // so any field lib/businessRoleColumns.js offers reads as on Resources.
    // The column lookup is only needed (and only made) when columns were asked for.
    const requestedCols = parseColumnsParam(req.query);
    const colNames = requestedCols.length ? new Set((await getResourceColumns(p)).map(c => c.name)) : new Set();
    const listCols = buildListColumns(requestedCols, { table: 'resources', alias: 'ap', colNames });

    params.push(limit);
    const limitIdx = params.length;
    params.push(offset);
    const offsetIdx = params.length;

    // Review compliance is computed only when CertificationDecisions exists
    // (lib/businessRoleReview.js, shared with the team overview).
    const hasReviewTable = await db.queryOne(
      `SELECT to_regclass('"CertificationDecisions"') AS t`
    ).then(r => !!r?.t).catch(() => false);

    const reviewCte = hasReviewTable ? `, ${lastReviewCtes()}` : '';

    const reviewCols = hasReviewTable
      ? `, lr."lastReviewDate", lr."lastReviewedBy", lr."complianceStatus", lr.deadline AS "reviewDeadline", COALESCE(lr."daysOverdue", 0) AS "daysOverdue"`
      : `, NULL AS "lastReviewDate", NULL AS "lastReviewedBy", NULL AS "complianceStatus", NULL AS "reviewDeadline", 0 AS "daysOverdue"`;
    const reviewJoin = hasReviewTable
      ? `LEFT JOIN "LastReviewPerAP" lr ON lr."resourceId" = ap.id`
      : '';

    const dataSql = `
      WITH ac AS (
        -- Live assignments held by live principals only: a tombstoned
        -- assignment, or one held by a deleted account, is history.
        SELECT ra."resourceId", COUNT(*)::int AS cnt
          FROM "ResourceAssignments" ra
          JOIN "Principals" pr ON pr.id = ra."principalId" AND pr."deletedAt" IS NULL
         WHERE ra."governed" = true
           AND (LOWER(ra.state) = 'delivered' OR ra.state IS NULL)
           AND ra."deletedAt" IS NULL
         GROUP BY ra."resourceId"
      ), pc AS (
        SELECT "resourceId",
               COUNT(*)::int AS "policyCount",
               SUM(CASE WHEN "hasAutoAddRule" THEN 1 ELSE 0 END)::int AS "autoAddCount",
               SUM(CASE WHEN COALESCE("hasAutoAddRule", false) = false AND "hasAutoRemoveRule" THEN 1 ELSE 0 END)::int AS "autoRemoveOnlyCount",
               BOOL_OR(COALESCE("hasAccessReview", false)) AS "hasReviewConfigured",
               ${ACCESS_MODEL_AGGREGATES}
          FROM "AssignmentPolicies"
         GROUP BY "resourceId"
      )${reviewCte}
      SELECT ap.id, ap."displayName", ap.description, ap."deletedAt",
             c."displayName" AS "catalogName", c.id AS "catalogId",
             COALESCE(ac.cnt, 0) AS "totalAssignments",
             ${holderCountSql('ap.id')} AS "userCount",
             ${resourceCountSql('ap.id')} AS "resourceCount",
             ${TAG_STRING_SQL} AS "tagString",
             COALESCE(pc."policyCount", 0) AS "policyCount",
             COALESCE(pc."autoAddCount", 0) AS "autoAddCount",
             COALESCE(pc."autoRemoveOnlyCount", 0) AS "autoRemoveOnlyCount",
             COALESCE(pc."hasReviewConfigured", false) AS "hasReviewConfigured",
             pc."inRule", pc."inRequest", pc."inAssigned",
             pc."outRule", pc."outReview", pc."outExpiry", pc."outManual"
             ${reviewCols}${listCols.selectSql}
        FROM "Resources" ap
        ${catalogJoinSql('ap.id')}
        LEFT JOIN ac ON ap.id::text = ac."resourceId"::text
        LEFT JOIN pc ON ap.id::text = pc."resourceId"::text
        ${reviewJoin}
       WHERE ${whereSql}
       ORDER BY ${sortExpr} ${sortDir}
       LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `;

    const countSql = `
      SELECT COUNT(*)::int AS total
        FROM "Resources" ap
        ${catalogJoinSql('ap.id')}
       WHERE ${whereSql}
    `;

    const dataRes = await db.query(dataSql, params);
    const countRes = await db.query(countSql, params.slice(0, params.length - 2));

    const data = dataRes.rows.map(row => attachListColumns(row, listCols.keys)).map(r => {
      const assignmentType = listAssignmentType(r);
      const accessModel = deriveAccessModel(r);
      return {
        id: r.id,
        displayName: r.displayName,
        description: r.description,
        deletedAt: r.deletedAt || null,
        catalogName: r.catalogName,
        catalogId: r.catalogId,
        totalAssignments: r.totalAssignments,
        userCount: r.userCount ?? 0,
        resourceCount: r.resourceCount ?? 0,
        tags: parseTags(r.tagString),
        assignmentType,
        accessModel: { ...accessModel, ...deriveControl(accessModel) },
        lastReviewDate: r.lastReviewDate || null,
        lastReviewedBy: r.lastReviewedBy || null,
        // Suppress Overdue/In Progress when there are no active assignments — the reviewer
        // would see nothing pending, so showing overdue is misleading.
        complianceStatus: (r.totalAssignments === 0 && (r.complianceStatus === 'Overdue' || r.complianceStatus === 'In Progress'))
          ? null
          : r.complianceStatus || null,
        reviewDeadline: r.reviewDeadline || null,
        daysOverdue: r.daysOverdue || 0,
        hasReviewConfigured: !!r.hasReviewConfigured,
        reviewerInfo: r.reviewerInfo || null,
        missedReviewsCount: r.missedReviewsCount || 0,
        ...(r.columns ? { columns: r.columns } : {}),
      };
    });

    res.json({ data, total: countRes.rows[0]?.total || 0 });
  } catch (err) {
    console.error('GET /access-packages failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/access-package-columns ─────────────────────────────
// The fields the Business roles page can add as columns (lib/businessRoleColumns.js),
// in the shape of the other list pages' columns endpoints.
router.get('/access-package-columns', async (req, res) => {
  try {
    if (!useSql) return res.json([]);
    return res.json(await businessRoleColumns());
  } catch (err) {
    console.error('GET /access-package-columns failed:', err.message);
    return res.json([]);
  }
});

export default router;
