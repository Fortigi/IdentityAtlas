// Context upload — find each unit's resources by its key (and, optionally, its name).
//
//   findResources(db, units, { byName }) → { found: Map(unitKey → resourceId[]), stats }
//
// A project administration names projects by a code (PRJ-25026); the groups,
// sites and shares that belong to a project carry that code in their name —
// spelled however the person who made them spelled it: "PRJ-25026 Identity
// Governance", "prj_25026_iga", "PRJ25026", or only the number, "25026-IGA".
// Turning on "find resources" in the upload makes a second tree of the list,
// of resources, with each unit holding the resources found for it.
//
// The rules (pure, below; the SQL only fetches candidates):
//
// BY KEY. The key and the resource name are compared as runs of letters and
//   digits, case and accents ignored. A resource matches a key when the key's
//   runs, glued together, equal one run of the name or a few neighbouring runs
//   glued together: "PRJ-25026" = prj25026 is in "prj_25026_iga" (prj+25026)
//   and in "PRJ25026 IGA"; it is NOT in "PRJ-260260" (prj260260) nor in
//   "PRJ-25O26" (a letter O). A key shorter than MIN_KEY characters is never
//   searched for: "IT" would be in half the tenant.
// BY NUMBER. When every key of the list is one shared letter prefix plus a
//   number of at least MIN_NUMBER digits (PRJ-25026, PRJ-25027, …), a run that
//   IS the number also matches ("25026-IGA"). Reported apart, as by number.
// BY NAME (opt-in). For resources that matched no key: the significant words
//   of the resource name (without "PRJ", "team", "members", years, …) all occur
//   in the unit's name, a word allowed one small spelling difference
//   (Jaro-Winkler ≥ WORD_THRESHOLD): "PRJ-Kafka-Platform" → "Kafka event
//   streaming platform". One significant word only when it is the unit's whole
//   name. A resource whose name fits two units is ambiguous and goes to
//   neither. Every match by name is listed in the preview before import.
//
// A resource holding two keys belongs to both units (a shared group is real).
// Ownership resources (GroupOwnership, …) are never matched: they are named
// after what they own and would double every group.
//
// Candidates: a trigram lookup per key fragment and per unit name (the
// displayName index of migration 013), at most CANDIDATES_PER_VALUE each — an
// index lookup, never a scan of every resource.

import { jaroWinkler } from '../../lib/nameMatch.js';
import { OWNERSHIP_TYPES_SQL } from '../../lib/ownershipTypes.js';

export const MIN_KEY = 4;
export const MIN_NUMBER = 4;
export const MAX_GLUED_RUNS = 3;
export const WORD_THRESHOLD = 0.92;
export const CANDIDATES_PER_VALUE = 200;
export const MAX_SAMPLES = 50;

// Words that say what kind of thing a resource is, not which project.
const NOISE = new Set([
  'prj', 'project', 'projects', 'proj', 'team', 'teams', 'site', 'sites', 'sg', 'grp', 'group', 'groups', 'fs', 'sp', 'dl', 'acl',
  'members', 'member', 'owners', 'owner', 'visitors', 'visitor', 'readers', 'read', 'rw', 'ro', 'admins', 'admin', 'users',
  'the', 'and', 'of', 'for', 'to', 'a', 'an', 'en', 'de', 'het', 'van', 'voor', 'und', 'der', 'die', 'das',
]);
const YEAR = /^(19|20)\d\d$/;

/** Lower case, accents off, and the runs of letters and digits: "PRJ-25026 Ü" → ['prj', '25026', 'u']. */
export function runsOf(text) {
  return String(text ?? '')
    .normalize('NFD').replace(/\p{M}+/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Every run and every glue of up to MAX_GLUED_RUNS neighbouring runs. */
export function gluedRuns(text) {
  const runs = runsOf(text);
  const out = new Set();
  for (let i = 0; i < runs.length; i++) {
    let glued = '';
    for (let j = i; j < Math.min(runs.length, i + MAX_GLUED_RUNS); j++) {
      glued += runs[j];
      out.add(glued);
    }
  }
  return out;
}

/** The key as one run ("PRJ-25026" → "prj25026"), or null when it is too short to search for. */
export function compactKey(key) {
  const compact = runsOf(key).join('');
  return compact.length >= MIN_KEY ? compact : null;
}

const PREFIXED = /^([a-z]+)(\d+)$/;

/**
 * The shared letter prefix of every key, when every key is that prefix plus a
 * number of MIN_NUMBER digits or more; null otherwise (then numbers alone never match).
 */
export function sharedPrefix(compactKeys) {
  let prefix = null;
  for (const k of compactKeys) {
    const m = PREFIXED.exec(k);
    if (!m || m[2].length < MIN_NUMBER) return null;
    if (prefix === null) prefix = m[1];
    else if (prefix !== m[1]) return null;
  }
  return prefix;
}

/** The significant words of a name: no noise words, no years. */
export function nameWords(text) {
  return runsOf(text).filter(w => !NOISE.has(w) && !YEAR.test(w));
}

const sameWord = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && jaroWinkler(a, b) >= WORD_THRESHOLD);

/** Does a resource named with `words` fit a unit whose name has `unitWords`? */
export function nameFits(words, unitWords) {
  if (words.length === 0 || unitWords.length === 0) return false;
  const all = words.every(w => unitWords.some(u => sameWord(w, u)));
  if (!all) return false;
  if (words.length >= 2) return true;
  // One word: only when it is the unit's whole name, and not a short one.
  return unitWords.length === 1 && words[0].length >= 5;
}

/** Index of the keys: compact key → unit keys, and number → unit keys (when the list has a shared prefix). */
export function indexKeys(units) {
  const byCompact = new Map();
  for (const u of units) {
    const c = compactKey(u.key);
    if (!c) continue;
    if (!byCompact.has(c)) byCompact.set(c, []);
    byCompact.get(c).push(u.key);
  }
  const prefix = sharedPrefix([...byCompact.keys()]);
  const byNumber = new Map();
  if (prefix) for (const [c, keys] of byCompact) byNumber.set(c.slice(prefix.length), keys);
  return { byCompact, byNumber };
}

/** The unit keys a resource carries in its name or external id: { keys, how } or null. */
export function keysOf(resource, index) {
  const keys = new Set();
  const glued = new Set([...gluedRuns(resource.displayName), ...gluedRuns(resource.externalId)]);
  for (const g of glued) for (const k of index.byCompact.get(g) ?? []) keys.add(k);
  if (keys.size) return { keys: [...keys], how: 'key' };
  const runs = new Set([...runsOf(resource.displayName), ...runsOf(resource.externalId)]);
  for (const r of runs) for (const k of index.byNumber.get(r) ?? []) keys.add(k);
  return keys.size ? { keys: [...keys], how: 'number' } : null;
}

/** The ONE unit whose name a resource's name fits: { key } , { ambiguous: true } or null. */
export function unitByName(resource, unitWords) {
  const words = nameWords(resource.displayName);
  if (words.length === 0) return null;
  const fits = [];
  for (const [key, uw] of unitWords) if (nameFits(words, uw)) fits.push(key);
  if (fits.length === 0) return null;
  return fits.length === 1 ? { key: fits[0] } : { ambiguous: true };
}

export const emptyResourceStats = () => ({
  resources: 0, byKey: 0, byNumber: 0, byName: 0, ambiguous: 0, unitsWith: 0, unitsWithout: 0,
  samples: [], nameSamples: [], ambiguousSamples: [], unitsWithoutSamples: [],
});

const push = (list, item) => { if (list.length < MAX_SAMPLES) list.push(item); };

function addFound(found, key, id) {
  if (!found.has(key)) found.set(key, []);
  if (!found.get(key).includes(id)) found.get(key).push(id);
}

// Matches by key or number; returns the resources that matched no key.
function matchKeys(rows, units, found, stats) {
  const index = indexKeys(units);
  const nameOf = new Map(units.map(u => [u.key, u.name]));
  const rest = [];
  for (const r of rows) {
    const hit = keysOf(r, index);
    if (!hit) { rest.push(r); continue; }
    stats.resources++;
    if (hit.how === 'key') stats.byKey++; else stats.byNumber++;
    for (const k of hit.keys) {
      addFound(found, k, r.id);
      push(stats.samples, { key: k, unit: nameOf.get(k), resource: r.displayName, resourceType: r.resourceType, system: r.systemName ?? null, how: hit.how });
    }
  }
  return rest;
}

function matchNames(rows, units, found, stats) {
  const unitWords = new Map(units.map(u => [u.key, nameWords(u.name)]));
  const nameOf = new Map(units.map(u => [u.key, u.name]));
  for (const r of rows) {
    const hit = unitByName(r, unitWords);
    if (!hit) continue;
    if (hit.ambiguous) { stats.ambiguous++; push(stats.ambiguousSamples, { resource: r.displayName, resourceType: r.resourceType }); continue; }
    stats.resources++;
    stats.byName++;
    addFound(found, hit.key, r.id);
    push(stats.nameSamples, { key: hit.key, unit: nameOf.get(hit.key), resource: r.displayName, resourceType: r.resourceType, system: r.systemName ?? null, how: 'name' });
  }
}

/**
 * Pure: decide which candidate resources belong to which unit.
 * @param {object[]} units  plan.js units ({ key, name })
 * @param {object[]} rows   candidate resources { id, displayName, externalId, resourceType, systemName }
 * @param {{byName?: boolean}} options
 * @returns {{ found: Map<string, string[]>, stats: object }}
 */
export function assignResources(units, rows, { byName = false } = {}) {
  const found = new Map();
  const stats = emptyResourceStats();
  const unique = [...new Map(rows.map(r => [r.id, r])).values()];
  const rest = matchKeys(unique, units, found, stats);
  if (byName) matchNames(rest, units, found, stats);
  for (const u of units) {
    if (found.has(u.key)) { stats.unitsWith++; continue; }
    stats.unitsWithout++;
    push(stats.unitsWithoutSamples, { key: u.key, unit: u.name });
  }
  return { found, stats };
}

// ─── Candidates ──────────────────────────────────────────────────────────
const RESOURCE_COLUMNS = `r.id, r."displayName", r."externalId", r."resourceType", s."displayName" AS "systemName"`;
const LIVE = `r."deletedAt" IS NULL AND r."resourceType" NOT IN ${OWNERSHIP_TYPES_SQL}`;

// Resources whose name holds a fragment ($1: lower-case runs of 3+ characters).
export const FRAGMENT_SQL = `SELECT x.* FROM unnest($1::text[]) v(f)
  CROSS JOIN LATERAL (
    SELECT ${RESOURCE_COLUMNS} FROM "Resources" r LEFT JOIN "Systems" s ON s.id = r."systemId"
     WHERE ${LIVE} AND r."displayName" ILIKE '%' || v.f || '%'
     ORDER BY r.id LIMIT ${CANDIDATES_PER_VALUE}) x`;

// Resources whose name is like a unit's name ($1: unit names).
export const NAME_SQL = `SELECT x.* FROM unnest($1::text[]) v(name)
  CROSS JOIN LATERAL (
    SELECT ${RESOURCE_COLUMNS} FROM "Resources" r LEFT JOIN "Systems" s ON s.id = r."systemId"
     WHERE ${LIVE} AND (v.name <% r."displayName" OR v.name % r."displayName")
     ORDER BY greatest(word_similarity(v.name, r."displayName"), similarity(v.name, r."displayName")) DESC, r.id
     LIMIT ${CANDIDATES_PER_VALUE}) x`;

/**
 * The fragment to look a key up by: its longest run (a trigram lookup needs
 * three characters), preferring one with a digit — the number of "PRJ-25026"
 * is what makes it specific. Null for a key too short to search for.
 */
export function fragmentOf(key) {
  if (!compactKey(key)) return null;
  const runs = runsOf(key).filter(r => r.length >= 3);
  if (runs.length === 0) return null;
  const withDigit = runs.filter(r => /\d/.test(r));
  const pool = withDigit.length ? withDigit : runs;
  return pool.reduce((a, b) => (b.length > a.length ? b : a));
}

/** The candidate resources for the units: by key fragment, and by name when asked. */
export async function loadResourceCandidates(db, units, { byName = false } = {}) {
  const fragments = [...new Set(units.map(u => fragmentOf(u.key)).filter(Boolean))];
  const rows = fragments.length ? (await db.query(FRAGMENT_SQL, [fragments])).rows : [];
  if (!byName) return rows;
  const names = [...new Set(units.map(u => u.name).filter(n => nameWords(n).length > 0))];
  return names.length ? [...rows, ...(await db.query(NAME_SQL, [names])).rows] : rows;
}

/** Find every unit's resources. */
export async function findResources(db, units, options = {}) {
  return assignResources(units, await loadResourceCandidates(db, units, options), options);
}
