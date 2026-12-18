// When a context was last used and last changed, and by whom — the writes to
// "ContextActivity" (migration 124). Read by the tag overview (routes/tags).
//
// Every function here is fire-and-forget safe: it resolves, never rejects. A
// failed stamp must not fail the list or the tag change it rides along with.

import * as db from '../db/connection.js';

// A context is stamped "used" at most once per hour per process: the overview
// shows a day, not a minute, and a list page re-queries on every keystroke.
export const USE_STAMP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_REMEMBERED = 20000;
const lastStamped = new Map(); // key -> ms of the last stamp

function due(key, now) {
  const last = lastStamped.get(key);
  if (last !== undefined && now - last < USE_STAMP_INTERVAL_MS) return false;
  if (lastStamped.size >= MAX_REMEMBERED) lastStamped.clear();
  lastStamped.set(key, now);
  return true;
}

/** Forget what was stamped when. For tests. */
export function resetUseStamps() {
  lastStamped.clear();
}

async function run(sql, params, what) {
  try {
    const result = await db.query(sql, params);
    return result?.rowCount ?? 0;
  } catch (err) {
    console.error(`Context activity (${what}) not recorded:`, err.message);
    return 0;
  }
}

const USED_UPSERT = `
  ON CONFLICT ("contextId") DO UPDATE
     SET "lastUsedAt" = EXCLUDED."lastUsedAt", "lastUsedBy" = EXCLUDED."lastUsedBy"`;

/**
 * Someone filtered on these contexts. Ids that do not exist are skipped by the
 * SELECT, so a stale id in a saved filter cannot break the foreign key.
 */
export async function recordContextUse(ids, user, now = Date.now()) {
  const fresh = [...new Set(ids || [])].filter(id => due(`id:${id}`, now));
  if (fresh.length === 0) return 0;
  return run(
    `INSERT INTO "ContextActivity" ("contextId", "lastUsedAt", "lastUsedBy")
     SELECT c.id, now(), $2 FROM "Contexts" c WHERE c.id = ANY($1::uuid[])${USED_UPSERT}`,
    [fresh, user], 'use');
}

/**
 * Someone filtered a list on a tag by its name — the list pages send the name,
 * not the id. `entityTypes` are the "GraphTags" entity types the list covers.
 */
export async function recordTagUseByName(name, entityTypes, user, now = Date.now()) {
  if (!name || !due(`name:${entityTypes.join(',')}:${name}`, now)) return 0;
  return run(
    `INSERT INTO "ContextActivity" ("contextId", "lastUsedAt", "lastUsedBy")
     SELECT t.id, now(), $3 FROM "GraphTags" t
      WHERE t."name" = $1 AND t."entityType" = ANY($2::text[])${USED_UPSERT}`,
    [name, entityTypes, user], 'use by name');
}

/** Someone renamed the context or changed its members. Not throttled. */
export async function recordContextChange(id, user) {
  return run(
    `INSERT INTO "ContextActivity" ("contextId", "lastChangedAt", "lastChangedBy")
     SELECT c.id, now(), $2 FROM "Contexts" c WHERE c.id = $1
     ON CONFLICT ("contextId") DO UPDATE
        SET "lastChangedAt" = EXCLUDED."lastChangedAt", "lastChangedBy" = EXCLUDED."lastChangedBy"`,
    [id, user], 'change');
}
