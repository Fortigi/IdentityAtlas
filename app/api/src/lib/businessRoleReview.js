import { isMissingSchema } from '../db/schemaErrors.js';

// The newest review of each business role and how it went: the ONE definition
// behind the governance overview, the Business Roles list, a business role's
// own page and a unit's team overview.
//
// A review round is a campaign ("CertificationCampaigns"); a decision points at
// its campaign. Take the role's newest campaign (latest deadline), then derive a
// status from that campaign's decisions on the role:
//   Compliant      every item decided, none after the deadline
//   In Progress    items open, deadline not passed
//   Missed         items open, deadline passed
//   Reviewed Late  every item decided, some after the deadline
// A decision that names no campaign (a CSV import) has no deadline to hold it
// against, so it gives its role no review status.
// Only usable when "CertificationDecisions" exists.

// `roleFilter` narrows the decisions read (alias cd), e.g. to a set of roles;
// empty reads all.
export const lastReviewCtes = (roleFilter = '') => `"LatestCampaign" AS (
        SELECT DISTINCT ON (cd."resourceId")
               cd."resourceId",
               c."id"             AS "certificationCampaignId",
               c."startDateTime",
               c."endDateTime",
               c."campaignStatus"
          FROM "CertificationDecisions" cd
          JOIN "CertificationCampaigns" c ON c."id" = cd."certificationCampaignId"
         ${roleFilter}
         ORDER BY cd."resourceId", c."endDateTime" DESC NULLS LAST
      ), "LastReviewPerAP" AS (
        SELECT lc."resourceId",
               lc."endDateTime"   AS deadline,
               lc."startDateTime" AS "reviewStart",
               lc."campaignStatus",
               COUNT(*)::int AS "totalDecisions",
               SUM(CASE WHEN d.decision <> 'NotReviewed' AND d."reviewedDateTime" <= lc."endDateTime" THEN 1 ELSE 0 END)::int AS "onTime",
               SUM(CASE WHEN d.decision <> 'NotReviewed' AND d."reviewedDateTime"::date > lc."endDateTime"::date THEN 1 ELSE 0 END)::int AS "reviewedLate",
               SUM(CASE WHEN d.decision = 'NotReviewed' THEN 1 ELSE 0 END)::int AS "notReviewed",
               MAX(CASE WHEN d.decision <> 'NotReviewed' THEN d."reviewedDateTime" END)      AS "lastReviewDate",
               MAX(CASE WHEN d.decision <> 'NotReviewed' THEN d."reviewedByDisplayName" END) AS "lastReviewedBy",
               CASE
                 WHEN SUM(CASE WHEN d.decision = 'NotReviewed' THEN 1 ELSE 0 END) = 0
                  AND SUM(CASE WHEN d.decision <> 'NotReviewed' AND d."reviewedDateTime"::date > lc."endDateTime"::date THEN 1 ELSE 0 END) = 0
                   THEN 'Compliant'
                 WHEN SUM(CASE WHEN d.decision = 'NotReviewed' THEN 1 ELSE 0 END) > 0
                  AND lc."endDateTime"::date >= current_date
                   THEN 'In Progress'
                 WHEN SUM(CASE WHEN d.decision = 'NotReviewed' THEN 1 ELSE 0 END) > 0
                  AND lc."endDateTime"::date < current_date
                   THEN 'Missed'
                 ELSE 'Reviewed Late'
               END AS "complianceStatus",
               CASE
                 WHEN lc."endDateTime"::date < current_date
                   THEN (current_date - lc."endDateTime"::date)
                 ELSE 0
               END AS "daysOverdue"
          FROM "LatestCampaign" lc
          INNER JOIN "CertificationDecisions" d
            ON d."resourceId" = lc."resourceId"
           AND d."certificationCampaignId" = lc."certificationCampaignId"
         GROUP BY lc."resourceId", lc."endDateTime", lc."startDateTime", lc."campaignStatus"
      )`;

// The review of each of these roles ($1 uuid[]).
export const ROLE_REVIEW_SQL = `
    WITH ${lastReviewCtes('WHERE cd."resourceId" = ANY($1::uuid[])')}
    SELECT "resourceId", "complianceStatus", deadline AS "reviewDeadline", "daysOverdue"
      FROM "LastReviewPerAP"`;

/** resourceId → { complianceStatus, reviewDeadline, daysOverdue }. Pure. */
export function roleReviews(rows) {
  return new Map(rows.map(r => [r.resourceId, {
    complianceStatus: r.complianceStatus ?? null,
    reviewDeadline: r.reviewDeadline ?? null,
    daysOverdue: r.daysOverdue ?? 0,
  }]));
}

// The review of each of these roles, by id. No review data at all (no
// CertificationDecisions table) is no review, not an error.
export async function loadRoleReviews(db, roleIds) {
  try {
    return roleReviews((await db.query(ROLE_REVIEW_SQL, [roleIds])).rows);
  } catch (err) {
    if (!isMissingSchema(err)) throw err;
    return new Map();
  }
}
