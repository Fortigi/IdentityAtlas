-- Migration 131: a person's employment history, as periods.
--
-- An HR system knows more than who works where today: it keeps each person's
-- earlier departments, job titles and managers, with the date each one started.
-- "Identities" holds only the current values, so that history had nowhere to go.
--
-- One row is ONE PERIOD of one person's employment: from "validFrom" up to, but
-- not including, "validTo" the person had this department, job title, manager
-- and employee type. "validTo" NULL is the period that still runs. A person with
-- two employments at once (a second contract at a sister company) has
-- overlapping periods; "companyName" tells them apart.
--
-- These are dates the SOURCE states (sourced evidence), not the moment Identity
-- Atlas noticed a change: that is what "_history" records.
--
-- "department" is always the name as the source gave it, so a department that
-- no longer exists keeps its name here. "contextId" links the period to the
-- department's context when there is one, and "managerIdentityId" to the
-- manager when that person is known. Neither is a foreign key, as
-- "ContextMembers"."memberId" and "Identities"."managerIdentityId" are not: a
-- source may name a manager who left before the first crawl, or a department it
-- has since archived, and one such reference must not fail a whole batch. A
-- reader joins and shows the name it finds, or none; the period is still true.
--
-- Written by POST /api/ingest/employment-periods. "systemId" bounds a full
-- sync to the sender's own rows, as it does for Identities (migration 119).

CREATE TABLE IF NOT EXISTS "EmploymentPeriods" (
    "id"                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "systemId"           INTEGER REFERENCES "Systems"("id") ON DELETE CASCADE,
    "identityId"         UUID NOT NULL REFERENCES "Identities"("id") ON DELETE CASCADE,
    "externalId"         TEXT,
    "displayName"        TEXT,
    "validFrom"          DATE NOT NULL,
    "validTo"            DATE,
    "department"         TEXT,
    "contextId"          UUID,
    "jobTitle"           TEXT,
    "managerIdentityId"  UUID,
    "employeeType"       TEXT,
    "companyName"        TEXT,
    "extendedAttributes" JSONB,
    "createdAt"          TIMESTAMPTZ NOT NULL DEFAULT now(),
    "updatedAt"          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "ck_EmploymentPeriods_range" CHECK ("validTo" IS NULL OR "validTo" > "validFrom")
);

-- A person's periods in order: the timeline of one person.
CREATE INDEX IF NOT EXISTS "ix_EmploymentPeriods_identity"
    ON "EmploymentPeriods" ("identityId", "validFrom");

-- Who was in this department, and when: former members of a context.
CREATE INDEX IF NOT EXISTS "ix_EmploymentPeriods_context"
    ON "EmploymentPeriods" ("contextId", "validFrom")
 WHERE "contextId" IS NOT NULL;

-- Who reported to this person, and when.
CREATE INDEX IF NOT EXISTS "ix_EmploymentPeriods_manager"
    ON "EmploymentPeriods" ("managerIdentityId", "validFrom")
 WHERE "managerIdentityId" IS NOT NULL;

-- The full-sync reconcile is bounded by the sender's system.
CREATE INDEX IF NOT EXISTS "ix_EmploymentPeriods_systemId"
    ON "EmploymentPeriods" ("systemId");
