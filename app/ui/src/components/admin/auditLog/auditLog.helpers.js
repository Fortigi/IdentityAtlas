// Wording and request building for Admin → Audit Log. Pure functions.

export const KIND_LABELS = Object.freeze({ signin: 'Signed in', read: 'Viewed', write: 'Changed' });

export const KIND_BADGES = Object.freeze({
  signin: 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300',
  read: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
  write: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
});

export const LEVEL_LABELS = Object.freeze({
  off: 'Nothing',
  writes: 'Sign-ins and changes',
  all: 'Sign-ins, changes and everything people view',
});

export const LEVEL_HINTS = Object.freeze({
  off: 'Nothing is recorded. What was recorded before stays until it is older than the retention.',
  writes: 'Who signed in, and everything that creates, changes or deletes something: tags, saved matrices, contexts, crawler settings, roles.',
  all: 'Also every page and list people open and every matrix or report they run, with the filters and search terms they used. Expect many rows per person per day.',
});

const WRITE_VERBS = Object.freeze({ POST: 'Added or ran', PUT: 'Changed', PATCH: 'Changed', DELETE: 'Deleted' });

/** 'admin/crawler-configs' → 'crawler configs (admin)'. */
export function areaLabel(area) {
  if (!area) return 'something';
  const [first, second] = String(area).split('/');
  const words = (s) => s.replace(/-/g, ' ');
  return second ? `${words(second)} (${words(first)})` : words(first);
}

/** One line saying what an event was. */
export function describeEvent(event) {
  if (event.kind === 'signin') return 'Signed in';
  if (event.kind === 'read') return `Viewed ${areaLabel(event.area)}`;
  return `${WRITE_VERBS[event.method] || 'Changed'} ${areaLabel(event.area)}`;
}

/** How a request ended: 'ok', 'refused' (not allowed) or 'failed'. */
export function outcomeOf(statusCode) {
  if (!(statusCode >= 400)) return 'ok'; // also no status at all
  return statusCode === 401 || statusCode === 403 ? 'refused' : 'failed';
}

/** The URL of one page of the log for these filters. */
export function eventsUrl({ user, kind, q, before, limit } = {}) {
  const params = new URLSearchParams();
  if (user) params.set('user', user);
  if (kind) params.set('kind', kind);
  if (q) params.set('q', q);
  if (before) params.set('before', String(before));
  if (limit) params.set('limit', String(limit));
  const query = params.toString();
  return `/api/admin/audit-log${query ? `?${query}` : ''}`;
}

/** Can these settings be saved? Mirrors the server's check. */
export function validRetention(text) {
  const n = Number(text);
  return String(text).trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 3650;
}
