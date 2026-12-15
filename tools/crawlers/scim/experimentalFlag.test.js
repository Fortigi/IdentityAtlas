// SCIM graduated from EXPERIMENTAL to a regular crawler. Experimental status is
// declared once, as `"experimental": true` in crawler.json: the API reads it
// (crawlerManifests.isExperimentalType → a 403 from POST /api/admin/crawler-configs)
// and so does the UI (crawlerMetaRegistry → the Add-Crawler picker filter and the
// Experimental badge). This pins that the flag is gone, and that CrawlerMeta.js
// does not carry a stale copy of it either.
//
// Lives here, not in app/ui/ or app/api/src/, because it is specific to one
// crawler type — see tools/crawlers/CLAUDE.md and the crawler-manifest CI gate.
import { describe, it, expect } from 'vitest';
import manifest from './crawler.json';
import meta from './CrawlerMeta.js';

describe('SCIM is a regular (non-experimental) crawler', () => {
  it('crawler.json no longer gates it', () => {
    expect(manifest.type).toBe('scim');
    expect(manifest).not.toHaveProperty('experimental');
  });

  it('CrawlerMeta.js carries no experimental copy', () => {
    expect(meta.id).toBe('scim');
    expect(meta).not.toHaveProperty('experimental');
  });
});
