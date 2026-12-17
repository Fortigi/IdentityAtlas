// Plugin runner.
//
// Orchestrates a single ContextAlgorithmRuns row:
//   1. queue the run
//   2. call plugin.run(params)
//   3. reconcile the produced contexts + members with the database
//   4. update the run row with counts + status
//
// Reconciliation rules:
//   - Match contexts on (sourceAlgorithmId, scopeSystemId, externalId).
//   - Contexts in the plugin output that don't exist yet get INSERT.
//   - Existing contexts that still appear in the output get UPDATE.
//   - Contexts previously produced by this (algorithm, scope) that are NOT
//     in the new output get DELETE. We only delete rows we own; a child that
//     is not ours (a manual unit, an analyst-added one) still grafted under a
//     deleted node is lifted to the top level first instead of being
//     cascade-deleted with it. Children of a node that is still produced survive.
//   - Afterwards the tree's adjustments (ContextTreeAdjustments) are applied
//     again on top of the rebuilt tree.
//   - Members with addedBy='algorithm' are fully replaced by the new set
//     for contexts we own. Members with addedBy='analyst' or 'sync' survive.
//   - Roles (who answers for a context) follow the same rule: the plugin's own
//     (addedBy='algorithm') rows are replaced, an analyst's or a sync's survive.
//   - Every node carries its template (contextCategory): the node's own, else
//     the plugin's.
//   - A run whose output has several roots is wrapped under one root named
//     after the plugin (withPluginRoot), with a fixed externalId so re-runs
//     reuse it. Nodes a previous run left as flat roots match on their own
//     externalId as before and are re-parented under it.

import * as db from '../../db/connection.js';
import { randomUUID } from 'crypto';
import { getPlugin } from './registry.js';
import { wouldCreateCycle } from '../cycleGuard.js';
import { refreshMemberCounts } from '../memberCounts.js';
import { buildNewIdMap, buildMemberInsertBatch, buildRoleInsertBatch, producedMemberPairs, roleKeys, withPluginRoot, PLUGIN_ROOT_EXTERNAL_ID } from './runner.helpers.js';
import { reapplyTree } from '../adjustments/service.js';
import { generatedTreeKey } from '../adjustments/treeKey.js';

// Second pass of reconcile: set parent pointers now that every target row exists.
// Skips analyst-reparented nodes and unresolved parents, and — via wouldCreateCycle
// — any link that would close a loop against the tree written so far this pass
// (client sees the in-transaction rows), leaving that node a root rather than
// writing it. Extracted from reconcile to keep it under the complexity ceiling.
// Migration 059's deferred trigger is the backstop: a cycle that somehow survived
// to commit aborts the run's transaction (surfaced as a failed run) rather than
// being silently NULLed by a post-hoc repair (#627).
async function linkContextParents(client, contexts, newByExternalId, reparentedIds, pluginName) {
  for (const node of contexts) {
    if (!node.externalId || !node.parentExternalId) continue;
    const id = newByExternalId.get(node.externalId);
    if (reparentedIds.has(id)) continue; // analyst moved this node — keep their placement
    const parentId = newByExternalId.get(node.parentExternalId);
    if (!parentId) continue; // parent wasn't in the output — leave NULL
    if (await wouldCreateCycle(client, id, parentId)) {
      console.warn(`[context-plugin] ${pluginName}: skipped cyclic parent ${node.parentExternalId} -> ${node.externalId}`);
      continue;
    }
    // Only when it moves: rewriting an unchanged parent would still write a row
    // version, and the refresh after every crawl does this for every node.
    await client.query(
      `UPDATE "Contexts" SET "parentContextId" = $2 WHERE id = $1 AND "parentContextId" IS DISTINCT FROM $2`,
      [id, parentId]
    );
  }
}

// Each run targets a tree "instance". A caller that passes an existing
// instanceKey refreshes that tree in place (keeping analyst edits). With no key,
// a singleton plugin refreshes the tree it already has on this scope — Account
// Linking fires orphaned-accounts after every run, and a fresh key each time
// built one more full tree per run, which every crawl then refreshed. Any other
// plugin gets a fresh key, so the run produces a brand-new, independent tree.
export async function resolveInstanceKey(plugin, algorithmId, scopeSystemId, params) {
  if (typeof params.instanceKey === 'string' && params.instanceKey.trim()) return params.instanceKey.trim();
  if (plugin.singleton) {
    const row = await db.queryOne(`
      SELECT COALESCE("sourceInstanceKey", '') AS ikey FROM "Contexts"
       WHERE "sourceAlgorithmId" = $1 AND ($2::int IS NULL OR "scopeSystemId" = $2)
       ORDER BY "createdAt" DESC, id
       LIMIT 1
    `, [algorithmId, scopeSystemId]);
    if (row) return row.ikey;
  }
  return randomUUID();
}

export async function enqueueRun(pluginName, params, triggeredBy, opts = {}) {
  const plugin = getPlugin(pluginName);
  if (!plugin) throw new Error(`Unknown plugin: ${pluginName}`);

  const algoRow = await db.queryOne(
    `SELECT id FROM "ContextAlgorithms" WHERE name = $1`,
    [plugin.name]
  );
  if (!algoRow) throw new Error(`Plugin ${pluginName} is not registered in ContextAlgorithms. Has seedAlgorithms run?`);

  validateParams(plugin, params);

  const runId = randomUUID();
  const scopeSystemId = params.scopeSystemId ? parseInt(params.scopeSystemId, 10) : null;
  const instanceKey = await resolveInstanceKey(plugin, algoRow.id, scopeSystemId, params);

  await db.query(`
    INSERT INTO "ContextAlgorithmRuns"
      (id, "algorithmId", parameters, "scopeSystemId", status, "triggeredBy")
    VALUES ($1, $2, $3, $4, 'queued', $5)
  `, [runId, algoRow.id, params, scopeSystemId, triggeredBy || null]);

  // Fire-and-forget async execution by default. The run row is the only persisted
  // state. The post-crawl pipeline passes awaitCompletion to run jobs in order.
  if (opts.awaitCompletion) {
    try { await executeRun(runId, plugin, algoRow.id, params, instanceKey); }
    catch (err) { console.error(`[context-plugin] ${pluginName} run ${runId} crashed:`, err); }
  } else {
    setImmediate(() => {
      executeRun(runId, plugin, algoRow.id, params, instanceKey).catch(err => {
        console.error(`[context-plugin] ${pluginName} run ${runId} crashed:`, err);
      });
    });
  }

  return runId;
}

// Re-run every generated context tree against current data. Called after a crawl
// so plugin-derived contexts (Managed Identities, Resource Types, scope trees…)
// never go stale — they're derived data, so a crawl is exactly when they should
// refresh (this removes any need for separate per-plugin scheduling). Each tree
// is re-run with its original parameters + instanceKey, so reconcile updates it
// in place (no duplicates, analyst edits preserved). Opt a tree out by setting
// its run parameters' `autoRefresh` to false.
export async function refreshGeneratedContexts(triggeredBy = 'crawl-refresh', { awaitCompletion = false } = {}) {
  const trees = (await db.query(`
    SELECT a.name AS algo,
           c."sourceAlgorithmId" AS "algorithmId",
           c."scopeSystemId" AS "scopeSystemId",
           c."sourceInstanceKey" AS ikey,
           (array_agg(r.parameters ORDER BY c."createdAt" DESC))[1] AS params
      FROM "Contexts" c
      JOIN "ContextAlgorithms" a ON a.id = c."sourceAlgorithmId"
      LEFT JOIN "ContextAlgorithmRuns" r ON r.id = c."sourceRunId"
     WHERE c.variant = 'generated' AND c."sourceAlgorithmId" IS NOT NULL
     GROUP BY a.name, c."sourceAlgorithmId", c."scopeSystemId", c."sourceInstanceKey"
  `)).rows;

  let started = 0;
  for (const t of trees) {
    if (!t.params) continue;                       // no recoverable parameters
    if (t.params.autoRefresh === false) continue;  // opted out
    try {
      // Legacy trees (created before migration 034) have a NULL instance key.
      // Passing `undefined` to enqueueRun would make it mint a fresh random key
      // every crawl — reconcile then matches nothing and inserts a brand-new
      // duplicate tree each run (the "explode" bug). Backfill a stable key onto
      // the existing tree first (same as the manual /sync path), so the refresh
      // reconciles onto it in place instead of spawning a copy.
      let ikey = t.ikey;
      if (!ikey) {
        ikey = randomUUID();
        await db.query(`
          UPDATE "Contexts" SET "sourceInstanceKey" = $1
           WHERE "sourceAlgorithmId" = $2
             AND ($3::int IS NULL OR "scopeSystemId" = $3)
             AND "sourceInstanceKey" IS NULL
        `, [ikey, t.algorithmId, t.scopeSystemId]);
      }
      await enqueueRun(t.algo, { ...t.params, instanceKey: ikey }, triggeredBy, { awaitCompletion });
      started++;
    } catch (err) {
      console.error(`[context-refresh] ${t.algo} (${t.ikey || 'no-key'}) failed:`, err.message);
    }
  }
  if (started) console.log(`[context-refresh] refreshing ${started} generated context tree(s) after ${triggeredBy}`);
  return started;
}

export async function dryRun(pluginName, params) {
  const plugin = getPlugin(pluginName);
  if (!plugin) throw new Error(`Unknown plugin: ${pluginName}`);
  validateParams(plugin, params);

  const result = await plugin.run(params, { db, runId: null, log: () => {} });
  return {
    contextCount: result.contexts.length,
    memberCount:  result.members.length,
    ...(result.stats ? { stats: result.stats } : {}),
    samples: {
      contexts: result.contexts.slice(0, 10),
      members:  result.members.slice(0, 10),
    },
  };
}

// A run carries the key of the tree it built (null until it wrote one), so the
// run tab can open that tree to adjust.
export async function getRun(runId) {
  const row = await db.queryOne(`
    SELECT r.*, a.name AS "algorithmName", a."displayName" AS "algorithmDisplayName", a."targetType",
           (SELECT COALESCE(c."sourceInstanceKey", '') FROM "Contexts" c WHERE c."sourceRunId" = r.id LIMIT 1) AS "builtInstanceKey"
      FROM "ContextAlgorithmRuns" r
      JOIN "ContextAlgorithms" a ON r."algorithmId" = a.id
     WHERE r.id = $1
  `, [runId]);
  if (!row) return row;
  const { builtInstanceKey, ...run } = row;
  return { ...run, treeKey: builtInstanceKey == null ? null : generatedTreeKey(run.algorithmId, builtInstanceKey) };
}

export async function listRuns({ algorithmId = null, limit = 50 } = {}) {
  const params = [];
  const clauses = [];
  if (algorithmId) { params.push(algorithmId); clauses.push(`r."algorithmId" = $${params.length}`); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200));
  const r = await db.query(`
    SELECT r.*, a.name AS "algorithmName", a."displayName" AS "algorithmDisplayName", a."targetType"
      FROM "ContextAlgorithmRuns" r
      JOIN "ContextAlgorithms" a ON r."algorithmId" = a.id
     ${where}
     ORDER BY r."startedAt" DESC
     LIMIT $${params.length}
  `, params);
  return r.rows;
}

// ─── Internal ────────────────────────────────────────────────────────

function validateParams(plugin, params) {
  // Lightweight required-field enforcement. We don't do full JSON Schema —
  // the plugin itself will throw for malformed input.
  for (const req of (plugin.parametersSchema?.required || [])) {
    if (params[req] === undefined || params[req] === null || params[req] === '') {
      throw new Error(`Missing required parameter: ${req}`);
    }
  }
}

async function executeRun(runId, plugin, algorithmId, params, instanceKey) {
  await db.query(`UPDATE "ContextAlgorithmRuns" SET status = 'running' WHERE id = $1`, [runId]);

  try {
    const result = await plugin.run(params, { db, runId, log: (msg) => console.log(`[context-plugin ${runId}] ${msg}`) });
    const counts = await reconcile(plugin, algorithmId, runId, params, result, instanceKey);

    await db.query(`
      UPDATE "ContextAlgorithmRuns"
         SET status = 'succeeded',
             "finishedAt" = now() AT TIME ZONE 'utc',
             "contextsCreated" = $2,
             "contextsUpdated" = $3,
             "contextsRemoved" = $4,
             "membersAdded" = $5,
             "membersRemoved" = $6
       WHERE id = $1
    `, [runId, counts.contextsCreated, counts.contextsUpdated, counts.contextsRemoved, counts.membersAdded, counts.membersRemoved]);
  } catch (err) {
    console.error(`[context-plugin] ${plugin.name} failed:`, err);
    await db.query(`
      UPDATE "ContextAlgorithmRuns"
         SET status = 'failed',
             "finishedAt" = now() AT TIME ZONE 'utc',
             "errorMessage" = $2
       WHERE id = $1
    `, [runId, (err.message || String(err)).slice(0, 2000)]);
  }
}

async function reconcile(plugin, algorithmId, runId, params, result, instanceKey = '') {
  const scopeSystemId = params.scopeSystemId ? parseInt(params.scopeSystemId, 10) : null;
  const counts = { contextsCreated: 0, contextsUpdated: 0, contextsRemoved: 0, membersAdded: 0, membersRemoved: 0 };

  await db.tx(async (client) => {
    // 1) Pre-load existing contexts for this (algorithm, scope, instance) so we
    //    can tell insert / update / delete apart. Scoping by instance is what
    //    lets several trees from the same plugin coexist on one system — a run
    //    only ever touches its own tree.
    const { existingRows, existingByExternalId, reparentedIds } =
      await loadExistingContexts(client, algorithmId, scopeSystemId, instanceKey);
    const contexts = withPluginRoot(result.contexts, plugin, existingByExternalId.has(PLUGIN_ROOT_EXTERNAL_ID));

    // 2) Resolve every produced externalId to its final Contexts.id up front.
    //    Two passes follow because parents may appear after children in output.
    const newByExternalId = buildNewIdMap(contexts, existingByExternalId);

    // 3a) First pass: INSERT/UPDATE every node with parentContextId = NULL.
    await upsertContexts(client, contexts, {
      plugin, scopeSystemId, algorithmId, runId, instanceKey,
      newByExternalId, existingByExternalId, counts,
    });

    // 3b) Second pass: set parent pointers now that every target row exists.
    await linkContextParents(client, contexts, newByExternalId, reparentedIds, plugin.name);

    // Acyclicity is handled up front by linkContextParents (it skips a loop-closing
    // link, leaving the node a root) and guaranteed by migration 059's deferred
    // trigger at commit; the member-count roll-up below is itself CYCLE-guarded, so
    // it can't hang. No post-hoc repair needed (#627).

    // 4) Remove contexts that previously belonged to this (algorithm, scope)
    //    but are no longer in the plugin's output.
    await deleteStaleContexts(client, existingRows, contexts, counts);

    // 5) Members — we own rows with addedBy='algorithm' for produced contexts.
    const producedContextIds = [...newByExternalId.values()];
    await replaceOwnedMembers(client, result.members, {
      newByExternalId, producedContextIds, targetType: plugin.targetType, counts,
    });

    // 5b) Roles — same ownership rule as members.
    await replaceOwnedRoles(client, result.roles || [], { newByExternalId, producedContextIds });

    // 6) Refresh direct + rolled-up member counts on every context we touched.
    await refreshMemberCounts(client, producedContextIds);

    // 7) The analyst's adjustments of this tree, applied again on top of the
    //    rebuilt base (docs/architecture/adjust-tree.md). No-op without any.
    await reapplyTree(client, generatedTreeKey(algorithmId, instanceKey));
  });

  return counts;
}

// 1) Load the (algorithm, scope, instance)-scoped contexts and derive the lookup
// structures reconcile needs: externalId -> id, and the analyst-reparented id set
// (those nodes must not be moved back — renames are preserved by the UPDATE's CASE).
async function loadExistingContexts(client, algorithmId, scopeSystemId, instanceKey) {
  const existingRows = (await client.query(`
    SELECT id, "externalId", "userReparented" FROM "Contexts"
     WHERE "sourceAlgorithmId" = $1 AND ($2::int IS NULL OR "scopeSystemId" = $2)
       AND COALESCE("sourceInstanceKey", '') = $3
  `, [algorithmId, scopeSystemId, instanceKey])).rows;
  const existingByExternalId = new Map(existingRows.map(r => [r.externalId, r.id]));
  const reparentedIds = new Set(existingRows.filter(r => r.userReparented).map(r => r.id));
  return { existingRows, existingByExternalId, reparentedIds };
}

// 3a) First pass of the upsert: every node written with parentContextId = NULL.
// Plugins emit contexts in arbitrary order (a child may land before its parent),
// and the "Contexts_parentContextId_fkey" FK is not deferrable, so the parent
// pointer is set later by linkContextParents once every target row exists.
async function upsertContexts(client, contexts, ctx) {
  for (const node of contexts) {
    if (!node.externalId) continue;
    const id = ctx.newByExternalId.get(node.externalId);
    if (ctx.existingByExternalId.has(node.externalId)) {
      await updateContextRow(client, id, node, ctx);
      ctx.counts.contextsUpdated++;
    } else {
      await insertContextRow(client, id, node, ctx);
      ctx.counts.contextsCreated++;
    }
  }
}

// Refresh an existing generated context from plugin output, preserving analyst
// curation: keep the renamed displayName when "userRenamed", and don't reset the
// parent to NULL when "userReparented" (linkContextParents also skips those nodes).
// A parent that stays the same is kept too: clearing it here and setting it back
// in linkContextParents recorded two moves in _history per node per refresh,
// for a tree that did not change. Only a node that moves is cleared first.
async function updateContextRow(client, id, node, { plugin, runId, newByExternalId }) {
  const parentId = node.parentExternalId ? (newByExternalId.get(node.parentExternalId) ?? null) : null;
  await client.query(`
    UPDATE "Contexts"
       SET "displayName"         = CASE WHEN "userRenamed"    THEN "displayName"     ELSE $2 END,
           description           = $3,
           "contextType"         = $4,
           "contextCategory"     = $7,
           "parentContextId"     = CASE WHEN "userReparented" OR "parentContextId" IS NOT DISTINCT FROM $8::uuid
                                        THEN "parentContextId" ELSE NULL END,
           "extendedAttributes"  = $5,
           "sourceRunId"         = $6
     WHERE id = $1
  `, [id, node.displayName, node.description || null, node.contextType || plugin.name, node.extendedAttributes || null, runId, categoryOf(node, plugin), parentId]);
}

async function insertContextRow(client, id, node, { plugin, scopeSystemId, algorithmId, runId, instanceKey }) {
  await client.query(`
    INSERT INTO "Contexts"
      (id, variant, "targetType", "contextType", "displayName", description,
       "parentContextId", "scopeSystemId", "sourceAlgorithmId", "sourceRunId", "externalId", "extendedAttributes", "sourceInstanceKey", "contextCategory")
    VALUES ($1, 'generated', $2, $3, $4, $5, NULL, $6, $7, $8, $9, $10, $11, $12)
  `, [id, plugin.targetType, node.contextType || plugin.name, node.displayName, node.description || null,
      scopeSystemId, algorithmId, runId, node.externalId, node.extendedAttributes || null, instanceKey, categoryOf(node, plugin)]);
}

// The template a node is written under: its own, else the plugin's, else none.
const categoryOf = (node, plugin) => node.contextCategory ?? plugin.contextCategory ?? null;

// 4) Delete contexts that previously belonged to this (algorithm, scope) but are
// no longer in the plugin's output.
async function deleteStaleContexts(client, existingRows, contexts, counts) {
  const producedExternalIds = new Set(contexts.map(n => n.externalId));
  const stale = existingRows.filter(r => !producedExternalIds.has(r.externalId)).map(r => r.id);
  if (stale.length > 0) {
    // What hangs under a vanished unit but is not the plugin's own — a unit an
    // analyst added or moved there — is lifted to the top instead of being
    // cascade-deleted with it; the adjustment that put it there reports it.
    await client.query(`
      UPDATE "Contexts" SET "parentContextId" = NULL
       WHERE "parentContextId" = ANY($1::uuid[]) AND NOT (id = ANY($1::uuid[]))
    `, [stale]);
    await client.query(`DELETE FROM "Contexts" WHERE id = ANY($1::uuid[])`, [stale]);
    counts.contextsRemoved = stale.length;
  }
}

// 5) Reconcile the algorithm-owned members of the produced contexts: remove our
// (addedBy='algorithm') rows the run no longer produces, then insert the new ones
// in batches (ON CONFLICT keeps the rows that stay). A refresh that changes
// nothing writes nothing, so the membership history (migration 109) records only
// real joins and leaves. Analyst/sync-added members are left untouched.
async function replaceOwnedMembers(client, members, { newByExternalId, producedContextIds, targetType, counts }) {
  if (producedContextIds.length === 0) return;

  const produced = producedMemberPairs(members, newByExternalId);
  const del = await client.query(`
    DELETE FROM "ContextMembers" cm
     WHERE cm."contextId" = ANY($1::uuid[]) AND cm."addedBy" = 'algorithm'
       AND NOT EXISTS (SELECT 1 FROM unnest($2::uuid[], $3::uuid[]) AS k("contextId", "memberId")
                        WHERE k."contextId" = cm."contextId" AND k."memberId" = cm."memberId")
  `, [producedContextIds, produced.contextIds, produced.memberIds]);
  counts.membersRemoved = del.rowCount || 0;

  let insertedNow = 0;
  const BATCH = 500;
  for (let i = 0; i < members.length; i += BATCH) {
    const slice = members.slice(i, i + BATCH);
    const { values, params } = buildMemberInsertBatch(slice, newByExternalId, targetType);
    if (values.length === 0) continue;
    const r = await client.query(`
      INSERT INTO "ContextMembers" ("contextId", "memberType", "memberId", "addedBy")
      VALUES ${values.join(', ')}
      ON CONFLICT ("contextId", "memberId") DO NOTHING
    `, params);
    insertedNow += r.rowCount || 0;
  }
  counts.membersAdded = insertedNow;
}

// 5b) Reconcile the algorithm-owned roles of the produced contexts. A role the
// plugin still produces keeps its row (and its id, which a claim may point at);
// only roles it no longer produces are removed, and new ones added. An analyst's
// Accountable stays: the partial unique index refuses a second Accountable, and
// ON CONFLICT DO NOTHING lets the plugin's row yield to it.
async function replaceOwnedRoles(client, roles, { newByExternalId, producedContextIds }) {
  if (producedContextIds.length === 0) return;
  const keep = roleKeys(roles, newByExternalId);
  await client.query(`
    DELETE FROM "ContextRoles" r
     WHERE r."contextId" = ANY($1::uuid[]) AND r."addedBy" = 'algorithm'
       AND NOT EXISTS (
         SELECT 1 FROM unnest($2::uuid[], $3::text[], $4::text[]) AS k(ctx, holder, role)
          WHERE k.ctx = r."contextId" AND k.role = r."role"
            AND k.holder = COALESCE(r."principalId", r."identityId")::text)
  `, [producedContextIds, keep.ctx, keep.holder, keep.role]);
  const BATCH = 500;
  for (let i = 0; i < roles.length; i += BATCH) {
    const { values, params } = buildRoleInsertBatch(roles.slice(i, i + BATCH), newByExternalId);
    if (values.length === 0) continue;
    await client.query(`
      INSERT INTO "ContextRoles" ("contextId", "principalId", "identityId", "role", "addedBy")
      VALUES ${values.join(', ')}
      ON CONFLICT DO NOTHING
    `, params);
  }
}
