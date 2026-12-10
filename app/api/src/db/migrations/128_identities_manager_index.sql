-- Migration 128: index a person's manager link.
--
-- The Identities list can show and filter on a person's direct reports
-- (lib/referenceFilters.js, relation `directReports`): "how many persons have
-- THIS person as their manager". That is a lookup on "managerIdentityId",
-- once per listed row, or once per person when filtering — a full scan of
-- Identities each time without this index. Principals has the same index for
-- its own manager link (ix_Principals_managerId, migration 075).
--
-- Identities is a person-sized table, so a plain CREATE INDEX is quick.

CREATE INDEX IF NOT EXISTS "ix_Identities_managerIdentityId"
    ON "Identities" ("managerIdentityId")
 WHERE "managerIdentityId" IS NOT NULL;
