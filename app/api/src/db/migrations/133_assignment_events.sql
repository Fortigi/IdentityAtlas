-- Migration 133: dated changes to who holds what, as the SOURCE recorded them.
--
-- "ResourceAssignments" says who holds a resource now. When that started, and
-- what someone held before, is known in two ways. "_history" records the moment
-- Identity Atlas noticed a change between two syncs (observed evidence). A
-- source often knows better: its audit log says "added to this group on 3 May
-- by this administrator". That is sourced evidence, and it had nowhere to go.
--
-- One row is ONE EVENT: at "occurredAt" this principal was added to, or removed
-- from, this resource, as an "assignmentType" holding (Direct or Eligible).
-- Periods are not stored. A reader pairs an Added with the next Removed for the
-- same principal and resource, and closes or opens the ends with what
-- "ResourceAssignments" holds today.
--
-- Events are only ever added. A source's log keeps a limited window (Entra ID:
-- 30 days), so an event that the source no longer returns is not gone: it is
-- older than the window. The ingest therefore refuses a full sync here, and
-- there is no reconcile.
--
-- "externalId" is the source's own key for the event and unique per system, so
-- reading the same window again adds nothing.
--
-- "resourceId" and "principalId" are not foreign keys. A log names groups that
-- were deleted since and accounts that left; such an event is still true, and
-- one unknown id must not fail a batch. "resourceName" keeps the name the
-- source gave, so a deleted resource can still be named.
--
-- "actorId" / "actorName" say who made the change as the source records it: a
-- person, or the application that acted (a provisioning service, a governance
-- workflow). Text, not a reference: an actor need not be an account we hold.
--
-- Written by POST /api/ingest/assignment-events.

CREATE TABLE IF NOT EXISTS "AssignmentEvents" (
    "id"                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "systemId"           INTEGER REFERENCES "Systems"("id") ON DELETE CASCADE,
    "externalId"         TEXT,
    "resourceId"         UUID NOT NULL,
    "resourceName"       TEXT,
    "principalId"        UUID NOT NULL,
    "eventType"          TEXT NOT NULL,
    "assignmentType"     TEXT NOT NULL DEFAULT 'Direct',
    "occurredAt"         TIMESTAMPTZ NOT NULL,
    "actorId"            TEXT,
    "actorName"          TEXT,
    "extendedAttributes" JSONB,
    "createdAt"          TIMESTAMPTZ NOT NULL DEFAULT now(),
    "updatedAt"          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "ck_AssignmentEvents_eventType" CHECK ("eventType" IN ('Added', 'Removed')),
    CONSTRAINT "ck_AssignmentEvents_assignmentType" CHECK ("assignmentType" IN ('Direct', 'Indirect', 'Eligible'))
);

-- The same event read twice is one row.
CREATE UNIQUE INDEX IF NOT EXISTS "ux_AssignmentEvents_system_externalId"
    ON "AssignmentEvents" ("systemId", "externalId")
 WHERE "externalId" IS NOT NULL;

-- One account's changes in order: the access timeline of a person.
CREATE INDEX IF NOT EXISTS "ix_AssignmentEvents_principal"
    ON "AssignmentEvents" ("principalId", "occurredAt");

-- Who gained or lost this resource, and when.
CREATE INDEX IF NOT EXISTS "ix_AssignmentEvents_resource"
    ON "AssignmentEvents" ("resourceId", "occurredAt");
