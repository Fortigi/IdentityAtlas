-- Give the access-review decisions that are already stored their campaign.
--
-- Migration 134 added CertificationCampaigns and CertificationReviewers, and the
-- crawlers fill them from now on. But a finished Entra review round is never read
-- again (the access-review API is throttled, so the crawler skips rounds that
-- cannot change), so without this migration every review that finished before
-- the upgrade would stay without a campaign for good.
--
-- Everything here is derived from what the decisions already say, and every
-- statement only fills what is empty, so the next crawl can overwrite it with
-- what the source says:
--   1. one campaign per stored Entra-shaped round (reviewInstanceId);
--   2. one campaign per stored midPoint campaign (its OID sits in extendedAttributes);
--   3. the decisions point at their campaign;
--   4. who was asked, from the contacted reviewers the Entra crawler kept on
--      each decision. midPoint kept no such list: its reviewers arrive with the
--      next crawl, which re-reads every campaign.
-- Decisions that name no round at all (a CSV import) keep an empty campaign.

-- 1. Rounds with an id of their own. The status is taken over only when every
--    decision of the round agrees on it.
INSERT INTO "CertificationCampaigns"
    ("id", "systemId", "externalId", "displayName", "campaignType", "campaignStatus",
     "startDateTime", "endDateTime", "seriesId", "seriesDisplayName")
SELECT r."reviewInstanceId",
       r."systemId",
       r."reviewInstanceId"::text,
       COALESCE(r."reviewName", 'Access review'),
       CASE WHEN s."systemType" = 'EntraID' THEN 'AccessPackageAssignment' END,
       r."campaignStatus",
       r."startDateTime",
       r."endDateTime",
       r."seriesId",
       r."reviewName"
  FROM (
        SELECT d."reviewInstanceId",
               MIN(d."systemId")                                   AS "systemId",
               MAX(NULLIF(d."extendedAttributes"->>'reviewName', '')) AS "reviewName",
               CASE WHEN COUNT(DISTINCT d."reviewInstanceStatus") = 1
                    THEN MAX(d."reviewInstanceStatus") END         AS "campaignStatus",
               MIN(d."reviewInstanceStartDateTime")                AS "startDateTime",
               MAX(d."reviewInstanceEndDateTime")                  AS "endDateTime",
               MIN(d."reviewDefinitionId"::text)                   AS "seriesId"
          FROM "CertificationDecisions" d
         WHERE d."reviewInstanceId" IS NOT NULL
         GROUP BY d."reviewInstanceId"
       ) r
  LEFT JOIN "Systems" s ON s."id" = r."systemId"
ON CONFLICT ("id") DO NOTHING;

-- 2. midPoint campaigns: the decision carries the campaign's OID and name in
--    extendedAttributes, and no round id.
INSERT INTO "CertificationCampaigns"
    ("id", "systemId", "externalId", "displayName", "campaignStatus")
SELECT m."campaignOid"::uuid,
       MIN(m."systemId"),
       m."campaignOid",
       COALESCE(MAX(NULLIF(m."campaignName", '')), m."campaignOid"),
       CASE WHEN COUNT(DISTINCT m."reviewInstanceStatus") = 1
            THEN NULLIF(MAX(m."reviewInstanceStatus"), '') END
  FROM (
        SELECT d."systemId",
               d."reviewInstanceStatus",
               lower(d."extendedAttributes"->>'campaignOid') AS "campaignOid",
               d."extendedAttributes"->>'campaign'           AS "campaignName"
          FROM "CertificationDecisions" d
         WHERE d."reviewInstanceId" IS NULL
           AND d."extendedAttributes"->>'campaignOid'
               ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       ) m
 GROUP BY m."campaignOid"
ON CONFLICT ("id") DO NOTHING;

-- 3. The decisions point at their campaign.
UPDATE "CertificationDecisions"
   SET "certificationCampaignId" = "reviewInstanceId"
 WHERE "reviewInstanceId" IS NOT NULL
   AND "certificationCampaignId" IS NULL;

UPDATE "CertificationDecisions"
   SET "certificationCampaignId" = lower("extendedAttributes"->>'campaignOid')::uuid
 WHERE "reviewInstanceId" IS NULL
   AND "certificationCampaignId" IS NULL
   AND "extendedAttributes"->>'campaignOid'
       ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

-- 4. Who was asked. Every decision of a round carries the same list, so one
--    decision per campaign is opened instead of all of them.
INSERT INTO "CertificationReviewers"
    ("certificationCampaignId", "principalId", "systemId", "principalDisplayName", "extendedAttributes")
SELECT DISTINCT ON (o."certificationCampaignId", lower(o."reviewer"->>'id'))
       o."certificationCampaignId",
       lower(o."reviewer"->>'id')::uuid,
       o."systemId",
       o."reviewer"->>'displayName',
       CASE WHEN o."reviewer"->>'userPrincipalName' IS NOT NULL
            THEN jsonb_build_object('userPrincipalName', o."reviewer"->>'userPrincipalName') END
  FROM (
        SELECT one."certificationCampaignId", one."systemId",
               jsonb_array_elements(one."contacted") AS "reviewer"
          FROM (
                SELECT DISTINCT ON (d."certificationCampaignId")
                       d."certificationCampaignId", d."systemId",
                       d."extendedAttributes"->'contactedReviewers' AS "contacted"
                  FROM "CertificationDecisions" d
                 WHERE d."certificationCampaignId" IS NOT NULL
                   AND jsonb_typeof(d."extendedAttributes"->'contactedReviewers') = 'array'
                 ORDER BY d."certificationCampaignId", d."id"
               ) one
       ) o
 WHERE o."reviewer"->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND EXISTS (SELECT 1 FROM "CertificationCampaigns" c WHERE c."id" = o."certificationCampaignId")
 ORDER BY o."certificationCampaignId", lower(o."reviewer"->>'id')
ON CONFLICT ("certificationCampaignId", "principalId") DO NOTHING;
