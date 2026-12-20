// What a request is, for the audit log: who made it, whether it read or changed
// something, which part of the app it belongs to, and what of its parameters is
// safe to keep.
//
// Pure functions, no database: middleware/auditLog.js calls them per request.

import { storedArguments } from '../mcp/audit.js';

export const KINDS = Object.freeze(['signin', 'read', 'write']);

// A POST that only asks a question. Everything else that is not a GET counts as
// a change, so a new POST route that is missing here is over-recorded (it shows
// up as a change while only changes are recorded), never dropped.
const READ_POSTS = Object.freeze([
  /^\/api\/matrix\/(preview|hierarchy-paths|inheritance-path|data|scope-stats|scope-timeseries|scope-breakdown)$/,
  /^\/api\/matrix\/saved-filters\/check$/,
  /^\/api\/matrix\/shares\/resolve$/,
  /^\/api\/nl-reports\/(warm|interpret|resolve|run)$/,
  /^\/api\/context-assistant\/(warm|interpret|suggest|evaluate|related)$/,
  /^\/api\/context-plugins\/[^/]+\/dry-run$/,
  /^\/api\/contexts\/uploads\/(analyze|preview)$/,
  /^\/api\/business-roles\/owners\/import\/preview$/,
  /^\/api\/group\/[^/]+\/nested-groups$/,
  /^\/api\/admin\/llm\/(test|models)$/,
  /^\/api\/admin\/crawlers\/[^/]+\/discover$/,
]);

// Machine traffic: crawlers and the worker authenticate with their own key and
// have their own log (CrawlerAuditLog).
const NOT_PEOPLE = Object.freeze(['/api/ingest/', '/api/crawlers/']);

/** The request path without its query string. */
export function pathOf(req) {
  return String(req.originalUrl || '').split('?')[0];
}

export function isMachinePath(path) {
  const lower = path.toLowerCase();
  return NOT_PEOPLE.some(prefix => lower.startsWith(prefix));
}

/** 'read' or 'write' for a request. */
export function kindOf(method, path) {
  const m = String(method || '').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return 'read';
  if (m === 'POST' && READ_POSTS.some(re => re.test(path.toLowerCase()))) return 'read';
  return 'write';
}

/** The part of the app a path belongs to: '/api/admin/crawler-configs/3' → 'admin/crawler-configs'. */
export function areaOf(path) {
  const parts = path.split('/').filter(Boolean); // ['api', 'admin', 'crawler-configs', '3']
  if (parts[0] !== 'api' || parts.length < 2) return null;
  if (parts[1] === 'admin' && parts[2]) return `admin/${parts[2]}`;
  return parts[1];
}

/** Who is calling, as the log names them. */
export function actorOf(req) {
  if (req.user) {
    const u = req.user;
    return {
      actorType: 'user',
      userOid: u.oid || null,
      userName: u.email || u.upn || u.preferred_username || u.name || u.oid || 'unknown',
    };
  }
  if (req.readToken) {
    return { actorType: 'readToken', userOid: null, userName: `API key: ${req.readToken.name}` };
  }
  return { actorType: 'anonymous', userOid: null, userName: 'anonymous' };
}

// A value under one of these names is a credential, whatever route it is sent to.
const SECRET_KEY = /secret|password|passwd|token|api[-_]?key|authorization|cookie|credential|private[-_]?key/i;
export const REDACTED = '[redacted]';
const MAX_DEPTH = 8;

/** A copy of `value` with every credential-named field blanked. */
export function redact(value, depth = 0) {
  if (value == null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[nested too deep]';
  if (Array.isArray(value)) return value.map(v => redact(v, depth + 1));
  // fromEntries, not assignment into {}: a key named __proto__ in a request body stays a plain key.
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [
    key,
    SECRET_KEY.test(key) && v != null && v !== '' ? REDACTED : redact(v, depth + 1),
  ]));
}

const filled = (o) => o && typeof o === 'object' && Object.keys(o).length > 0;

/** What the request asked for or sent: route params, query string and body, credentials blanked, size capped. */
export function detailsOf(req) {
  const details = {};
  if (filled(req.params)) details.params = redact(req.params);
  if (filled(req.query)) details.query = redact(req.query);
  if (filled(req.body)) details.body = redact(req.body);
  return filled(details) ? storedArguments(details) : null;
}
