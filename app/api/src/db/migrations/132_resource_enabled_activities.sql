-- Identity Atlas — what holding a permission allows: "enabledActivities" on Resources
--
-- Usage evidence says "this account wrote in this folder". To say which of the
-- account's grants explains that write, each permission has to say what it allows:
-- Read allows reading, Modify allows reading, writing and deleting, Full Control
-- allows everything. Only the crawler knows what a level means on its source
-- (custom levels included), so the crawler sets it.
--
-- A JSON array of activity types, the same closed list as
-- "ActivityObservations"."activityType". NULL = the source does not say (every
-- resource that is not a permission, and every permission loaded before its
-- crawler learned to say it). An empty array = holding it allows no activity.
--
-- A real column, not "extendedAttributes": the attribution query reads it for
-- every observation.
--
-- Nullable without a default: adding it rewrites nothing. The CHECK is added
-- NOT VALID: every existing row is NULL, which it allows, so there is nothing to
-- scan; it is enforced for every row written from now on.

ALTER TABLE "Resources" ADD COLUMN IF NOT EXISTS "enabledActivities" JSONB;

ALTER TABLE "Resources" DROP CONSTRAINT IF EXISTS "ck_Resources_enabledActivities";
ALTER TABLE "Resources" ADD CONSTRAINT "ck_Resources_enabledActivities"
  CHECK ("enabledActivities" IS NULL OR (
    jsonb_typeof("enabledActivities") = 'array'
    AND "enabledActivities" <@ '["SignIn", "Read", "Write", "Delete", "Execute", "Administer"]'::jsonb
  )) NOT VALID;
