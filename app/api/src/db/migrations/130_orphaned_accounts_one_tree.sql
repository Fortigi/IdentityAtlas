-- Identity Atlas — one Orphaned Accounts tree, and a refresh that changes
-- nothing writes no history
--
-- Account Linking fires the orphaned-accounts plugin after every run without
-- naming a tree, and the runner gave every such run a fresh instance key: each
-- run built one more complete Orphaned Accounts tree. The refresh after every
-- crawl then re-ran every one of those trees, so the runs, and the _history rows
-- they wrote, grew with the square of the number of linking runs. On a stack
-- that crawls every few minutes that was ten gigabytes a day. The runner now
-- refreshes the tree a singleton plugin already has (runner.js
-- resolveInstanceKey); this migration removes the copies made before that.
--
-- 1. Contexts history ignores the bookkeeping columns. Every refresh stamps
--    "sourceRunId" and "lastCalculatedAt" on every node, and the BEFORE UPDATE
--    trigger moves "updatedAt": each node got a history row per crawl although
--    nothing about it changed. Same rule as migration 072 for the ingested
--    tables; the unit timeline already treats these fields as noise
--    (contexts/timeline/unitEvents.js).
--
-- 2. Every Orphaned Accounts tree but the newest one per scope is deleted,
--    together with its members, runs, adjustments and every history row of
--    these copies, the rows their delete writes included. A unit that is not
--    the plugin's own but hangs under a copy is lifted to the top level first,
--    as the runner does with a vanished unit; that move is history and stays.

-- ─── 1. Contexts history ignores the bookkeeping stamps ─────────────────────
DROP TRIGGER IF EXISTS trg_history_upd ON "Contexts";
CREATE TRIGGER trg_history_upd
AFTER UPDATE ON "Contexts"
FOR EACH ROW
WHEN ((to_jsonb(OLD) - 'updatedAt' - 'lastCalculatedAt' - 'sourceRunId')
      IS DISTINCT FROM
      (to_jsonb(NEW) - 'updatedAt' - 'lastCalculatedAt' - 'sourceRunId'))
EXECUTE FUNCTION fg_record_history();

-- ─── 2. One Orphaned Accounts tree per scope ────────────────────────────────
CREATE TEMP TABLE "_m130_keep" AS
SELECT DISTINCT ON (c."scopeSystemId")
       c."sourceAlgorithmId" AS "algorithmId", c."scopeSystemId",
       COALESCE(c."sourceInstanceKey", '') AS ikey
  FROM "Contexts" c
  JOIN "ContextAlgorithms" a ON a.id = c."sourceAlgorithmId"
 WHERE a.name = 'orphaned-accounts'
 ORDER BY c."scopeSystemId", c."createdAt" DESC, c.id;

CREATE TEMP TABLE "_m130_doomed" AS
SELECT c.id, c."sourceAlgorithmId" AS "algorithmId", COALESCE(c."sourceInstanceKey", '') AS ikey
  FROM "Contexts" c
  JOIN "_m130_keep" k ON k."algorithmId" = c."sourceAlgorithmId"
                     AND k."scopeSystemId" IS NOT DISTINCT FROM c."scopeSystemId"
 WHERE COALESCE(c."sourceInstanceKey", '') <> k.ikey;

UPDATE "Contexts" SET "parentContextId" = NULL
 WHERE "parentContextId" IN (SELECT id FROM "_m130_doomed")
   AND id NOT IN (SELECT id FROM "_m130_doomed");

DELETE FROM "ContextMembers" WHERE "contextId" IN (SELECT id FROM "_m130_doomed");
DELETE FROM "Contexts"       WHERE id          IN (SELECT id FROM "_m130_doomed");

-- A context's own history and its members' history are both keyed by the
-- context id (migration 109), so this also takes the rows the delete above
-- just wrote.
DELETE FROM "_history"
 WHERE "tableName" IN ('Contexts', 'ContextMembers')
   AND "rowId" IN (SELECT id::text FROM "_m130_doomed");

DELETE FROM "ContextTreeAdjustments"
 WHERE "treeKey" IN (SELECT DISTINCT 'gen~' || "algorithmId" || '~' || ikey FROM "_m130_doomed");

-- The refresh runs of the copies: the refresh names the tree it re-ran.
DELETE FROM "ContextAlgorithmRuns" r
 USING (SELECT DISTINCT "algorithmId", ikey FROM "_m130_doomed") d
 WHERE r."algorithmId" = d."algorithmId"
   AND r.parameters ->> 'instanceKey' = d.ikey;

DROP TABLE "_m130_doomed";
DROP TABLE "_m130_keep";
