// The crawler-metadata registry: what the Add-Crawler picker and the Admin →
// Experimental tab both read.
//
// Deliberately names no crawler type. The selectors are tested against neutral
// fixtures, and the tests against the REAL discovered registry assert invariants
// that hold whatever this build happens to ship — a crawler type's own identity
// is pinned in its own folder (tools/crawlers/<type>/), which is also what the
// crawler-manifest CI gate requires of anything under app/ui/.
import { describe, it, expect } from 'vitest';
import { CRAWLER_TYPES, buildCrawlerTypes, experimentalCrawlerTypes, selectableCrawlerTypes, crawlerMetaFor } from './crawlerMetaRegistry.js';

describe('buildCrawlerTypes — experimental comes from crawler.json only', () => {
  const meta = (id, extra = {}) => ({ default: { id, name: id, description: id, ...extra } });
  const types = buildCrawlerTypes(
    {
      '../t/flagged/CrawlerMeta.js': meta('flagged'),
      '../t/plain/CrawlerMeta.js': meta('plain'),
      '../t/meta-only/CrawlerMeta.js': meta('meta-only', { experimental: true }),
      '../t/no-manifest/CrawlerMeta.js': meta('no-manifest'),
      '../t/truthy/CrawlerMeta.js': meta('truthy'),
    },
    {
      '../t/flagged/crawler.json': { type: 'flagged', experimental: true },
      '../t/plain/crawler.json': { type: 'plain' },
      '../t/meta-only/crawler.json': { type: 'meta-only', experimental: false },
      '../t/truthy/crawler.json': { type: 'truthy', experimental: 'yes' },
    },
  );
  const byId = Object.fromEntries(types.map(t => [t.id, t]));

  it('marks a type experimental when its own crawler.json says true', () => {
    expect(byId.flagged.experimental).toBe(true);
  });
  it('leaves a type without the manifest flag regular', () => {
    expect(byId.plain.experimental).toBe(false);
  });
  it('ignores a CrawlerMeta.js experimental flag the manifest does not back — the API would allow it', () => {
    expect(byId['meta-only'].experimental).toBe(false);
  });
  it('treats a type with no crawler.json as regular, and only a literal true counts', () => {
    expect(byId['no-manifest'].experimental).toBe(false);
    expect(byId.truthy.experimental).toBe(false);
  });
  it('keeps the CrawlerMeta.js fields and marks every type available', () => {
    expect(byId.flagged).toEqual({ id: 'flagged', name: 'flagged', description: 'flagged', available: true, experimental: true });
  });
});

const FIXTURES = [
  { id: 'stable-one', name: 'Stable One' },
  { id: 'preview-one', name: 'Preview One', experimental: true },
  { id: 'stable-two', name: 'Stable Two' },
];

describe('experimentalCrawlerTypes', () => {
  it('returns only the flagged types', () => {
    expect(experimentalCrawlerTypes(FIXTURES).map(t => t.id)).toEqual(['preview-one']);
  });

  it('returns an empty list when nothing is flagged — the "no experimental crawlers" state', () => {
    expect(experimentalCrawlerTypes(FIXTURES.filter(t => !t.experimental))).toEqual([]);
  });
});

describe('selectableCrawlerTypes', () => {
  it('hides experimental types when the flag is off, keeping every ordinary type', () => {
    expect(selectableCrawlerTypes(false, FIXTURES).map(t => t.id)).toEqual(['stable-one', 'stable-two']);
  });

  it('offers experimental types when the flag is on, in the original order', () => {
    expect(selectableCrawlerTypes(true, FIXTURES).map(t => t.id)).toEqual(['stable-one', 'preview-one', 'stable-two']);
  });

  it('treats a missing flag value as off — the picker must fail closed while /api/features is still loading', () => {
    expect(selectableCrawlerTypes(undefined, FIXTURES).map(t => t.id)).not.toContain('preview-one');
  });
});

describe('crawlerMetaFor', () => {
  it('finds a type by id', () => {
    expect(crawlerMetaFor('preview-one', FIXTURES).name).toBe('Preview One');
  });
  it('returns null for a type with no CrawlerMeta.js', () => {
    expect(crawlerMetaFor('nope', FIXTURES)).toBeNull();
  });
});

describe('the real discovered registry', () => {
  it('discovers every shipped crawler type, each with an id, name and description', () => {
    expect(CRAWLER_TYPES.length).toBeGreaterThan(1);
    for (const t of CRAWLER_TYPES) {
      expect(t.id, JSON.stringify(t)).toBeTruthy();
      expect(t.name, t.id).toBeTruthy();
      expect(t.description, t.id).toBeTruthy();
    }
  });

  // A build may ship zero experimental types, so this asserts
  // only what holds either way. The flag's filtering is covered on FIXTURES above.
  it('every experimental type it reports is one of the discovered types, flagged', () => {
    const experimental = experimentalCrawlerTypes();
    for (const t of experimental) {
      expect(CRAWLER_TYPES).toContain(t);
      expect(t.experimental, t.id).toBe(true);
    }
    expect(experimental).toHaveLength(CRAWLER_TYPES.filter(t => t.experimental).length);
  });

  // crawler.json is the only place experimental status is declared; a copy in
  // CrawlerMeta.js would be ignored and could silently disagree with the API gate.
  it('no CrawlerMeta.js declares experimental — crawler.json is the only source', () => {
    const metas = import.meta.glob('../../../../tools/crawlers/*/CrawlerMeta.js', { eager: true });
    const offenders = Object.entries(metas).filter(([, m]) => 'experimental' in m.default).map(([p]) => p);
    expect(offenders).toEqual([]);
  });

  it('drops exactly the experimental types from the picker when the flag is off', () => {
    const off = selectableCrawlerTypes(false);
    const on = selectableCrawlerTypes(true);
    const experimentalIds = experimentalCrawlerTypes().map(t => t.id);

    expect(on.map(t => t.id)).toEqual(CRAWLER_TYPES.map(t => t.id));
    expect(off).toHaveLength(CRAWLER_TYPES.length - experimentalIds.length);
    // Not merely fewer — none of the dropped ones, and none of the others missing.
    for (const id of experimentalIds) expect(off.map(t => t.id)).not.toContain(id);
    expect(off.length).toBeGreaterThan(0);  // filtered, never emptied
  });
});
