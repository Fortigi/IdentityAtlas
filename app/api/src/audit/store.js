// Reads and writes of "AuditLog" (migration 138).
//
// Recording must never break the request it describes: a failed insert is
// logged and dropped.

import { query } from '../db/connection.js';
import { clip } from '../mcp/audit.js';
import { KINDS } from './classify.js';
import { likeContains } from '../db/sqlParams.js';

const MAX_PATH = 500;
export const MAX_PAGE = 500;
export const DEFAULT_PAGE = 100;
export const MAX_SUMMARY_DAYS = 3650;
export const DEFAULT_SUMMARY_DAYS = 30;

export async function recordEvent(event, q = query) {
  try {
    await q(
      `INSERT INTO "AuditLog"
         ("userOid", "userName", "actorType", "kind", "method", "area", "route", "path", "details", "statusCode", "durationMs")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        clip(event.userOid), clip(event.userName), event.actorType, event.kind,
        clip(event.method, 10), clip(event.area), clip(event.route, MAX_PATH), clip(event.path, MAX_PATH),
        event.details == null ? null : JSON.stringify(event.details),
        event.statusCode ?? null, event.durationMs ?? null,
      ],
    );
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}

const boundedInt = (value, fallback, max) => Math.min(Math.max(Number.parseInt(value, 10) || fallback, 1), max);

/**
 * The log, newest first. Filters: `user` (exact name), `kind`, `q` (part of the
 * path or the user name), `before` (an event id: only older events, for paging).
 * Returns `{ events, nextBefore }`; nextBefore is null on the last page.
 */
export async function listEvents({ user, kind, q: search, before, limit } = {}, q = query) {
  const where = [];
  const params = [];
  const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };

  if (user) add(`"userName" = ?`, String(user));
  if (KINDS.includes(kind)) add(`"kind" = ?`, kind);
  if (search) {
    // A search for "50%" must find "50%": % and _ are escaped, not wildcards.
    params.push(likeContains(search));
    where.push(`("path" ILIKE $${params.length} ESCAPE '\\' OR "userName" ILIKE $${params.length} ESCAPE '\\')`);
  }
  const beforeId = Number.parseInt(before, 10);
  if (Number.isInteger(beforeId) && beforeId > 0) add(`"id" < ?`, beforeId);

  const n = boundedInt(limit, DEFAULT_PAGE, MAX_PAGE);
  params.push(n + 1); // one extra row tells whether there is a next page
  const { rows } = await q(
    `SELECT "id", "occurredAt", "userName", "actorType", "kind", "method", "area", "route", "path",
            "details", "statusCode", "durationMs"
       FROM "AuditLog"
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY "id" DESC
      LIMIT $${params.length}`,
    params,
  );
  const events = rows.slice(0, n);
  return { events, nextBefore: rows.length > n ? events[events.length - 1].id : null };
}

/**
 * One row per user over the last `days` days, most active first: how many
 * events, split by kind, and when they were first and last seen in that window.
 */
export async function summarizeUsers({ days, limit } = {}, q = query) {
  const window = boundedInt(days, DEFAULT_SUMMARY_DAYS, MAX_SUMMARY_DAYS);
  const n = boundedInt(limit, DEFAULT_PAGE, MAX_PAGE);
  const { rows } = await q(
    `SELECT "userName",
            max("actorType") AS "actorType",
            count(*)::int AS "total",
            count(*) FILTER (WHERE "kind" = 'signin')::int AS "signins",
            count(*) FILTER (WHERE "kind" = 'read')::int AS "reads",
            count(*) FILTER (WHERE "kind" = 'write')::int AS "writes",
            count(DISTINCT ("occurredAt" AT TIME ZONE 'utc')::date)::int AS "activeDays",
            min("occurredAt") AS "firstSeen",
            max("occurredAt") AS "lastSeen"
       FROM "AuditLog"
      WHERE "occurredAt" >= now() - ($1::int * interval '1 day')
      GROUP BY "userName"
      ORDER BY "total" DESC, "lastSeen" DESC
      LIMIT $2`,
    [window, n],
  );
  return { days: window, users: rows };
}

/** Delete events older than `days` days. 0 keeps everything. Returns how many went. */
export async function pruneEvents(days, q = query) {
  if (!Number.isInteger(days) || days <= 0) return 0;
  const result = await q(
    `DELETE FROM "AuditLog" WHERE "occurredAt" < now() - ($1::int * interval '1 day')`,
    [days],
  );
  return result?.rowCount ?? 0;
}
