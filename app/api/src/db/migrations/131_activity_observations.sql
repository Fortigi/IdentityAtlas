-- Usage evidence, first step: what a source SAW happen, and what it was able to see.
-- Design: docs/architecture/usage-evidence.md (issues #1870 and #1876).
--
-- "ActivityObservations" holds one row per source, actor, target, activity type,
-- outcome, kind of observation and period: counts, not an event log. Actor and
-- target are both optional (a sign-in has no target; a folder's "last modified" has
-- no actor), so the row is keyed on an id the ingest derives from the whole key
-- (app/api/src/ingest/activityKeys.js). That is why "id" has no DEFAULT.
--
-- "ActivityCoverage" says for which resource (or the whole system), activity type
-- and kind a source could see anything at all, and since when. Without it, no
-- observation cannot be told from not measured.
--
-- An observation is evidence, never access: nothing here creates, needs or changes
-- an assignment. Like "PrincipalActivity" (migration 017) these tables carry no
-- history trigger: they are rewritten by every crawl and are their own time series.
--
-- No foreign key on "principalId" / "resourceId", as on "PrincipalRelationships"
-- (migration 057): rows may arrive before the account or resource they name, and
-- the actor usually belongs to another system (the directory) than the one that saw
-- the activity. The closed lists mirror tools/crawlers/shared/vocabularies/
-- activity-types.json, activity-outcomes.json and observation-kinds.json.

CREATE TABLE "ActivityObservations" (
    "id"              UUID PRIMARY KEY,
    "systemId"        INTEGER NOT NULL REFERENCES "Systems"("id") ON DELETE CASCADE,
    "principalId"     UUID,
    "actorRef"        TEXT,
    "resourceId"      UUID,
    "activityType"    TEXT NOT NULL,
    "activityDetail"  JSONB,
    "outcome"         TEXT NOT NULL DEFAULT 'Success',
    "observationKind" TEXT NOT NULL,
    "periodStart"     TIMESTAMPTZ,
    "periodEnd"       TIMESTAMPTZ,
    "firstObservedAt" TIMESTAMPTZ,
    "lastObservedAt"  TIMESTAMPTZ NOT NULL,
    "eventCount"      INTEGER,
    "measuredAt"      TIMESTAMPTZ NOT NULL,
    "updatedAt"       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "ck_ActivityObservations_type" CHECK ("activityType" IN ('SignIn', 'Read', 'Write', 'Delete', 'Execute', 'Administer')),
    CONSTRAINT "ck_ActivityObservations_outcome" CHECK ("outcome" IN ('Success', 'Failure')),
    CONSTRAINT "ck_ActivityObservations_kind" CHECK ("observationKind" IN ('Events', 'LastKnown', 'Summary')),
    -- Who or what: an actor, a target, or both. Never neither.
    CONSTRAINT "ck_ActivityObservations_subject" CHECK (num_nonnulls("principalId", "actorRef", "resourceId") >= 1),
    -- A latest-known moment has no period; counted events and a source's summary always do.
    CONSTRAINT "ck_ActivityObservations_period" CHECK (("observationKind" = 'LastKnown') = ("periodStart" IS NULL)),
    CONSTRAINT "ck_ActivityObservations_count" CHECK ("eventCount" IS NULL OR "eventCount" >= 0)
);

CREATE INDEX "ix_ActivityObservations_principal" ON "ActivityObservations" ("principalId", "resourceId") WHERE "principalId" IS NOT NULL;
CREATE INDEX "ix_ActivityObservations_resource" ON "ActivityObservations" ("resourceId", "activityType") WHERE "resourceId" IS NOT NULL;
CREATE INDEX "ix_ActivityObservations_partition" ON "ActivityObservations" ("systemId", "observationKind", "periodStart");
CREATE INDEX "ix_ActivityObservations_unmatched" ON "ActivityObservations" ("systemId", "actorRef") WHERE "principalId" IS NULL AND "actorRef" IS NOT NULL;

CREATE TABLE "ActivityCoverage" (
    "id"              UUID PRIMARY KEY,
    "systemId"        INTEGER NOT NULL REFERENCES "Systems"("id") ON DELETE CASCADE,
    "resourceId"      UUID,
    "activityType"    TEXT NOT NULL,
    "observationKind" TEXT NOT NULL,
    "coveredFrom"     TIMESTAMPTZ NOT NULL,
    "coveredTo"       TIMESTAMPTZ NOT NULL,
    "actorsKnown"     BOOLEAN NOT NULL DEFAULT true,
    "note"            TEXT,
    "updatedAt"       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "ck_ActivityCoverage_type" CHECK ("activityType" IN ('SignIn', 'Read', 'Write', 'Delete', 'Execute', 'Administer')),
    CONSTRAINT "ck_ActivityCoverage_kind" CHECK ("observationKind" IN ('Events', 'LastKnown', 'Summary')),
    CONSTRAINT "ck_ActivityCoverage_window" CHECK ("coveredTo" >= "coveredFrom")
);

CREATE INDEX "ix_ActivityCoverage_system" ON "ActivityCoverage" ("systemId", "activityType");
CREATE INDEX "ix_ActivityCoverage_resource" ON "ActivityCoverage" ("resourceId") WHERE "resourceId" IS NOT NULL;
