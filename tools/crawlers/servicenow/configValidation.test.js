/**
 * Tests for the servicenow crawler.json configSchema through the manifest-driven
 * validateCrawlerConfig() engine. Runs under the API's vitest.
 */
import { describe, it, expect } from 'vitest';
import { validateCrawlerConfig } from '@api/crawlerManifests.js';

const v = (config) => validateCrawlerConfig('servicenow', config);
const basic = { baseUrl: 'dev12345', authMethod: 'BasicAuth', username: 'svc-ia', password: 'p' };
const oauth = { baseUrl: 'https://dev12345.service-now.com', authMethod: 'OAuth2CC', clientId: 'abc', clientSecret: 's' };

describe('validateCrawlerConfig (servicenow)', () => {
  it('accepts a minimal basic-auth and a minimal OAuth config', () => {
    expect(v(basic)).toBeNull();
    expect(v(oauth)).toBeNull();
  });

  it('accepts the full wizard payload, including a blank anchor field', () => {
    expect(v({
      ...basic, entraAnchorField: '', entraTenantId: '72f988bf-86f1-41af-91ab-2d7cd011db47', systemName: 'Prod SN',
      pageSize: 1000, allowPrivateNetwork: false, allowInsecureHttp: false,
      selectedObjects: { users: true, groups: true, roles: true, groupMembers: true, roleAssignments: false, groupOwners: true, entraLinks: false },
      schedules: [{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0 }],
    })).toBeNull();
  });

  it.each(['baseUrl', 'authMethod'])('requires %s', (field) => {
    const { [field]: _omit, ...rest } = basic;
    expect(v(rest)).toMatch(new RegExp(field));
  });

  it('rejects an empty instance URL', () => {
    expect(v({ ...basic, baseUrl: '' })).toMatch(/baseUrl/);
  });

  it.each(['username', 'password'])('BasicAuth requires %s', (field) => {
    const { [field]: _omit, ...rest } = basic;
    expect(v(rest)).toMatch(new RegExp(field));
  });

  it.each(['clientId', 'clientSecret'])('OAuth2CC requires %s', (field) => {
    const { [field]: _omit, ...rest } = oauth;
    expect(v(rest)).toMatch(new RegExp(field));
  });

  it('does not let OAuth credentials stand in for basic auth, or the other way round', () => {
    expect(v({ ...oauth, authMethod: 'BasicAuth' })).toMatch(/username/);
    expect(v({ ...basic, authMethod: 'OAuth2CC' })).toMatch(/clientId/);
  });

  it('rejects an auth method the crawler does not support', () => {
    expect(v({ ...basic, authMethod: 'ApiToken' })).toMatch(/authMethod/);
  });

  it('accepts a field name as anchor field and rejects anything else', () => {
    expect(v({ ...basic, entraAnchorField: 'u_Entra_ID2' })).toBeNull();
    expect(v({ ...basic, entraAnchorField: 'u_entra.object_id' })).toMatch(/entraAnchorField/);
    expect(v({ ...basic, entraAnchorField: 'u entra' })).toMatch(/entraAnchorField/);
  });

  it('rejects a page size out of range', () => {
    expect(v({ ...basic, pageSize: 99 })).toMatch(/pageSize/);
    expect(v({ ...basic, pageSize: 10001 })).toMatch(/pageSize/);
    expect(v({ ...basic, pageSize: 100 })).toBeNull();
  });
});
