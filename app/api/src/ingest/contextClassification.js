/**
 * The context-type classification registry — read from its one editable source.
 *
 * `contextType` is an OPEN vocabulary: any string may be stored, and a value
 * this registry does not carry stays readable and shows under "Other". What the
 * registry holds is everything the application *knows* about a value it does
 * recognise — the template it falls under, the wording to show for it, whether
 * it is temporary work rather than standing structure, and what a context upload
 * calls it — plus, per template, the icon name and headings the screens draw.
 * Teaching Identity Atlas a new context type is one entry in
 * tools/crawlers/shared/classifications/context-types.json (#1889).
 *
 * Everything else derives from it and keeps its own exports:
 *   lib/contextCategories.js  — CONTEXT_TYPE_CATEGORY / categoryForContextType
 *   contexts/unitKinds.js     — WORK_UNIT_TYPES / UPLOAD_UNIT_KINDS / the default
 *   app/ui/src/utils/contextClassification.js — the UI half, reading the same file
 *
 * Load failures THROW at module init, naming the file, for the same reason
 * ingest/vocabularies.js does: a half-read registry would silently stop deriving
 * templates on ingest and silently relabel every screen, which is worse than not
 * starting. The registry carries NO colours or SVG paths — the UI keys its class
 * and glyph maps off `iconName` and the category keys, each with a completeness
 * test, because Tailwind cannot emit a class name built at run time.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { resolveClassificationDir } from '../lib/crawlerDir.js';

/** The registry's file name, for the messages that name the file to fix. */
export const CONTEXT_CLASSIFICATION_FILE = 'context-types.json';

const CATEGORY_FIELDS = ['key', 'iconName', 'label', 'groupLabel', 'description', 'order'];
const TYPE_FIELDS = ['category', 'label', 'workUnit', 'uploadLabel', 'uploadDefault'];

const isText = v => typeof v === 'string' && v !== '';

function checkCategories(categories, fail) {
  if (!Array.isArray(categories) || categories.length === 0) {
    fail('"categories" must be a non-empty array');
  }
  for (const entry of categories) {
    const missing = CATEGORY_FIELDS.filter(f => entry?.[f] === undefined);
    if (missing.length) fail(`category ${JSON.stringify(entry?.key ?? entry)} is missing ${missing.join(', ')}`);
    if (!isText(entry.key) || !isText(entry.iconName)) fail(`category ${JSON.stringify(entry.key)} needs a non-empty "key" and "iconName"`);
    if (!Number.isInteger(entry.order)) fail(`category "${entry.key}" needs an integer "order"`);
    if (Object.keys(entry).some(f => !CATEGORY_FIELDS.includes(f))) fail(`category "${entry.key}" carries a field this registry does not define`);
  }
  const keys = categories.map(c => c.key);
  const orders = categories.map(c => c.order);
  const dupeKey = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dupeKey) fail(`category "${dupeKey}" is declared twice`);
  const dupeOrder = orders.find((o, i) => orders.indexOf(o) !== i);
  if (dupeOrder !== undefined) fail(`two categories share "order" ${dupeOrder}`);
}

function checkTypes(types, categoryKeys, fail) {
  if (!types || typeof types !== 'object' || Object.keys(types).length === 0) {
    fail('"types" must be an object with at least one entry');
  }
  for (const [value, entry] of Object.entries(types)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail(`type "${value}" must be an object`);
    const unknown = Object.keys(entry).filter(f => !TYPE_FIELDS.includes(f));
    if (unknown.length) fail(`type "${value}" carries unknown field(s) ${unknown.join(', ')}`);
    if (entry.category !== undefined && !categoryKeys.includes(entry.category)) {
      fail(`type "${value}" names category "${entry.category}", which the registry does not declare`);
    }
    if (entry.label !== undefined && typeof entry.label !== 'string') fail(`type "${value}" has a non-string "label"`);
    if (entry.uploadLabel !== undefined && !isText(entry.uploadLabel)) fail(`type "${value}" has an empty "uploadLabel"`);
  }
}

function checkUploadKinds(uploadUnitKinds, types, fail) {
  if (uploadUnitKinds === undefined) return;
  if (!Array.isArray(uploadUnitKinds) || uploadUnitKinds.length === 0) fail('"uploadUnitKinds" must be a non-empty array of type names');
  for (const value of uploadUnitKinds) {
    if (!Object.hasOwn(types, value)) fail(`"uploadUnitKinds" names "${value}", which has no type entry`);
    else if (!isText(types[value].uploadLabel)) fail(`"uploadUnitKinds" names "${value}", which carries no "uploadLabel"`);
  }
  const labelled = Object.keys(types).filter(v => types[v].uploadLabel !== undefined);
  const missing = labelled.filter(v => !uploadUnitKinds.includes(v));
  if (missing.length) fail(`type(s) ${missing.join(', ')} carry an "uploadLabel" but "uploadUnitKinds" does not list them`);
  const defaults = uploadUnitKinds.filter(v => types[v].uploadDefault === true);
  if (defaults.length !== 1) {
    fail(`exactly one "uploadUnitKinds" type must carry "uploadDefault": true (found ${defaults.length === 0 ? 'none' : defaults.join(', ')})`);
  }
}

/**
 * The parsed registry, or a throw naming the file. `dir` and `read` are the
 * seams the tests drive it through; the module-level constant below uses the
 * resolved crawler tree and the real filesystem.
 */
export function readContextClassification(dir, read = readFileSync) {
  const file = path.join(dir, CONTEXT_CLASSIFICATION_FILE);
  const fail = (why) => {
    throw new Error(`The context classification registry is malformed (${file}): ${why}`);
  };
  let parsed;
  try {
    parsed = JSON.parse(read(file, 'utf8'));
  } catch (e) {
    throw new Error(`The context classification registry could not be read (${file}): ${e.message}`, { cause: e });
  }
  const { categories, types, uploadUnitKinds } = parsed ?? {};
  checkCategories(categories, fail);
  checkTypes(types, categories.map(c => c.key), fail);
  checkUploadKinds(uploadUnitKinds, types, fail);
  return Object.freeze({
    categories: Object.freeze(categories.map(c => Object.freeze({ ...c }))),
    types: Object.freeze(types),
    uploadUnitKinds: Object.freeze([...(uploadUnitKinds ?? [])]),
  });
}

/** The shipped registry, read once at module init. */
export const CONTEXT_CLASSIFICATION = readContextClassification(resolveClassificationDir());

/** The category keys, in declaration order (the order a picker offers them in). */
export const CLASSIFICATION_CATEGORY_KEYS = Object.freeze(CONTEXT_CLASSIFICATION.categories.map(c => c.key));

/** Every classified type with the category it falls under — label-only entries excluded. */
export function classifiedContextTypes(registry = CONTEXT_CLASSIFICATION) {
  return Object.fromEntries(
    Object.entries(registry.types).filter(([, e]) => e.category !== undefined).map(([value, e]) => [value, e.category]),
  );
}

/** The type values carrying `flag: true`, in file order. */
export function contextTypesFlagged(flag, registry = CONTEXT_CLASSIFICATION) {
  return Object.entries(registry.types).filter(([, e]) => e[flag] === true).map(([value]) => value);
}
