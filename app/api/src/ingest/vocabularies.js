/**
 * Closed vocabularies — read from their one editable source.
 *
 * Every closed value list the model enforces (principal / assignment /
 * relationship / principal-relationship types, the closed context lists and the
 * assignment origins) is a hand-edited JSON file under
 * tools/crawlers/shared/vocabularies/. This module reads them once at module
 * init; validation.js re-exports them as the constants the rest of the API has
 * always imported, and crawlerManifests.js expands `{"$vocab": "<name>"}`
 * markers in crawler config schemas from the same values. Adding a value is one
 * JSON edit plus a description in ontology/core.ttl (#1695).
 *
 * Load failures THROW, unlike crawlerManifests.js's per-manifest
 * warn-and-continue: an ingest layer validating against an empty list would
 * reject every record it is handed, so crashing at startup is the honest
 * failure. The error names the file.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { resolveVocabularyDir } from '../lib/crawlerDir.js';

/**
 * The lists that must exist. One file per entry, named `<name>.json`. A list
 * added here needs its JSON file, its export in validation.js and its
 * description in ontology/core.ttl.
 */
export const VOCABULARY_NAMES = [
  'principal-types',
  'assignment-types',
  'assignment-origins',
  'relationship-types',
  'principal-relationship-types',
  'context-variants',
  'context-target-types',
  'context-member-added-by',
  'context-categories',
  'context-role-types',
  'context-relationship-types',
  'certification-redirect-reasons',
  'certification-decision-outcomes',
];

/**
 * The entries of one vocabulary file, in file order. Shape beyond this is pinned
 * by vocabulary.schema.json (asserted over the shipped files in the unit test) —
 * here we only check what a wrong file would silently break at run time.
 */
function readVocabularyFile(dir, name) {
  const file = path.join(dir, `${name}.json`);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`Closed vocabulary "${name}" could not be read (${file}): ${e.message}`, { cause: e });
  }
  const entries = parsed?.values;
  const malformed = !Array.isArray(entries) || entries.length === 0 ||
    entries.some(entry => !entry || typeof entry.value !== 'string' || entry.value === '');
  if (malformed) {
    throw new Error(`Closed vocabulary "${name}" is malformed (${file}): "values" must be a non-empty array of entries carrying a non-empty string "value"`);
  }
  const values = entries.map(entry => entry.value);
  const duplicate = values.find((v, i) => values.indexOf(v) !== i);
  if (duplicate) {
    throw new Error(`Closed vocabulary "${name}" lists "${duplicate}" twice (${file})`);
  }
  return entries.map(entry => Object.freeze({ ...entry }));
}

// Null-prototype map: names reach this from manifest markers, and an inherited
// name such as `constructor` must not resolve (SEC-2026-09 L-15).
const _entries = Object.create(null);
const _values = Object.create(null);
const _dir = resolveVocabularyDir();
for (const name of VOCABULARY_NAMES) {
  _entries[name] = Object.freeze(readVocabularyFile(_dir, name));
  _values[name] = Object.freeze(_entries[name].map(entry => entry.value));
}

/**
 * The whole entries of a closed vocabulary, in file order — the semantic fields
 * (#1887's `nonHuman` / `riskClass`) and the presentation keys beside each
 * value. Frozen: a consumer that derives a list from these must not be able to
 * edit the list every other consumer reads. Throws for a name that is not a list.
 */
export function vocabularyEntries(name) {
  const entries = _entries[name];
  if (!entries) {
    throw new Error(`Unknown closed vocabulary "${name}" (known: ${VOCABULARY_NAMES.join(', ')})`);
  }
  return entries;
}

/** The values of a closed vocabulary. Throws for a name that is not a list. */
export function vocabulary(name) {
  vocabularyEntries(name);
  return _values[name];
}
