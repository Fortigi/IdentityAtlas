/**
 * `$vocab` markers in crawler manifests — the single expansion point.
 *
 * A crawler config schema references a closed vocabulary instead of copying it:
 * `"enum": {"$vocab": "principal-types"}`. The registry expands it while
 * loading the manifest, before ajv compiles the schema, so every other reader
 * of a manifest — the PowerShell dispatcher, the SDK, the ontology checks, the
 * CI scripts — only ever sees ordinary JSON, and no second place has to know
 * what a marker means (#1695 D1/D6).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, readdirSync, cpSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

vi.mock('./secrets/crawlerSecrets.js', () => ({
  vaultedConfigFields: vi.fn(),
  CONFIG_SECRET_FIELDS: ['clientSecret', 'password', 'apiToken', 'cookieString'],
}));

import { expandVocabularyMarkers, _crawlerManifests, validateCrawlerConfig } from './crawlerManifests.js';
import { vocabulary } from './ingest/vocabularies.js';
import { CRAWLER_MANIFESTS_DIR, resolveVocabularyDir } from './lib/crawlerDir.js';

const manifestPaths = () => readdirSync(CRAWLER_MANIFESTS_DIR, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => path.join(CRAWLER_MANIFESTS_DIR, d.name, 'crawler.json'))
  .filter(p => { try { readFileSync(p); return true; } catch { return false; } });

const tmpRoots = [];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  while (tmpRoots.length) rmSync(tmpRoots.pop(), { recursive: true, force: true });
});

describe('expandVocabularyMarkers', () => {
  it('replaces a marker with the whole list, in canonical order', () => {
    expect(expandVocabularyMarkers({ enum: { $vocab: 'context-target-types' } }))
      .toEqual({ enum: ['Identity', 'Resource', 'Principal', 'System'] });
  });

  it('keeps the marked property\'s siblings — its default and description survive', () => {
    expect(expandVocabularyMarkers({
      principalType: { type: 'string', enum: { $vocab: 'principal-types' }, default: 'User', description: 'why' },
    })).toEqual({
      principalType: { type: 'string', enum: vocabulary('principal-types'), default: 'User', description: 'why' },
    });
  });

  it('expands every marker, however deeply nested, and through arrays', () => {
    const expanded = expandVocabularyMarkers({
      properties: { a: { items: { properties: { t: { enum: { $vocab: 'assignment-types' } } } } } },
      allOf: [{ then: { properties: { o: { enum: { $vocab: 'assignment-origins' } } } } }],
    });
    expect(expanded.properties.a.items.properties.t.enum).toEqual(['Direct', 'Indirect', 'Eligible']);
    expect(expanded.allOf[0].then.properties.o.enum).toEqual(['Automatic', 'Requested', 'Discovered']);
  });

  it('hands back a manifest with no markers unchanged', () => {
    // Scalars, nulls and empty containers pass through untouched.
    expect(expandVocabularyMarkers({ a: null, b: 0, c: false, d: [], e: {}, f: 'x' }))
      .toEqual({ a: null, b: 0, c: false, d: [], e: {}, f: 'x' });
  });

  // The majority of the manifests carry no marker at all, and this change must
  // be a no-op for every one of them — not merely "deep-equal", which cannot see
  // a reordered object. Re-serializing the walked manifest has to give back the
  // SAME BYTES the file's own JSON round-trip gives, so key order, numeric
  // formatting and empty containers are all pinned.
  it('loads a manifest without markers byte-identically', () => {
    const unmarked = manifestPaths()
      .map(p => ({ p, parsed: JSON.parse(readFileSync(p, 'utf8')) }))
      .filter(({ parsed }) => !JSON.stringify(parsed).includes('$vocab'));
    expect(unmarked.length, 'the manifests that were left alone').toBeGreaterThan(0);
    for (const { p, parsed } of unmarked) {
      expect(JSON.stringify(expandVocabularyMarkers(parsed)), p).toBe(JSON.stringify(parsed));
    }
  });

  it('keeps the key order of a marked manifest, replacing only the marker', () => {
    const manifest = { type: 't', configSchema: { properties: { p: { type: 'string', enum: { $vocab: 'context-role-types' }, default: 'Responsible' } } }, emits: { open: [] } };
    expect(JSON.stringify(expandVocabularyMarkers(manifest)))
      .toBe(JSON.stringify(manifest).replace('{"$vocab":"context-role-types"}', '["Accountable","Responsible"]'));
  });

  it('copies rather than aliases the list, so one manifest cannot mutate the vocabulary', () => {
    const expanded = expandVocabularyMarkers({ enum: { $vocab: 'assignment-types' } });
    expect(expanded.enum).not.toBe(vocabulary('assignment-types'));
    expanded.enum.push('Owner');
    expect(vocabulary('assignment-types')).toEqual(['Direct', 'Indirect', 'Eligible']);
  });

  it('throws for a marker naming no list', () => {
    expect(() => expandVocabularyMarkers({ enum: { $vocab: 'no-such-list' } }))
      .toThrow(/Unknown closed vocabulary "no-such-list"/);
  });

  it('throws for a marker that is not exactly {"$vocab": "<list>"}', () => {
    expect(() => expandVocabularyMarkers({ enum: { $vocab: 'principal-types', extra: 1 } })).toThrow(/\$vocab marker/);
    expect(() => expandVocabularyMarkers({ enum: { $vocab: ['principal-types'] } })).toThrow(/\$vocab marker/);
  });
});

describe('the shipped manifests', () => {
  const raw = manifestPaths().map(p => ({ p, text: readFileSync(p, 'utf8') }));

  it('reference the vocabularies rather than copying them', () => {
    // Guard against a vacuous pass: the conversions #1885 promised are on disk.
    const markers = raw.flatMap(({ p, text }) => [...text.matchAll(/"\$vocab"\s*:\s*"([^"]+)"/g)].map(m => ({ type: path.basename(path.dirname(p)), list: m[1] })));
    expect(markers.length).toBeGreaterThanOrEqual(6);
    for (const { list, type } of markers) expect(() => vocabulary(list), `${type} → ${list}`).not.toThrow();
  });

  it('carry no literal copy of a closed list any more', () => {
    const copies = [];
    for (const { p, text } of raw) {
      const manifest = JSON.parse(text);
      const walk = (node) => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (!node || typeof node !== 'object') return;
        for (const [key, value] of Object.entries(node)) {
          if (key === 'enum' && Array.isArray(value)) {
            const match = ['principal-types', 'assignment-types', 'context-target-types', 'relationship-types']
              .find(list => vocabulary(list).length === value.length && vocabulary(list).every(v => value.includes(v)));
            if (match) copies.push(`${path.basename(path.dirname(p))}: a full copy of ${match}`);
          }
          walk(value);
        }
      };
      walk(manifest);
    }
    expect(copies).toEqual([]);
  });

  it('are loaded with every marker already expanded — nothing downstream sees one', () => {
    expect(JSON.stringify(_crawlerManifests)).not.toContain('$vocab');
  });
});

// Validation equivalence: the compiled schema gives the same verdicts it gave
// when the list was written out in the manifest.
describe('the expanded schema validates exactly as the literal copy did', () => {
  const query = { name: 'q', target: 'principals', sql: 'SELECT 1' };
  const config = extra => ({ server: 's', database: 'd', username: 'u', password: 'p', queries: [{ ...query, ...extra }] });

  it('accepts every value of the list, including the most recently added one', () => {
    for (const principalType of vocabulary('principal-types')) {
      expect(validateCrawlerConfig('mssql', config({ principalType })), principalType).toBeNull();
    }
  });

  it('still rejects a value outside the list', () => {
    expect(validateCrawlerConfig('mssql', config({ principalType: 'Robot' }))).toMatch(/principalType/);
    expect(validateCrawlerConfig('mssql', config({ target: 'contexts', contextType: 'App', targetType: 'Sausage' }))).toMatch(/targetType/);
    expect(validateCrawlerConfig('mssql', config({ target: 'context-members', memberType: 'Sausage' }))).toMatch(/memberType/);
    expect(validateCrawlerConfig('mssql', config({ target: 'assignments', assignmentType: 'Owner' }))).toMatch(/assignmentType/);
  });

  it('leaves a deliberate subset alone — relationshipType is still the two the crawler writes', () => {
    expect(validateCrawlerConfig('mssql', config({ target: 'relationships', relationshipType: 'GrantsAccessTo' }))).toBeNull();
    expect(validateCrawlerConfig('mssql', config({ target: 'relationships', relationshipType: 'HasAppRole' }))).toMatch(/relationshipType/);
  });
});

// An unknown marker is a broken manifest, and a broken manifest has always been
// skipped with a warning rather than taking the whole registry down with it.
describe('a manifest with an unknown marker', () => {
  function treeWith(manifests) {
    const root = mkdtempSync(path.join(tmpdir(), 'ia-manifests-'));
    tmpRoots.push(root);
    mkdirSync(path.join(root, 'shared'), { recursive: true });
    cpSync(resolveVocabularyDir(), path.join(root, 'shared', 'vocabularies'), { recursive: true });
    for (const [type, manifest] of Object.entries(manifests)) {
      mkdirSync(path.join(root, type));
      writeFileSync(path.join(root, type, 'crawler.json'), JSON.stringify(manifest));
    }
    return root;
  }

  it('is skipped with a warning, and the other manifests still load', async () => {
    const root = treeWith({
      broken: { type: 'broken', configSchema: { type: 'object', properties: { p: { enum: { $vocab: 'no-such-list' } } } } },
      sound: { type: 'sound', configSchema: { type: 'object', properties: { p: { enum: { $vocab: 'principal-types' } } } } },
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      vi.resetModules();
      vi.stubEnv('CRAWLER_MANIFESTS_DIR', root);
      const registry = await import('./crawlerManifests.js');
      expect(registry.VALID_JOB_TYPES).toEqual(['sound']);
      expect(registry.validateCrawlerConfig('sound', { p: 'MachineAccount' })).toBeNull();
      expect(registry.validateCrawlerConfig('sound', { p: 'Robot' })).toMatch(/p/);
      expect(warn.mock.calls.flat().join('\n')).toMatch(/broken.*crawler\.json.*no-such-list/s);
    } finally {
      warn.mockRestore();
    }
  });
});
