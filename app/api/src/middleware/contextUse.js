// Notes which contexts a request filters on, so the tag overview can say when
// a tag was last used. One middleware in front of the routers instead of a
// call in every list route: a request counts as use when it
//
//   - asks a list for one tag by id            (?tagId=<uuid>)
//   - filters a list on a tag by name          (?filters={"__userTag":"…"})
//   - carries a matrix filter that names contexts (body.filter, kind 'context')
//
// It never blocks or fails the request: the stamp is written in the background
// (contexts/activity.js) and whatever it cannot read it ignores.

import { userOf } from '../lib/userOf.js';
import { recordContextUse, recordTagUseByName } from '../contexts/activity.js';
import { collectContextIds, UUID_RE } from '../matrix/filterSql.js';

// The virtual tag columns of the list pages, and the "GraphTags" entity types
// each one matches (the Resources list also shows legacy 'group' tags).
export const TAG_FILTER_KEYS = Object.freeze({
  __userTag: ['user'],
  __groupTag: ['resource', 'group'],
  __resourceTag: ['resource', 'group'],
  __identityTag: ['identity'],
});

function parseFilters(raw) {
  if (typeof raw !== 'string' || raw === '') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** What a request filters on: `{ ids: [contextId], names: [{ name, entityTypes }] }`. */
export function contextsUsedBy(req) {
  const ids = [];
  const names = [];
  const tagId = req.query?.tagId;
  if (typeof tagId === 'string' && UUID_RE.test(tagId)) ids.push(tagId);

  const filters = parseFilters(req.query?.filters);
  for (const [key, entityTypes] of Object.entries(TAG_FILTER_KEYS)) {
    const value = Object.hasOwn(filters, key) ? filters[key] : null;
    if (value != null && String(value) !== '') names.push({ name: String(value), entityTypes });
  }

  const matrixFilter = req.body?.filter;
  if (matrixFilter && typeof matrixFilter === 'object') ids.push(...collectContextIds(matrixFilter));
  return { ids, names };
}

export function noteContextUse(req, _res, next) {
  if (process.env.USE_SQL === 'true') {
    const { ids, names } = contextsUsedBy(req);
    const user = userOf(req);
    if (ids.length > 0) recordContextUse(ids, user);
    for (const { name, entityTypes } of names) recordTagUseByName(name, entityTypes, user);
  }
  next();
}
