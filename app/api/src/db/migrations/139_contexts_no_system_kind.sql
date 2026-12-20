-- Systems are no longer a kind of context member.
--
-- "ContextMembers"."memberId" is a uuid and "Systems"."id" an integer, so a
-- member of kind 'System' could never point at its system: the API refused the
-- integer id, and a row that did get in matched nothing. A context of kind
-- 'System' was therefore always empty. The kind goes from all three lists that
-- admitted it (migration 018), and the rows that used it go with it.

-- A unit of another kind that hangs under a System context survives as a root:
-- "parentContextId" cascades on delete.
UPDATE "Contexts" c
   SET "parentContextId" = NULL
  FROM "Contexts" p
 WHERE p.id = c."parentContextId"
   AND p."targetType" = 'System'
   AND c."targetType" <> 'System';

DELETE FROM "ContextMembers" WHERE "memberType" = 'System';
DELETE FROM "Contexts" WHERE "targetType" = 'System';
DELETE FROM "ContextAlgorithms" WHERE "targetType" = 'System';

-- The UPDATE and DELETEs above queue the deferred cycle check on Contexts
-- (migration 059, DEFERRABLE INITIALLY DEFERRED), and PostgreSQL refuses
-- ALTER TABLE on a table with pending trigger events. Run the queued checks now,
-- as migrations 095 and 105 do. A database without System contexts queues
-- nothing.
SET CONSTRAINTS ALL IMMEDIATE;

-- The CHECKs of migration 018 are unnamed column constraints; PostgreSQL named
-- them <table>_<column>_check.
ALTER TABLE "ContextMembers" DROP CONSTRAINT IF EXISTS "ContextMembers_memberType_check";
ALTER TABLE "ContextMembers" ADD CONSTRAINT "ContextMembers_memberType_check"
    CHECK ("memberType" IN ('Identity','Resource','Principal'));

ALTER TABLE "Contexts" DROP CONSTRAINT IF EXISTS "Contexts_targetType_check";
ALTER TABLE "Contexts" ADD CONSTRAINT "Contexts_targetType_check"
    CHECK ("targetType" IN ('Identity','Resource','Principal'));

ALTER TABLE "ContextAlgorithms" DROP CONSTRAINT IF EXISTS "ContextAlgorithms_targetType_check";
ALTER TABLE "ContextAlgorithms" ADD CONSTRAINT "ContextAlgorithms_targetType_check"
    CHECK ("targetType" IN ('Identity','Resource','Principal'));
