// The one resolution of the crawler tree, shared by the manifest registry and
// the closed-vocabulary loader. Its whole job is to find the same tree under
// every layout we ship, so each layout is asserted here — the loader then only
// has to read files out of whatever this returns.

import { describe, it, expect } from 'vitest';
import { existsSync } from 'fs';
import path from 'path';
import { resolveCrawlerDir, resolveVocabularyDir, findCrawlerDir, CRAWLER_TREE, CRAWLER_MANIFESTS_DIR } from './crawlerDir.js';

describe('resolveCrawlerDir', () => {
  it('uses CRAWLER_MANIFESTS_DIR verbatim — the Docker image layout (/app/crawlers)', () => {
    expect(resolveCrawlerDir({ CRAWLER_MANIFESTS_DIR: '/app/crawlers' })).toBe('/app/crawlers');
  });

  it('prefers CRAWLER_MANIFESTS_DIR over IA_APP_ROOT', () => {
    expect(resolveCrawlerDir({ CRAWLER_MANIFESTS_DIR: '/app/crawlers', IA_APP_ROOT: '/bundled' })).toBe('/app/crawlers');
  });

  it('derives it from IA_APP_ROOT — the node-launcher layout', () => {
    expect(resolveCrawlerDir({ IA_APP_ROOT: path.join('/bundled', 'tools') }))
      .toBe(path.join('/bundled', 'tools', 'crawlers'));
  });

  it('falls back to the repo checkout, where the manifests really are', () => {
    const dir = resolveCrawlerDir({});
    expect(path.basename(dir)).toBe('crawlers');
    expect(existsSync(path.join(dir, 'mssql', 'crawler.json')), dir).toBe(true);
  });

  it('exports the resolution for the current environment as CRAWLER_MANIFESTS_DIR', () => {
    expect(CRAWLER_MANIFESTS_DIR).toBe(resolveCrawlerDir());
  });
});

// #1879: the fallback used to COUNT directories (../../../../tools/crawlers).
// Inside a Stryker sandbox (app/api/.stryker-tmp/sandbox-*/src/lib/) that count
// lands on app/api/tools/crawlers, which does not exist — and the vocabulary
// loader throws at import, aborting the scope's dry run. The walk-up is asserted
// against that exact depth, not just against the real checkout, because the real
// checkout happens to be right under either rule.
describe('findCrawlerDir walks up instead of counting directories', () => {
  const root = path.join('/checkout');
  const tree = path.join(root, CRAWLER_TREE);
  const onlyTheRealTree = (p) => p === tree;

  it('finds the tree from a sandbox copy nested deeper than the real layout', () => {
    const sandbox = path.join(root, 'app', 'api', '.stryker-tmp', 'sandbox-1234', 'src', 'lib');
    expect(findCrawlerDir(sandbox, onlyTheRealTree)).toBe(tree);
  });

  it('finds it from the real layout too', () => {
    expect(findCrawlerDir(path.join(root, 'app', 'api', 'src', 'lib'), onlyTheRealTree)).toBe(tree);
  });

  it('stops at the first tree it meets, so a nested checkout wins over its parent', () => {
    const inner = path.join(root, 'vendor', 'IdentityAtlas');
    const exists = (p) => p === tree || p === path.join(inner, CRAWLER_TREE);
    expect(findCrawlerDir(path.join(inner, 'app', 'api', 'src'), exists)).toBe(path.join(inner, CRAWLER_TREE));
  });

  it('throws naming the tree and the env vars when there is no checkout above it', () => {
    expect(() => findCrawlerDir(path.join(root, 'app'), () => false))
      .toThrow(/No tools[\\/]crawlers directory at or above/);
    expect(() => findCrawlerDir(path.join(root, 'app'), () => false))
      .toThrow(/CRAWLER_MANIFESTS_DIR or IA_APP_ROOT/);
  });

  it('reaches the committed tree from this file, with no stub at all', () => {
    expect(existsSync(path.join(findCrawlerDir(), 'mssql', 'crawler.json'))).toBe(true);
  });
});

describe('resolveVocabularyDir', () => {
  it('sits under the crawler tree, so both image layouts carry it', () => {
    expect(resolveVocabularyDir({ CRAWLER_MANIFESTS_DIR: '/app/crawlers' }))
      .toBe(path.join('/app', 'crawlers', 'shared', 'vocabularies'));
    expect(resolveVocabularyDir({ IA_APP_ROOT: '/bundled' }))
      .toBe(path.join('/bundled', 'crawlers', 'shared', 'vocabularies'));
  });

  it('finds the committed vocabulary files in the repo checkout', () => {
    expect(existsSync(path.join(resolveVocabularyDir({}), 'principal-types.json'))).toBe(true);
  });
});
