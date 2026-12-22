// The closed vocabularies: the files on disk, how they are loaded, and the
// constants the rest of the API imports from them.
//
// The export-identity block is the acceptance criterion of #1885: moving these
// lists out of validation.js into JSON must not change a single value or its
// order, so each one is asserted against its literal — the value it had before
// the move. A test that compared an export with the JSON file would pass even
// if both had drifted; these literals are the fixed point.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, cpSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import Ajv from 'ajv';
import { resolveVocabularyDir } from '../lib/crawlerDir.js';
import { vocabulary, VOCABULARY_NAMES } from './vocabularies.js';
import {
  PRINCIPAL_TYPES, ASSIGNMENT_TYPES, ASSIGNMENT_ORIGINS, RELATIONSHIP_TYPES,
  PRINCIPAL_RELATIONSHIP_TYPES, CONTEXT_VARIANTS, CONTEXT_TARGET_TYPES,
  CONTEXT_MEMBER_ADDED_BY, CONTEXT_CATEGORIES, CONTEXT_ROLE_TYPES, CONTEXT_RELATIONSHIP_TYPES,
} from './validation.js';

const VOCAB_DIR = resolveVocabularyDir();
const read = name => JSON.parse(readFileSync(path.join(VOCAB_DIR, `${name}.json`), 'utf8'));

/** A copy of the shipped vocabulary directory, laid out like the Docker image. */
function imageLayout() {
  const root = mkdtempSync(path.join(tmpdir(), 'ia-vocab-'));
  const crawlers = path.join(root, 'app', 'crawlers');
  mkdirSync(path.join(crawlers, 'shared'), { recursive: true });
  cpSync(VOCAB_DIR, path.join(crawlers, 'shared', 'vocabularies'), { recursive: true });
  return { root, crawlers };
}

/** Load vocabularies.js fresh against a given crawler tree. */
async function loadFrom(crawlerDir, module = './vocabularies.js') {
  vi.resetModules();
  vi.stubEnv('CRAWLER_MANIFESTS_DIR', crawlerDir);
  return import(module);
}

const tmpRoots = [];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  while (tmpRoots.length) rmSync(tmpRoots.pop(), { recursive: true, force: true });
});

describe('exported constants are unchanged by moving the lists to JSON', () => {
  it('PRINCIPAL_TYPES', () => {
    expect(PRINCIPAL_TYPES).toEqual(['User', 'ServicePrincipal', 'ManagedIdentity', 'WorkloadIdentity', 'AIAgent', 'ExternalUser', 'SharedMailbox', 'MachineAccount']);
  });

  it('ASSIGNMENT_TYPES and ASSIGNMENT_ORIGINS', () => {
    expect(ASSIGNMENT_TYPES).toEqual(['Direct', 'Indirect', 'Eligible']);
    expect(ASSIGNMENT_ORIGINS).toEqual(['Automatic', 'Requested', 'Discovered']);
  });

  it('RELATIONSHIP_TYPES and PRINCIPAL_RELATIONSHIP_TYPES', () => {
    expect(RELATIONSHIP_TYPES).toEqual(['Contains', 'GrantsAccessTo', 'DelegatesScope', 'HasAppRole', 'HasOwnership', 'HasAppOwnership', 'HasApplicationPermission', 'SyncedFrom']);
    expect(PRINCIPAL_RELATIONSHIP_TYPES).toEqual(['Owner', 'Sponsor', 'SyncedFrom']);
  });

  it('the closed context lists', () => {
    expect(CONTEXT_VARIANTS).toEqual(['synced', 'generated', 'manual']);
    expect(CONTEXT_TARGET_TYPES).toEqual(['Identity', 'Resource', 'Principal']);
    expect(CONTEXT_MEMBER_ADDED_BY).toEqual(['sync', 'algorithm', 'analyst', 'sourceOwner']);
    expect(CONTEXT_CATEGORIES).toEqual(['OrganizationalUnit', 'LogicalApplication', 'Tag', 'Segment', 'Catalog']);
    expect(CONTEXT_ROLE_TYPES).toEqual(['Accountable', 'Responsible']);
    expect(CONTEXT_RELATIONSHIP_TYPES).toEqual(['SameUnitAs']);
  });

  it('every export is the vocabulary of the same name — no second list in the code', () => {
    expect(PRINCIPAL_TYPES).toBe(vocabulary('principal-types'));
    expect(ASSIGNMENT_TYPES).toBe(vocabulary('assignment-types'));
    expect(ASSIGNMENT_ORIGINS).toBe(vocabulary('assignment-origins'));
    expect(RELATIONSHIP_TYPES).toBe(vocabulary('relationship-types'));
    expect(PRINCIPAL_RELATIONSHIP_TYPES).toBe(vocabulary('principal-relationship-types'));
    expect(CONTEXT_VARIANTS).toBe(vocabulary('context-variants'));
    expect(CONTEXT_TARGET_TYPES).toBe(vocabulary('context-target-types'));
    expect(CONTEXT_MEMBER_ADDED_BY).toBe(vocabulary('context-member-added-by'));
    expect(CONTEXT_CATEGORIES).toBe(vocabulary('context-categories'));
    expect(CONTEXT_ROLE_TYPES).toBe(vocabulary('context-role-types'));
    expect(CONTEXT_RELATIONSHIP_TYPES).toBe(vocabulary('context-relationship-types'));
  });
});

describe('the committed vocabulary files', () => {
  it('are exactly the lists the loader expects — no orphan file, no missing one', () => {
    const onDisk = readdirSync(VOCAB_DIR)
      .filter(f => f.endsWith('.json') && f !== 'vocabulary.schema.json')
      .map(f => f.replace(/\.json$/, ''))
      .sort();
    expect(onDisk).toEqual([...VOCABULARY_NAMES].sort());
  });

  it('each conform to vocabulary.schema.json, with the file name as the list name', () => {
    const schema = JSON.parse(readFileSync(path.join(VOCAB_DIR, 'vocabulary.schema.json'), 'utf8'));
    const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
    for (const name of VOCABULARY_NAMES) {
      const doc = read(name);
      expect(validate(doc) ? [] : validate.errors.map(e => `${e.instancePath} ${e.message}`), name).toEqual([]);
      expect(doc.name, name).toBe(name);
    }
  });

  it('the schema requires a value on every entry and refuses an unknown field', () => {
    const schema = JSON.parse(readFileSync(path.join(VOCAB_DIR, 'vocabulary.schema.json'), 'utf8'));
    const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
    const doc = v => ({ name: 'test-list', description: 'A list.', values: v });
    expect(validate(doc([{ value: 'A', label: 'Ay', word: 'an ay', icon: 'a', badge: 'service', chip: 'service', tab: false, nonHuman: true, riskClass: 'agent', description: 'first' }]))).toBe(true);
    expect(validate(doc([{ label: 'no value' }]))).toBe(false);
    expect(validate(doc([{ value: 'A', wat: 1 }]))).toBe(false);
    // `color` was replaced by badge/chip in #1887 — a stale key must not pass
    // as "presentation we happen to ignore".
    expect(validate(doc([{ value: 'A', color: 'blue' }]))).toBe(false);
    // riskClass is a closed pair, so a typo fails here rather than silently
    // scoring an agent with the user classifiers.
    expect(validate(doc([{ value: 'A', riskClass: 'robot' }]))).toBe(false);
    expect(validate(doc([{ value: 'A', nonHuman: 'yes' }]))).toBe(false);
    expect(validate(doc([]))).toBe(false);
    expect(validate({ name: 'test-list', values: [{ value: 'A' }] })).toBe(false);
  });
});

describe('vocabulary()', () => {
  it('throws for a name that is not a list', () => {
    expect(() => vocabulary('no-such-list')).toThrow(/Unknown closed vocabulary "no-such-list"/);
  });

  it('throws for an inherited property name (SEC-2026-09 L-15)', () => {
    expect(() => vocabulary('constructor')).toThrow(/Unknown closed vocabulary/);
    expect(() => vocabulary('__proto__')).toThrow(/Unknown closed vocabulary/);
  });
});

// The API must not start against a vocabulary it cannot read: validating ingest
// records against an empty list would reject every record. So the loader throws
// at module init, naming the file, rather than warning and carrying on.
describe('fail-hard loading', () => {
  const brokenTree = (mutate) => {
    const { root, crawlers } = imageLayout();
    tmpRoots.push(root);
    mutate(path.join(crawlers, 'shared', 'vocabularies'));
    return crawlers;
  };

  it('throws when the vocabulary directory is not there at all', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ia-vocab-empty-'));
    tmpRoots.push(root);
    await expect(loadFrom(root)).rejects.toThrow(/principal-types.*could not be read/s);
  });

  it('throws naming the file when one listed file is missing', async () => {
    const crawlers = brokenTree(dir => rmSync(path.join(dir, 'context-role-types.json')));
    await expect(loadFrom(crawlers)).rejects.toThrow(/could not be read.*context-role-types\.json/s);
  });

  it('throws naming the file when one holds invalid JSON', async () => {
    const crawlers = brokenTree(dir => writeFileSync(path.join(dir, 'assignment-types.json'), '{ "values": [ '));
    await expect(loadFrom(crawlers)).rejects.toThrow(/assignment-types\.json/);
  });

  it('throws when a file has no values, or an entry without a value', async () => {
    const empty = brokenTree(dir => writeFileSync(path.join(dir, 'context-variants.json'), JSON.stringify({ name: 'context-variants', description: 'x', values: [] })));
    await expect(loadFrom(empty)).rejects.toThrow(/context-variants.*malformed/s);

    const noValue = brokenTree(dir => writeFileSync(path.join(dir, 'context-variants.json'), JSON.stringify({ values: [{ label: 'Synced' }] })));
    await expect(loadFrom(noValue)).rejects.toThrow(/context-variants.*malformed/s);
  });

  it('throws when a file lists the same value twice', async () => {
    const crawlers = brokenTree(dir => writeFileSync(path.join(dir, 'assignment-types.json'), JSON.stringify({ values: [{ value: 'Direct' }, { value: 'Direct' }] })));
    await expect(loadFrom(crawlers)).rejects.toThrow(/lists "Direct" twice/);
  });

  it('propagates out of validation.js, so the API cannot start without its vocabularies', async () => {
    const crawlers = brokenTree(dir => rmSync(path.join(dir, 'principal-types.json')));
    await expect(loadFrom(crawlers, './validation.js')).rejects.toThrow(/principal-types\.json/);
  });
});

// Both images ship tools/crawlers/: the worker image copies the tree as-is, the
// API image copies it to /app/crawlers and deletes only *.ps1, so the JSON
// survives. The loader has to find it under either.
describe('image layout', () => {
  it('loads the same values from a copied /app/crawlers tree', async () => {
    const { root, crawlers } = imageLayout();
    tmpRoots.push(root);
    const loaded = await loadFrom(crawlers);
    for (const name of VOCABULARY_NAMES) {
      expect(loaded.vocabulary(name), name).toEqual(vocabulary(name));
    }
  });
});
