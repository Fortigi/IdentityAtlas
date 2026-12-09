/**
 * Tests for the ldap crawler.json configSchema through the manifest-driven
 * validateCrawlerConfig() engine. Runs under the API's vitest.
 */
import { describe, it, expect } from 'vitest';
import { validateCrawlerConfig } from '@api/crawlerManifests.js';
import manifest from './crawler.json';

const v = (config) => validateCrawlerConfig('ldap', config);
const minimal = { host: 'dc01.corp.local', baseDn: 'DC=corp,DC=local', username: 'reader@corp.local', password: 'p' };

describe('validateCrawlerConfig (ldap)', () => {
  it('accepts a minimal config', () => {
    expect(v(minimal)).toBeNull();
  });

  it('accepts the full wizard payload', () => {
    expect(v({
      ...minimal, port: 636, security: 'ldaps', caCertificate: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
      skipCertificateValidation: false, systemName: 'Corp AD', pageSize: 500, timeoutSeconds: 120,
      selectedObjects: { users: true, computers: false, groups: true, groupMembers: true, groupOwners: false },
      schedules: [{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0 }],
    })).toBeNull();
  });

  it.each(['host', 'baseDn', 'username', 'password'])('requires %s', (field) => {
    const { [field]: _omit, ...rest } = minimal;
    expect(v(rest)).toMatch(new RegExp(field));
  });

  it('rejects an unknown security mode', () => {
    expect(v({ ...minimal, security: 'ssl' })).toMatch(/security/);
  });

  it('rejects a port and a page size out of range', () => {
    expect(v({ ...minimal, port: 70000 })).toMatch(/port/);
    expect(v({ ...minimal, pageSize: 10 })).toMatch(/pageSize/);
  });
});

describe('ldap manifest post-sync hooks', () => {
  // Without accountCorrelation an AD account never joins the person it belongs to,
  // and without buildContexts the OU tree is never derived: both shipped missing once.
  it('runs account correlation and the context plugins after a sync', () => {
    expect(manifest.postSyncHooks).toEqual(['buildContexts', 'accountCorrelation']);
  });
});
