/**
 * Tests for the fileshare crawler.json configSchema through the manifest-driven
 * validateCrawlerConfig() engine. Runs under the API's vitest.
 */
import { describe, it, expect } from 'vitest';
import { validateCrawlerConfig } from '@api/crawlerManifests.js';

const v = (config) => validateCrawlerConfig('fileshare', config);
const minimal = { host: 'fs01.corp.local', username: 'CORP\\reader', password: 'p' };

describe('validateCrawlerConfig (fileshare)', () => {
  it('accepts a minimal config', () => {
    expect(v(minimal)).toBeNull();
  });

  it('accepts the full wizard payload', () => {
    expect(v({
      ...minimal, domain: 'CORP', directoryBaseDn: 'DC=corp,DC=local', includeShares: ['Finance'], excludeShares: ['NETLOGON'],
      includeHiddenShares: false, maxDepth: 4, maxFolders: 5000, excludeTrusteeSids: ['S-1-5-21-1-2-3-1105'], systemName: 'FS01',
      schedules: [{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0 }],
    })).toBeNull();
  });

  it.each(['host', 'username', 'password'])('requires %s', (field) => {
    const { [field]: _omit, ...rest } = minimal;
    expect(v(rest)).toMatch(new RegExp(field));
  });

  it('rejects a depth and a folder limit out of range', () => {
    expect(v({ ...minimal, maxDepth: 33 })).toMatch(/maxDepth/);
    expect(v({ ...minimal, maxDepth: -1 })).toMatch(/maxDepth/);
    expect(v({ ...minimal, maxFolders: 0 })).toMatch(/maxFolders/);
  });

  it('rejects an empty host', () => {
    expect(v({ ...minimal, host: '' })).toMatch(/host/);
  });
});
