-- Access-review campaigns as rows of their own.
--
-- Every governance source runs its access reviews the same way: a campaign (one
-- run, with a deadline) asks reviewers to decide on items. Until now only the
-- decisions were stored, and the campaign was whatever each crawler managed to
-- repeat on every decision row: Entra ID wrote the round's id, status and dates
-- on each row and its name in extendedAttributes, midPoint wrote the campaign
-- name in extendedAttributes only. So a campaign could not be listed, had no
-- completion rate, and "who was asked" existed for one source, as a blob.
--
--   CertificationCampaigns   one run of an access review in the source: an Entra
--                            review instance, an IdentityIQ certification group,
--                            a midPoint campaign. The recurring set-up it belongs
--                            to is only named (seriesId), not a row of its own.
--   CertificationReviewers   who a campaign asked. principalId is the reviewer the
--                            source asked; when the request went on to someone
--                            else (a delegation, a standing forward, a
--                            reassignment, an escalation) actingPrincipalId is
--                            who holds it now and redirectReason says why.
--   CertificationDecisions   gets certificationCampaignId. A decision keeps its own resourceId
--                            and principalId: the campaign is its parent, not the
--                            way to the thing reviewed.
--
-- This migration only adds structure. Existing decisions get their campaign, and
-- the crawlers start writing campaigns, in the change that follows it; the
-- reviewInstance* columns stay until nothing reads them.
--
-- The column is certificationCampaignId, not campaignId, and campaignStatus, not
-- status: in the core ontology one column name has one meaning, and campaignId
-- already points at Identity Atlas' own review campaigns ("ReviewCampaigns", a
-- standing request with rounds; a row here corresponds to one of its rounds).
--
-- Like the other governance tables, the references to accounts and resources
-- carry no foreign key: a reviewer or a reviewed account the crawl did not load
-- is still a fact about the review.

CREATE TABLE "CertificationCampaigns" (
    "id"                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "systemId"           INTEGER REFERENCES "Systems"("id") ON DELETE CASCADE,
    "externalId"         TEXT,
    "displayName"        TEXT,
    "campaignType"       TEXT,
    "campaignStatus"     TEXT,
    "startDateTime"      TIMESTAMPTZ,
    "endDateTime"        TIMESTAMPTZ,
    "seriesId"           TEXT,
    "seriesDisplayName"  TEXT,
    "extendedAttributes" JSONB
);
CREATE INDEX "ix_CertificationCampaigns_systemId" ON "CertificationCampaigns" ("systemId");
CREATE INDEX "ix_CertificationCampaigns_seriesId" ON "CertificationCampaigns" ("seriesId") WHERE "seriesId" IS NOT NULL;

CREATE TABLE "CertificationReviewers" (
    "certificationCampaignId"    UUID NOT NULL REFERENCES "CertificationCampaigns"("id") ON DELETE CASCADE,
    "principalId"                UUID NOT NULL,
    "systemId"                   INTEGER REFERENCES "Systems"("id") ON DELETE CASCADE,
    "principalDisplayName"       TEXT,
    "actingPrincipalId"          UUID,
    "actingPrincipalDisplayName" TEXT,
    "redirectReason"             TEXT,
    "extendedAttributes"         JSONB,
    PRIMARY KEY ("certificationCampaignId", "principalId"),
    CONSTRAINT "ck_CertificationReviewers_redirectReason"
        CHECK ("redirectReason" IN ('Delegated', 'Forwarded', 'Reassigned', 'Escalated'))
);
CREATE INDEX "ix_CertificationReviewers_principalId" ON "CertificationReviewers" ("principalId");
CREATE INDEX "ix_CertificationReviewers_actingPrincipalId" ON "CertificationReviewers" ("actingPrincipalId") WHERE "actingPrincipalId" IS NOT NULL;

ALTER TABLE "CertificationDecisions" ADD COLUMN "certificationCampaignId" UUID;
CREATE INDEX "ix_CD_certificationCampaignId" ON "CertificationDecisions" ("certificationCampaignId") WHERE "certificationCampaignId" IS NOT NULL;
