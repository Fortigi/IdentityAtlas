-- Identity Atlas — business role categories become tags
--
-- A category ("GovernanceCategories", from before Contexts existed) was a
-- hand-made, coloured label on business roles: the same idea as a tag, which
-- every list page already has, kept in tables of its own and shown on the
-- Business roles page, the matrix and the Governance page. Two mechanisms for
-- one idea, so the categories go and business roles carry tags like any other
-- resource: a tag is a manual context of contextType Tag (targetType Resource,
-- a business role being a Resources row), hung under the Resource tag root, its
-- colour in extendedAttributes.tagColor (routes/tags/crud.js writes the same).
--
-- Each category becomes a resource tag with its name and colour; a resource tag
-- of that name that already exists is reused rather than doubled (tag names are
-- unique per target type). Each assignment becomes a membership of that tag,
-- for a business role that still exists (an assignment's resourceId had no FK).
-- Then the category tables are dropped. History already recorded for them stays
-- in "_history" as it is.

-- ─── 1. The Resource tag root, as bootstrap would create it ──────────────────
INSERT INTO "Contexts"
  (id, variant, "targetType", "contextType", "contextCategory", "displayName", description,
   "createdByUser", "extendedAttributes")
SELECT gen_random_uuid(), 'manual', 'Resource', 'Tag', 'Tag', 'Tags',
       'Synthetic root grouping all Resource tags. Created by migration 132.',
       'system-bootstrap', '{"tagRoot": true}'::jsonb
 WHERE EXISTS (SELECT 1 FROM "GovernanceCategories")
   AND NOT EXISTS (
     SELECT 1 FROM "Contexts"
      WHERE "contextType" = 'Tag' AND "extendedAttributes"->>'tagRoot' = 'true'
        AND "targetType" = 'Resource' AND "parentContextId" IS NULL);

-- ─── 2. One tag per category ─────────────────────────────────────────────────
CREATE TEMP TABLE "_m132_tag" ON COMMIT DROP AS
SELECT gc.id AS "categoryId", gc.name, gc.color,
       (SELECT c.id FROM "Contexts" c
         WHERE c."contextType" = 'Tag' AND c.variant = 'manual' AND c."targetType" = 'Resource'
           AND COALESCE(c."extendedAttributes"->>'tagRoot', 'false') <> 'true'
           AND c."displayName" = btrim(gc.name)
         ORDER BY c."createdAt", c.id
         LIMIT 1) AS "tagId"
  FROM "GovernanceCategories" gc;

UPDATE "_m132_tag" SET "tagId" = gen_random_uuid() WHERE "tagId" IS NULL AND btrim(name) <> '';

INSERT INTO "Contexts"
  (id, variant, "targetType", "contextType", "contextCategory", "displayName", "parentContextId",
   "createdByUser", "extendedAttributes")
SELECT t."tagId", 'manual', 'Resource', 'Tag', 'Tag', btrim(t.name),
       (SELECT r.id FROM "Contexts" r
         WHERE r."contextType" = 'Tag' AND r."extendedAttributes"->>'tagRoot' = 'true'
           AND r."targetType" = 'Resource' AND r."parentContextId" IS NULL
         ORDER BY r."createdAt", r.id LIMIT 1),
       'unknown',
       jsonb_build_object('tagColor',
         CASE WHEN t.color ~ '^#[0-9a-fA-F]{6}$' THEN t.color ELSE '#3b82f6' END)
  FROM "_m132_tag" t
 WHERE t."tagId" IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM "Contexts" c WHERE c.id = t."tagId");

-- ─── 3. Each assignment becomes a membership ─────────────────────────────────
INSERT INTO "ContextMembers" ("contextId", "memberType", "memberId", "addedBy")
SELECT DISTINCT t."tagId", 'Resource', r.id, 'analyst'
  FROM "GovernanceCategoryAssignments" ca
  JOIN "_m132_tag" t ON t."categoryId" = ca."categoryId" AND t."tagId" IS NOT NULL
  JOIN "Resources" r ON r.id::text = lower(ca."resourceId")
ON CONFLICT ("contextId", "memberId") DO NOTHING;

-- ─── 4. Member counts of the tags and the root (contexts/memberCounts.js) ────
UPDATE "Contexts" c
   SET "directMemberCount" = n.cnt, "totalMemberCount" = n.cnt,
       "lastCalculatedAt" = now() AT TIME ZONE 'utc'
  FROM (SELECT t."tagId", (SELECT COUNT(*)::int FROM "ContextMembers" cm WHERE cm."contextId" = t."tagId") AS cnt
          FROM "_m132_tag" t WHERE t."tagId" IS NOT NULL) n
 WHERE c.id = n."tagId";

UPDATE "Contexts" root
   SET "totalMemberCount" = (
         SELECT COUNT(DISTINCT cm."memberId")::int
           FROM "Contexts" tag JOIN "ContextMembers" cm ON cm."contextId" = tag.id
          WHERE tag."parentContextId" = root.id OR tag.id = root.id),
       "lastCalculatedAt" = now() AT TIME ZONE 'utc'
 WHERE root."contextType" = 'Tag' AND root."extendedAttributes"->>'tagRoot' = 'true'
   AND root."targetType" = 'Resource' AND root."parentContextId" IS NULL
   AND EXISTS (SELECT 1 FROM "_m132_tag");

-- ─── 5. Who could manage categories can manage tags ───────────────────────────
-- The permission data.write.categories goes with the categories. A role mapping
-- that held it gets data.write.tags in its place, so nobody who could label
-- business roles loses that; the old key would only be ignored (authConfig.js
-- drops unknown permissions when it reads the mapping).
UPDATE "WorkerConfig"
   SET "configValue" = (
         SELECT jsonb_object_agg(m.role,
                  CASE WHEN jsonb_typeof(m.perms) = 'array' THEN (
                    SELECT COALESCE(jsonb_agg(DISTINCT CASE WHEN p = 'data.write.categories' THEN 'data.write.tags' ELSE p END), '[]'::jsonb)
                      FROM jsonb_array_elements_text(m.perms) p)
                  ELSE m.perms END)::text
           FROM jsonb_each("configValue"::jsonb) AS m(role, perms)),
       "updatedAt" = now() AT TIME ZONE 'utc'
 WHERE "configKey" = 'AUTH_ROLE_PERMISSIONS'
   AND "configValue" LIKE '%data.write.categories%'
   AND jsonb_typeof("configValue"::jsonb) = 'object';

-- ─── 6. The category tables go ───────────────────────────────────────────────
DROP TABLE IF EXISTS "GovernanceCategoryAssignments";
DROP TABLE IF EXISTS "GovernanceCategories";
