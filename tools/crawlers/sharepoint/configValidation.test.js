/**
 * sharepoint's crawler.json configSchema, through the manifest-driven validator.
 */
import { describe, it, expect } from 'vitest';
import { validateCrawlerConfig } from '@api/crawlerManifests.js';

const v = (config) => validateCrawlerConfig('sharepoint', config);
const base = { tenantId: 't', tenantName: 'contoso', clientId: 'c', certificate: 'PEM' };

describe('validateCrawlerConfig (sharepoint)', () => {
  it('is valid with tenantId, tenantName, clientId and a certificate', () => {
    expect(v(base)).toBeNull();
  });
  it.each(['tenantId', 'tenantName', 'clientId', 'certificate'])('errors without %s', (field) => {
    const c = { ...base };
    delete c[field];
    expect(v(c)).toMatch(new RegExp(field));
  });
  it('accepts the optional scoping fields', () => {
    expect(v({ ...base, siteUrls: ['https://c/sites/a'], excludeUrls: [], includeSubsites: false, includeLists: true, includeLimitedAccess: true, maxSubsiteDepth: 3 })).toBeNull();
  });
  it('errors when siteUrls is not an array or the depth is out of range', () => {
    expect(v({ ...base, siteUrls: 'https://c' })).toMatch(/siteUrls/);
    expect(v({ ...base, maxSubsiteDepth: 0 })).toMatch(/maxSubsiteDepth/);
  });
});
