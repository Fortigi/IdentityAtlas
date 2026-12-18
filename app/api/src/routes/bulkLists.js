// Bulk list endpoints for the join-table entities (ResourceAssignments,
// IdentityMembers, ResourceRelationships). The UI never needed flat
// listings of these — every existing route returns them scoped to a single
// resource/principal/identity. The Excel Power Query export does need the
// flat versions, so we add them here.
//
// All three follow the same shape: paginated (limit/offset, default 1000,
// max 10000), optional ?systemId filter, returns { data: [...], total: N }.
// Larger default page size than the entity list endpoints because Power
// Query is happiest when it can walk through fewer pages.

import { Router } from 'express';
import * as db from '../db/connection.js';

const router = Router();

const DEFAULT_LIMIT = 1000;
const MAX_LIMIT = 10000;

function parsePaging(req) {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const systemIdRaw = (req.query.systemId || '').toString().trim();
  const systemId = /^\d+$/.test(systemIdRaw) ? parseInt(systemIdRaw, 10) : null;
  return { limit, offset, systemId };
}

// Run the data + count queries in parallel against a single WHERE clause that
// uses $1 for the optional systemId. Each table picks its own column set; the
// rest is mechanical.
async function runListAndCount({ table, alias, columns, orderBy, dataWhere, countWhere, systemId, limit, offset }) {
  const dataParams = systemId !== null ? [systemId, limit, offset] : [limit, offset];
  const dataLimitOffset = systemId !== null ? '$2 OFFSET $3' : '$1 OFFSET $2';

  const listP = db.query(
    `SELECT ${columns}
       FROM "${table}" ${alias}
       ${dataWhere}
      ORDER BY ${orderBy}
      LIMIT ${dataLimitOffset}`,
    dataParams
  );

  // COUNT(*) only on the first page. The Excel Power Query workbook reads `total`
  // once from page 1 and pages by row count thereafter, so re-running a full-table
  // COUNT on every page was a full scan per page — crippling on large tenants.
  if (offset > 0) {
    const list = await listP;
    return { data: list.rows, total: null };
  }

  const countParams = systemId !== null ? [systemId] : [];
  const [list, count] = await Promise.all([
    listP,
    db.queryOne(
      `SELECT COUNT(*)::int AS total FROM "${table}" ${alias} ${countWhere}`,
      countParams
    ),
  ]);
  return { data: list.rows, total: count?.total || 0 };
}

// ─── GET /api/assignments ────────────────────────────────────────
// Flat listing of "who has access to what" rows from ResourceAssignments.
router.get('/assignments', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const result = await runListAndCount({
      table: 'ResourceAssignments',
      alias: 'ra',
      columns: `ra."resourceId", ra."principalId", ra."assignmentType", ra."governed",
                ra."systemId", ra."principalType", ra."complianceState", ra."policyId",
                ra."state", ra."assignmentStatus", ra."expirationDateTime",
                ra."extendedAttributes"`,
      orderBy: `ra."resourceId", ra."principalId", ra."assignmentType"`,
      dataWhere:  systemId !== null ? `WHERE ra."systemId" = $1` : '',
      countWhere: systemId !== null ? `WHERE ra."systemId" = $1` : '',
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /assignments failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/identity-members ───────────────────────────────────
// Flat listing of identity ↔ principal links. Optional systemId filters by
// the principal's home system (IdentityMembers itself doesn't carry it).
router.get('/identity-members', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null
      ? `WHERE EXISTS (SELECT 1 FROM "Principals" p
                        WHERE p.id = im."principalId" AND p."systemId" = $1)`
      : '';
    const result = await runListAndCount({
      table: 'IdentityMembers',
      alias: 'im',
      columns: `im."identityId", im."principalId", im."isPrimary",
                im."isHrAuthoritative", im."accountType", im."accountTypePattern",
                im."accountEnabled", im."displayName"`,
      orderBy: `im."identityId", im."principalId"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /identity-members failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/resource-relationships ─────────────────────────────
// Flat listing of parent↔child resource links (Contains, GrantsAccessTo).
router.get('/resource-relationships', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null ? `WHERE rr."systemId" = $1` : '';
    const result = await runListAndCount({
      table: 'ResourceRelationships',
      alias: 'rr',
      columns: `rr."parentResourceId", rr."childResourceId", rr."relationshipType",
                rr."systemId", rr."roleName", rr."roleOriginSystem",
                rr."extendedAttributes"`,
      orderBy: `rr."parentResourceId", rr."childResourceId", rr."relationshipType"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /resource-relationships failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/context-list ───────────────────────────────────────
// Flat listing of ALL contexts (departments, OUs, tags, clusters, ...). The
// per-root /api/contexts endpoint returns only top-level contexts; the export
// needs every row. Optional ?systemId filters synced contexts by scope system.
router.get('/context-list', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null ? `WHERE c."scopeSystemId" = $1` : '';
    const result = await runListAndCount({
      table: 'Contexts',
      alias: 'c',
      columns: `c.id, c.variant, c."targetType", c."contextType", c."displayName",
                c.description, c."parentContextId", c."scopeSystemId",
                c."directMemberCount", c."totalMemberCount", c."extendedAttributes"`,
      orderBy: `c."contextType", c."displayName"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /context-list failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/context-members ────────────────────────────────────
// Flat listing of context membership — which entity (by memberType + memberId)
// belongs to which context. Optional ?systemId filters via the context's scope.
router.get('/context-members', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null
      ? `WHERE EXISTS (SELECT 1 FROM "Contexts" c WHERE c.id = cm."contextId" AND c."scopeSystemId" = $1)`
      : '';
    const result = await runListAndCount({
      table: 'ContextMembers',
      alias: 'cm',
      columns: `cm."contextId", cm."memberType", cm."memberId", cm."addedBy", cm."addedAt"`,
      orderBy: `cm."contextId", cm."memberId"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /context-members failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/assignment-policies ────────────────────────────────
// Flat listing of assignment policies — the rules (auto-add/remove, access
// review settings) that govern how a business role / access package is granted.
router.get('/assignment-policies', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null ? `WHERE ap."systemId" = $1` : '';
    const result = await runListAndCount({
      table: 'AssignmentPolicies',
      alias: 'ap',
      columns: `ap.id, ap."systemId", ap."resourceId", ap."displayName",
                ap.description, ap."allowedTargetScope", ap."hasAutoAddRule",
                ap."hasAutoRemoveRule", ap."hasAccessReview",
                ap."createdDateTime", ap."modifiedDateTime", ap."extendedAttributes"`,
      orderBy: `ap."displayName"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /assignment-policies failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/assignment-requests ────────────────────────────────
// Flat listing of access requests — the request/approval workflow rows behind
// governed assignments.
router.get('/assignment-requests', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null ? `WHERE ar."systemId" = $1` : '';
    const result = await runListAndCount({
      table: 'AssignmentRequests',
      alias: 'ar',
      columns: `ar.id, ar."systemId", ar."resourceId", ar."requestorId",
                ar."requestType", ar."requestState", ar."requestStatus",
                ar."isValidationOnly", ar."justification",
                ar."createdDateTime", ar."completedDateTime", ar."extendedAttributes"`,
      orderBy: `ar."createdDateTime"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /assignment-requests failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/certification-campaigns ────────────────────────────
// Flat listing of access-review campaigns: one row per run of a review in a
// governance source. A decision names its campaign in certificationCampaignId.
router.get('/certification-campaigns', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null ? `WHERE cc."systemId" = $1` : '';
    const result = await runListAndCount({
      table: 'CertificationCampaigns',
      alias: 'cc',
      columns: `cc.id, cc."systemId", cc."externalId", cc."displayName", cc."campaignType",
                cc."campaignStatus", cc."startDateTime", cc."endDateTime",
                cc."seriesId", cc."seriesDisplayName", cc."extendedAttributes"`,
      orderBy: `cc."endDateTime"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /certification-campaigns failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/certification-reviewers ────────────────────────────
// Flat listing of who each campaign asked to review, and who holds the review
// now when it went on to someone else (and why).
router.get('/certification-reviewers', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null ? `WHERE cr."systemId" = $1` : '';
    const result = await runListAndCount({
      table: 'CertificationReviewers',
      alias: 'cr',
      columns: `cr."certificationCampaignId", cr."principalId", cr."systemId",
                cr."principalDisplayName", cr."actingPrincipalId",
                cr."actingPrincipalDisplayName", cr."redirectReason", cr."extendedAttributes"`,
      orderBy: `cr."certificationCampaignId", cr."principalId"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /certification-reviewers failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /api/certification-decisions ────────────────────────────
// Flat listing of access-review decisions (approve/deny/dontKnow) — the
// outcome rows of governance access reviews / certifications.
router.get('/certification-decisions', async (req, res) => {
  const { limit, offset, systemId } = parsePaging(req);
  try {
    const where = systemId !== null ? `WHERE cd."systemId" = $1` : '';
    const result = await runListAndCount({
      table: 'CertificationDecisions',
      alias: 'cd',
      columns: `cd.id, cd."systemId", cd."resourceId", cd."principalId",
                cd."principalDisplayName", cd."reviewedResourceId",
                cd."reviewedResourceDisplayName", cd.decision, cd.recommendation,
                cd.justification, cd."reviewedBy", cd."reviewedByDisplayName",
                cd."reviewedDateTime", cd."certificationCampaignId", cd."extendedAttributes"`,
      orderBy: `cd."reviewedDateTime"`,
      dataWhere: where, countWhere: where,
      systemId, limit, offset,
    });
    res.json(result);
  } catch (err) {
    console.error('GET /certification-decisions failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
