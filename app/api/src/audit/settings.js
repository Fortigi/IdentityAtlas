// The audit log's two settings, kept in WorkerConfig:
//
//   AUDIT_LOG_LEVEL           off | writes | all   (default: writes)
//   AUDIT_LOG_RETENTION_DAYS  0–3650, 0 = keep forever (default: 180)
//
// 'writes' records sign-ins and everything that changes something; 'all' also
// records every read, with the parameters it was asked with.
//
// The level is asked on every request, so it is cached for a short while; a save
// through writeSettings() replaces the cached value at once.

import * as db from '../db/connection.js';

export const LEVELS = Object.freeze(['off', 'writes', 'all']);
export const DEFAULT_LEVEL = 'writes';
export const DEFAULT_RETENTION_DAYS = 180;
export const MAX_RETENTION_DAYS = 3650;
export const LEVEL_KEY = 'AUDIT_LOG_LEVEL';
export const RETENTION_KEY = 'AUDIT_LOG_RETENTION_DAYS';
export const CACHE_TTL_MS = 30 * 1000;

let cached = null; // { settings, at }

/** Forget the cached settings. For tests. */
export function resetSettingsCache() {
  cached = null;
}

export function parseLevel(value) {
  return LEVELS.includes(value) ? value : DEFAULT_LEVEL;
}

export function parseRetentionDays(value) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n >= 0 && n <= MAX_RETENTION_DAYS ? n : DEFAULT_RETENTION_DAYS;
}

/** `{ level, retentionDays }`. Falls back to the defaults when the table cannot be read. */
export async function readSettings(now = Date.now()) {
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.settings;
  const settings = { level: DEFAULT_LEVEL, retentionDays: DEFAULT_RETENTION_DAYS };
  try {
    const { rows } = await db.query(
      `SELECT "configKey", "configValue" FROM "WorkerConfig" WHERE "configKey" = ANY($1::text[])`,
      [[LEVEL_KEY, RETENTION_KEY]],
    );
    for (const row of rows) {
      if (row.configKey === LEVEL_KEY) settings.level = parseLevel(row.configValue);
      if (row.configKey === RETENTION_KEY) settings.retentionDays = parseRetentionDays(row.configValue);
    }
  } catch (err) {
    console.error('Audit log settings not read, using the defaults:', err.message);
    return settings; // not cached: the next request asks again
  }
  cached = { settings, at: now };
  return settings;
}

/** Why `{ level, retentionDays }` cannot be saved, or null when it can. */
export function settingsError({ level, retentionDays } = {}) {
  if (!LEVELS.includes(level)) return `level must be one of: ${LEVELS.join(', ')}`;
  if (!Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > MAX_RETENTION_DAYS) {
    return `retentionDays must be a whole number from 0 to ${MAX_RETENTION_DAYS}`;
  }
  return null;
}

/** Save both settings. The caller validates with settingsError() first. */
export async function writeSettings({ level, retentionDays }, now = Date.now()) {
  await db.query(
    `INSERT INTO "WorkerConfig" ("configKey", "configValue")
     VALUES ($1, $2), ($3, $4)
     ON CONFLICT ("configKey") DO UPDATE
       SET "configValue" = EXCLUDED."configValue",
           "updatedAt"   = now() AT TIME ZONE 'utc'`,
    [LEVEL_KEY, level, RETENTION_KEY, String(retentionDays)],
  );
  const settings = { level, retentionDays };
  cached = { settings, at: now };
  return settings;
}

/** Does this level keep an event of this kind? */
export function levelRecords(level, kind) {
  if (level === 'all') return true;
  if (level === 'writes') return kind === 'write' || kind === 'signin';
  return false;
}
