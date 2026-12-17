/**
 * Tolerance: every OTHER reader of a crawler.json still reads a manifest that
 * carries a `{"$vocab": "<list>"}` marker (#1885).
 *
 * Only the API's manifest registry expands markers. A marker is ordinary JSON,
 * so no other reader has to learn what one means — but "has to" is not "does",
 * and the readers are spread over four languages. This file covers the two that
 * are JavaScript:
 *   - app/api/src/ontology/checks/crawlers.js, via the registry that feeds it;
 *   - the `crawler-manifest` completeness gate in .github/workflows/pr.yml,
 *     which reads each manifest with `node -e "require('./<path>').type"`.
 * The PowerShell readers are covered in test/unit/Dispatcher.Tests.ps1
 * (setup/IdentityAtlas.psm1, setup/docker/Invoke-CrawlerJob.ps1) and
 * test/unit/PesterShards.Tests.ps1 (tools/pester/PesterShards.ps1); the shell
 * one in test/ci-scripts/test-crawler-scope.sh.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { loadRegistry } from './ontology/registry.js';
import { checkCrawlerTypes } from './ontology/checks/crawlers.js';
import { loadOntology } from './ontology/cli.js';
import { CRAWLER_MANIFESTS_DIR } from './lib/crawlerDir.js';

/** Every shipped manifest, as the file on disk: [path, raw text]. */
const manifests = readdirSync(CRAWLER_MANIFESTS_DIR, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => path.join(CRAWLER_MANIFESTS_DIR, d.name, 'crawler.json'))
  .flatMap(p => { try { return [[p, readFileSync(p, 'utf8')]]; } catch { return []; } });

const marked = manifests.filter(([, text]) => text.includes('"$vocab"'));

describe('readers of a manifest that references a vocabulary', () => {
  it('there is something to be tolerant of', () => {
    expect(marked.length, 'manifests carrying a $vocab marker').toBeGreaterThan(0);
  });

  // The gate reads the manifest as a CommonJS JSON module and takes `.type`,
  // then uses that type to scan for stray files and hardcoded type strings. A
  // marker it could not parse would make `type` empty and silently skip the
  // crawler's completeness checks — the gate `continue`s on an empty type.
  it('pr.yml\'s require() read still yields the crawler type', () => {
    const require = createRequire(import.meta.url);
    for (const [p, text] of marked) {
      // eslint-disable-next-line security/detect-non-literal-require -- the path is a manifest this repository ships, enumerated above, never input
      const type = require(p).type;
      expect(type, p).toBe(JSON.parse(text).type);
      expect(type, p).toMatch(/^[a-z][a-z0-9-]*$/);
    }
  });

  // The ontology check reads `emits` out of the loaded registry. Expansion only
  // ever touches a marker, and `emits` never holds one — so the check sees the
  // same declaration the file states, and has no finding about it.
  it('the ontology crawler check sees the manifests\' own emits, marker-free', () => {
    const registry = loadRegistry();
    const byType = new Map(registry.crawlers.map(c => [c.type, c]));
    for (const [p, text] of marked) {
      const onDisk = JSON.parse(text);
      const seen = byType.get(onDisk.type);
      expect(seen, p).toBeDefined();
      expect(seen.emits, p).toEqual(onDisk.emits);
      expect(JSON.stringify(seen), p).not.toContain('$vocab');
    }
    const { model } = loadOntology();
    expect(checkCrawlerTypes(model, registry)).toEqual([]);
  });
});
