-- Column names the core ontology can describe (ontology/core.ttl): one column
-- name means one thing in every table that has it.
--
-- AssignmentRequests."requestStatus" held the source's own word for where a
-- request stands (Entra's free-text status), while ChangeRequests."requestStatus"
-- is a closed list. It becomes "requestStateDetail", beside "requestState", like
-- decision / decisionDetail and origin / originDetail. The ingest still takes the
-- old name (ingest/normalization.js RENAMED_COLUMNS).
--
-- Four request columns were never written by any crawler and are dropped:
-- "isValidationOnly", "schedule", "accessPackage" (the business role is
-- "resourceId") and "syncBatchId".
--
-- BusinessRoleOwners."addedBy" (sync, import, analyst) is not the "addedBy" of a
-- context member, role or relationship (sync, algorithm, analyst, sourceOwner).
-- It becomes "ownerSource", the word the code already used for it.

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'AssignmentRequests' AND column_name = 'requestStatus') THEN
        ALTER TABLE "AssignmentRequests" RENAME COLUMN "requestStatus" TO "requestStateDetail";
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'BusinessRoleOwners' AND column_name = 'addedBy') THEN
        ALTER TABLE "BusinessRoleOwners" RENAME COLUMN "addedBy" TO "ownerSource";
    END IF;
END $$;

ALTER TABLE "AssignmentRequests" DROP COLUMN IF EXISTS "isValidationOnly";
ALTER TABLE "AssignmentRequests" DROP COLUMN IF EXISTS "schedule";
ALTER TABLE "AssignmentRequests" DROP COLUMN IF EXISTS "accessPackage";
ALTER TABLE "AssignmentRequests" DROP COLUMN IF EXISTS "syncBatchId";

-- The CHECK of migration 114 follows the rename; its name is brought in line.
ALTER TABLE "BusinessRoleOwners" DROP CONSTRAINT IF EXISTS "BusinessRoleOwners_addedBy_check";
ALTER TABLE "BusinessRoleOwners" DROP CONSTRAINT IF EXISTS "BusinessRoleOwners_ownerSource_check";
ALTER TABLE "BusinessRoleOwners" ADD CONSTRAINT "BusinessRoleOwners_ownerSource_check"
    CHECK ("ownerSource" IN ('sync', 'import', 'analyst'));
