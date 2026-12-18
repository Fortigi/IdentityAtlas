-- An access-review decision no longer repeats its round on every row.
--
-- Before campaigns existed (migration 134) each decision carried the round it
-- was taken in: reviewDefinitionId, reviewInstanceId, its status and its start
-- and end, plus the round's name, settings and contacted reviewers in
-- extendedAttributes. Migration 135 turned those into campaigns and reviewers,
-- the crawlers write campaigns and reviewers themselves, and every screen and
-- report now reads the round from the campaign. This migration removes the
-- copies, so there is one place a round is described.
--
-- Only decisions that HAVE a campaign lose their copies in extendedAttributes:
-- a decision that could not be given one keeps whatever it says about its round.

-- 1. The two settings of a round the reports use ("if reviewers don't respond"
--    and auto-apply) move to the campaign. Migration 135 did not copy them, and
--    a finished Entra round is never read again. What the campaign already says
--    wins. One decision per campaign is read; they all carry the same settings.
UPDATE "CertificationCampaigns" c
   SET "extendedAttributes" = s."settings" || COALESCE(c."extendedAttributes", '{}'::jsonb)
  FROM (
        SELECT DISTINCT ON (d."certificationCampaignId")
               d."certificationCampaignId" AS "id",
               jsonb_strip_nulls(jsonb_build_object(
                   'defaultDecision',    d."extendedAttributes"->'defaultDecision',
                   'autoApplyDecisions', d."extendedAttributes"->'autoApplyDecisions')) AS "settings"
          FROM "CertificationDecisions" d
         WHERE d."certificationCampaignId" IS NOT NULL
           AND jsonb_typeof(d."extendedAttributes") = 'object'
           AND d."extendedAttributes" ?| ARRAY['defaultDecision', 'autoApplyDecisions']
         ORDER BY d."certificationCampaignId", d."id"
       ) s
 WHERE c."id" = s."id";

-- 2. Remove the round's copies from the decisions that have a campaign.
--    reviewName / contactedReviewers / defaultDecision / autoApplyDecisions were
--    written by the Entra ID crawler, campaign / campaignOid by midPoint.
UPDATE "CertificationDecisions"
   SET "extendedAttributes" = NULLIF(
           "extendedAttributes" - 'reviewName' - 'contactedReviewers' - 'defaultDecision'
                                - 'autoApplyDecisions' - 'campaign' - 'campaignOid',
           '{}'::jsonb)
 WHERE "certificationCampaignId" IS NOT NULL
   AND jsonb_typeof("extendedAttributes") = 'object'
   AND "extendedAttributes" ?| ARRAY['reviewName', 'contactedReviewers', 'defaultDecision',
                                    'autoApplyDecisions', 'campaign', 'campaignOid'];

-- 3. The round columns. A decision's round is its campaign.
ALTER TABLE "CertificationDecisions"
    DROP COLUMN IF EXISTS "reviewDefinitionId",
    DROP COLUMN IF EXISTS "reviewInstanceId",
    DROP COLUMN IF EXISTS "reviewInstanceStatus",
    DROP COLUMN IF EXISTS "reviewInstanceStartDateTime",
    DROP COLUMN IF EXISTS "reviewInstanceEndDateTime";
