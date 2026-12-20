// Records what people do, for Admin → Audit log.
//
// One middleware in front of the routers: when the response has gone out, the
// request is written to "AuditLog" — if the recording level (audit/settings.js)
// keeps that kind of event. It never blocks or fails the request: the level is
// read from a cache, the row is written in the background, and a write that
// fails is logged and dropped (audit/store.js).
//
// A sign-in is not a request of its own: the app calls /api/auth-me when it
// opens, so noteSignIn() on that route is what "signed in" means here.

import { isVerifiedCaller } from './contextUse.js';
import { isAuthEnabled } from '../config/authConfig.js';
import { readSettings, levelRecords } from '../audit/settings.js';
import { recordEvent } from '../audit/store.js';
import { actorOf, areaOf, detailsOf, isMachinePath, kindOf, pathOf } from '../audit/classify.js';

const sqlOn = () => process.env.USE_SQL === 'true';

// The matched route pattern ('/api/tags/:id'), as the Performance page groups it; null when no route answered.
function routeOf(req) {
  const pattern = req.route?.path;
  return typeof pattern === 'string' ? `${req.baseUrl}${pattern}` : null;
}

export function auditLog(req, res, next) {
  const path = pathOf(req);
  if (!sqlOn() || isMachinePath(path) || !isVerifiedCaller(req)) return next();

  const startedAt = Date.now();
  // Asked now, not when the response is done: switching recording off is itself
  // a change, and it is recorded under the level that was in force when it was made.
  const settings = readSettings();
  const kind = kindOf(req.method, path);

  // Neither readSettings() nor recordEvent() rejects, so nothing here can fail the request.
  res.on('finish', () => {
    settings.then(({ level }) => {
      if (!levelRecords(level, kind)) return null;
      return recordEvent({
        ...actorOf(req),
        kind,
        method: req.method,
        area: areaOf(path),
        route: routeOf(req),
        path,
        details: detailsOf(req),
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
      });
    });
  });
  next();
}

// The app asks /api/auth-me again after a role change and on every reload; one
// "signed in" per person per half hour is what the log should show.
export const SIGN_IN_INTERVAL_MS = 30 * 60 * 1000;
export const MAX_REMEMBERED = 20000;
const lastSignIn = new Map(); // user key -> ms

/** Forget who signed in when. For tests. */
export function resetSignIns() {
  lastSignIn.clear();
}

/** Record that the signed-in caller opened the app. Resolves when done; never rejects (see auditLog above). */
export async function noteSignIn(req, now = Date.now()) {
  if (!sqlOn() || !isAuthEnabled() || !req.user) return false;
  const actor = actorOf(req);
  const key = actor.userOid || actor.userName;
  if (now - (lastSignIn.get(key) ?? -Infinity) < SIGN_IN_INTERVAL_MS) return false;
  const { level } = await readSettings();
  if (!levelRecords(level, 'signin')) return false;
  if (lastSignIn.size >= MAX_REMEMBERED) lastSignIn.clear();
  lastSignIn.set(key, now);
  await recordEvent({
    ...actor,
    kind: 'signin',
    method: req.method,
    area: 'sign-in',
    route: null,
    path: pathOf(req),
    details: { roles: Array.isArray(req.user.roles) ? req.user.roles : [] },
    statusCode: 200,
    durationMs: null,
  });
  return true;
}
