// What needs attention on the Dashboard: background work that failed, ran late
// or is waiting. One list, shown behind the "!" marker on the Home page.
//
// Every signed-in role sees the list (the Dashboard is for everyone), but the
// error text of a failed run can name hosts, accounts or URLs, so it is only
// added for callers who may open the settings behind that run (`canSeeDetail`).
//
// The rules, each its own small function so it can be tested on its own:
//   - crawler failed:   the newest finished run of an enabled crawler failed;
//   - crawler late:     an enabled crawler with an active schedule has started
//                       nothing for longer than that schedule's period plus a
//                       grace, and is not running now;
//   - jobs waiting:     crawler jobs queued for over WAITING_MINUTES — nothing
//                       is picking them up (the worker is down or busy);
//   - plugin failed:    the newest run of a context plugin failed;
//   - matching failed:  the newest account-matching run failed.

import { extractSchedules } from '../scheduler.js';
import { parseJsonbColumn } from '../lib/jsonb.js';

export const WAITING_MINUTES = 15;

// Minutes between two runs of one schedule entry, or null when the entry is
// switched off or not understood.
const PERIODS = { hourly: 60, daily: 24 * 60, weekly: 7 * 24 * 60 };

export function schedulePeriodMinutes(schedule) {
  if (!schedule || schedule.enabled === false) return null;
  const frequency = schedule.frequency || 'daily';
  if (frequency === 'interval') {
    return Number.isInteger(schedule.intervalMinutes) && schedule.intervalMinutes > 0 ? schedule.intervalMinutes : null;
  }
  return PERIODS[frequency] ?? null;
}

// The shortest period over a crawler's active schedule entries, or null when it
// has none (a crawler only run by hand is never late).
export function shortestPeriod(config) {
  const periods = extractSchedules(config || {}).map(schedulePeriodMinutes).filter(p => p != null);
  return periods.length ? Math.min(...periods) : null;
}

// How long past its period a crawler may go before it counts as late. The
// scheduler retries an occurrence that lands on a busy crawler for up to an
// hour, so an hourly-or-slower schedule gets that hour; an interval schedule
// skips a busy occurrence, so it gets one more interval.
export function graceMinutes(period) {
  return period >= 60 ? 60 : period;
}

// Minutes the crawler is overdue (> 0), or 0 when it is on time.
export function minutesLate(row, now) {
  if (row.active) return 0;
  const period = shortestPeriod(parseJsonbColumn(row.config));
  if (period == null) return 0;
  const stamp = row.lastJobAt || row.createdAt;
  const last = stamp ? new Date(stamp).getTime() : NaN;
  if (Number.isNaN(last)) return 0;
  const overdue = (now.getTime() - last) / 60000 - period - graceMinutes(period);
  return overdue > 0 ? Math.round(overdue) : 0;
}

const item = (fields) => ({ severity: 'warning', ...fields });

function crawlerFailedItem(row, showDetail) {
  if (row.lastFinishedStatus !== 'failed') return null;
  return item({
    severity: 'error',
    kind: 'crawler-failed',
    title: `${row.displayName} failed`,
    at: row.lastFinishedAt,
    since: row.lastSuccessAt ?? null,
    detail: showDetail ? row.lastError ?? null : null,
    target: { page: 'admin?sub=crawlers', permission: 'admin.crawlers' },
  });
}

function crawlerLateItem(row, now) {
  const late = minutesLate(row, now);
  if (!late) return null;
  return item({
    kind: 'crawler-late',
    title: `${row.displayName} has not run on schedule`,
    at: row.lastJobAt ?? null,
    lateMinutes: late,
    target: { page: 'admin?sub=crawlers', permission: 'admin.crawlers' },
  });
}

export function crawlerItems(rows, now, showDetail) {
  const out = [];
  for (const row of rows) {
    const failed = crawlerFailedItem(row, showDetail);
    if (failed) out.push(failed);
    const late = crawlerLateItem(row, now);
    if (late) out.push(late);
  }
  return out;
}

export function waitingItem(waiting) {
  if (!waiting?.count) return null;
  return item({
    kind: 'jobs-waiting',
    title: waiting.count === 1 ? '1 crawler job is waiting to start' : `${waiting.count} crawler jobs are waiting to start`,
    at: waiting.since,
    target: { page: 'admin?sub=crawlers', permission: 'admin.crawlers' },
  });
}

export function pluginItems(rows, showDetail) {
  return rows.filter(r => r.status === 'failed').map(r => item({
    severity: 'error',
    kind: 'plugin-failed',
    title: `Context plugin "${r.displayName}" failed`,
    at: r.finishedAt ?? r.startedAt,
    detail: showDetail ? r.errorMessage ?? null : null,
    target: { page: 'admin?sub=plugins', permission: 'admin.context-plugins' },
  }));
}

export function linkingItem(run, showDetail) {
  if (run?.status !== 'failed') return null;
  return item({
    severity: 'error',
    kind: 'linking-failed',
    title: 'Account matching failed',
    at: run.completedAt ?? run.startedAt,
    detail: showDetail ? run.errorMessage ?? null : null,
    target: { page: 'admin?sub=account-linking', permission: 'admin.crawlers' },
  });
}

// Errors first, then newest first.
export function sortItems(items) {
  const rank = (i) => (i.severity === 'error' ? 0 : 1);
  const time = (i) => new Date(i.at || 0).getTime() || 0;
  return [...items].sort((a, b) => rank(a) - rank(b) || time(b) - time(a));
}

// ─── Queries ──────────────────────────────────────────────────────────

export const CRAWLERS_SQL = `
  SELECT c.id, c."displayName", c."crawlerType", c.config, c."createdAt",
         lj."createdAt"   AS "lastJobAt",
         lf.status        AS "lastFinishedStatus",
         lf."completedAt" AS "lastFinishedAt",
         lf."errorMessage" AS "lastError",
         ls."completedAt" AS "lastSuccessAt",
         EXISTS (SELECT 1 FROM "CrawlerJobs" a
                  WHERE a."configId" = c.id AND a.status IN ('queued', 'running')) AS "active"
    FROM "CrawlerConfigs" c
    LEFT JOIN LATERAL (SELECT j."createdAt" FROM "CrawlerJobs" j
                        WHERE j."configId" = c.id ORDER BY j."createdAt" DESC LIMIT 1) lj ON TRUE
    LEFT JOIN LATERAL (SELECT j.status, j."completedAt", j."errorMessage" FROM "CrawlerJobs" j
                        WHERE j."configId" = c.id AND j.status IN ('completed', 'failed')
                        ORDER BY j."completedAt" DESC NULLS LAST LIMIT 1) lf ON TRUE
    LEFT JOIN LATERAL (SELECT j."completedAt" FROM "CrawlerJobs" j
                        WHERE j."configId" = c.id AND j.status = 'completed'
                        ORDER BY j."completedAt" DESC NULLS LAST LIMIT 1) ls ON TRUE
   WHERE c.enabled
   ORDER BY c."displayName"`;

export const WAITING_SQL = `
  SELECT COUNT(*)::int AS count, MIN("createdAt") AS since
    FROM "CrawlerJobs"
   WHERE status = 'queued' AND "createdAt" < now() - make_interval(mins => $1)`;

export const PLUGINS_SQL = `
  SELECT DISTINCT ON (r."algorithmId", r."scopeSystemId")
         a."displayName", r.status, r."startedAt", r."finishedAt", r."errorMessage"
    FROM "ContextAlgorithmRuns" r
    JOIN "ContextAlgorithms" a ON a.id = r."algorithmId"
   ORDER BY r."algorithmId", r."scopeSystemId", r."startedAt" DESC`;

export const LINKING_SQL = `
  SELECT status, "startedAt", "completedAt", "errorMessage"
    FROM "AccountLinkingRuns" ORDER BY "startedAt" DESC LIMIT 1`;

// `query(sql, params)` → { rows }. `detail(permission)` → may this caller see
// the error text behind that permission's settings?
export async function loadAttention(query, { now = new Date(), detail = () => false } = {}) {
  const [crawlers, waiting, plugins, linking] = await Promise.all([
    query(CRAWLERS_SQL),
    query(WAITING_SQL, [WAITING_MINUTES]),
    query(PLUGINS_SQL),
    query(LINKING_SQL),
  ]);
  const items = [
    ...crawlerItems(crawlers.rows, now, detail('admin.crawlers')),
    waitingItem(waiting.rows[0]),
    ...pluginItems(plugins.rows, detail('admin.context-plugins')),
    linkingItem(linking.rows[0], detail('admin.crawlers')),
  ].filter(Boolean);
  return sortItems(items);
}
