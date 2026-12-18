// Crawler display metadata, auto-discovered by naming convention:
//   tools/crawlers/{type}/CrawlerMeta.js → { id, name, description, ... }
// Adding a crawler type never requires editing this file.
//
// Deliberately separate from the ConfigWizard.jsx / Summary.jsx globs in
// CrawlersPage: a component that only needs the metadata (Admin → Experimental)
// should not pull every wizard module into its bundle.

const _crawlerMetaModules = import.meta.glob('../../../../tools/crawlers/*/CrawlerMeta.js', { eager: true });

// Experimental status is declared ONCE, in the type's crawler.json — the same flag
// the API reads (crawlerManifests.isExperimentalType) to refuse a new config while
// the `experimentalCrawlers` feature flag is off. The picker filter and the badge
// derive it from there, so the two layers cannot disagree.
const _manifestModules = import.meta.glob('../../../../tools/crawlers/*/crawler.json', { eager: true, import: 'default' });

const folderOf = path => path.slice(0, path.lastIndexOf('/'));

// Pure so it can be tested against fixtures: pairs each CrawlerMeta.js with the
// crawler.json in the same folder and takes `experimental` from the manifest only.
export function buildCrawlerTypes(metaModules, manifestModules) {
  const experimentalByFolder = new Map(
    Object.entries(manifestModules).map(([path, manifest]) => [folderOf(path), manifest?.experimental === true]),
  );
  return Object.entries(metaModules).map(([path, m]) => {
    const { experimental: _ignored, ...meta } = m.default;
    return { ...meta, available: true, experimental: experimentalByFolder.get(folderOf(path)) ?? false };
  });
}

export const CRAWLER_TYPES = buildCrawlerTypes(_crawlerMetaModules, _manifestModules);

// Crawler types flagged `"experimental": true` in their crawler.json — built and
// tested, but only lightly exercised against real-world endpoints. Shown on the
// Admin → Experimental tab so an operator can see exactly what the flag covers.
export function experimentalCrawlerTypes(types = CRAWLER_TYPES) {
  return types.filter(t => t.experimental);
}

// The types offered in the Add-Crawler picker. Experimental types appear only
// while the `experimentalCrawlers` feature flag is on. This is a UI filter only
// — POST /api/admin/crawler-configs enforces the same rule server-side, and an
// already-configured experimental crawler keeps working with the flag off.
export function selectableCrawlerTypes(experimentalEnabled, types = CRAWLER_TYPES) {
  return types.filter(t => !t.experimental || experimentalEnabled);
}

export function crawlerMetaFor(crawlerType, types = CRAWLER_TYPES) {
  return types.find(t => t.id === crawlerType) || null;
}
