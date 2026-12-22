/**
 * The shipped classification registry, guarded against the three ways it could
 * quietly stop meaning what it says (#1889):
 *
 *   1. a category the database would refuse — the registry's categories must be
 *      a subset of the closed "context-categories" vocabulary. `lib/contextCategories.js`
 *      re-checks this at RUN time as well, so drift derives nothing rather than
 *      a value the column's CHECK rejects; this guard is what makes the drift
 *      fail CI naming the file instead of silently losing a template;
 *   2. a shape the loader happens to tolerate — validated against the registry's
 *      own JSON Schema, which is what an editor reads too;
 *   3. a type entry written twice — JSON.parse keeps the LAST of two identical
 *      keys and says nothing, so this is checked over the raw text.
 *
 * Every message names tools/crawlers/shared/classifications/context-types.json,
 * because that is the one file to fix.
 */
import { describe, it, expect } from 'vitest';
import Ajv from 'ajv';
import { readFileSync } from 'fs';
import path from 'path';
import { resolveClassificationDir } from '../lib/crawlerDir.js';
import { CONTEXT_CATEGORIES } from './validation.js';
import { CONTEXT_CLASSIFICATION, CONTEXT_CLASSIFICATION_FILE } from './contextClassification.js';

const DIR = resolveClassificationDir();
const FILE = 'tools/crawlers/shared/classifications/context-types.json';
const raw = readFileSync(path.join(DIR, CONTEXT_CLASSIFICATION_FILE), 'utf8');

describe('the classification registry against the closed vocabulary', () => {
  it(`every category it declares is one the database accepts (${FILE})`, () => {
    const unknown = CONTEXT_CLASSIFICATION.categories.map(c => c.key).filter(k => !CONTEXT_CATEGORIES.includes(k));
    expect(unknown, `${FILE} declares categor(ies) the "context-categories" vocabulary does not list — add them to tools/crawlers/shared/vocabularies/context-categories.json or remove them here`).toEqual([]);
  });

  it('is a subset, not an equality: a template with no types yet is allowed to exist', () => {
    // Stated so the guard is never "tightened" into an equality check, which
    // would force every new template to ship with a type on the same day.
    const declared = CONTEXT_CLASSIFICATION.categories.map(c => c.key);
    expect(CONTEXT_CATEGORIES.every(v => typeof v === 'string')).toBe(true);
    expect(declared.every(k => CONTEXT_CATEGORIES.includes(k))).toBe(true);
  });
});

describe('the classification registry against its own schema', () => {
  it(`conforms to classification.schema.json (${FILE})`, () => {
    const schema = JSON.parse(readFileSync(path.join(DIR, 'classification.schema.json'), 'utf8'));
    const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
    const doc = JSON.parse(raw);
    expect(validate(doc) ? [] : validate.errors.map(e => `${e.instancePath} ${e.message}`), FILE).toEqual([]);
    expect(doc.name).toBe('context-types');
  });

  it('refuses a category carrying a colour and a type carrying an icon — presentation stays in code', () => {
    const schema = JSON.parse(readFileSync(path.join(DIR, 'classification.schema.json'), 'utf8'));
    const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
    const base = JSON.parse(raw);
    expect(validate({ ...base, categories: [{ ...base.categories[0], badgeClass: 'bg-blue-600' }, ...base.categories.slice(1)] })).toBe(false);
    expect(validate({ ...base, types: { ...base.types, Department: { category: 'OrganizationalUnit', iconName: 'building' } } })).toBe(false);
  });
});

describe('the classification registry as text', () => {
  it(`declares each type exactly once (${FILE})`, () => {
    // JSON.parse silently keeps the last of two identical keys, so the parsed
    // document cannot show this; the raw text can.
    const body = raw.slice(raw.indexOf('"types"'), raw.indexOf('"uploadUnitKinds"'));
    const declared = [...body.matchAll(/^\s{4}"([^"]+)":/gm)].map(m => m[1]);
    const twice = declared.filter((v, i) => declared.indexOf(v) !== i);
    expect(twice, `${FILE} declares these types more than once; JSON keeps the last one and drops the rest`).toEqual([]);
    expect(declared.sort()).toEqual(Object.keys(CONTEXT_CLASSIFICATION.types).sort());
  });
});
