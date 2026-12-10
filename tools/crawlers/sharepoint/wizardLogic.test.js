import { describe, it, expect } from 'vitest';
import {
  normalizeTenantName, certificateKind, canSubmitSharePointCredentials, parseUrlList, buildSharePointConfig, siteScopeLabel,
} from './wizardLogic.js';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----';
const PFX = 'A'.repeat(120);
const TID = '10b6a2c8-41f9-400d-8020-4ca96606899f';
const ok = { tenantId: TID, tenantName: 'contoso', clientId: 'c', certificate: PEM };

describe('normalizeTenantName', () => {
  it('reduces every spelling to the bare tenant name', () => {
    expect(normalizeTenantName('Contoso')).toBe('contoso');
    expect(normalizeTenantName('contoso.sharepoint.com')).toBe('contoso');
    expect(normalizeTenantName('https://contoso.sharepoint.com/sites/hr')).toBe('contoso');
    expect(normalizeTenantName('contoso-admin.sharepoint.com')).toBe('contoso');
  });
  it('returns empty for something that is not a tenant name', () => {
    expect(normalizeTenantName('')).toBe('');
    expect(normalizeTenantName('con toso')).toBe('');
    expect(normalizeTenantName('-contoso')).toBe('');
  });
});

describe('certificateKind', () => {
  it('tells PEM with a key, PEM without one, PFX and junk apart', () => {
    expect(certificateKind(PEM)).toBe('pem');
    expect(certificateKind('-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----')).toBe('pem-incomplete');
    expect(certificateKind(PFX)).toBe('pfx');
    expect(certificateKind('A'.repeat(99))).toBe('unknown');
    expect(certificateKind('not a cert')).toBe('unknown');
    expect(certificateKind('   ')).toBeNull();
  });
});

describe('canSubmitSharePointCredentials', () => {
  it('needs a GUID tenant, a tenant name, a client id and a usable certificate on create', () => {
    expect(canSubmitSharePointCredentials(ok, false)).toBe(true);
    expect(canSubmitSharePointCredentials({ ...ok, certificate: PFX }, false)).toBe(true);
    expect(canSubmitSharePointCredentials({ ...ok, tenantId: 'contoso' }, false)).toBe(false);
    expect(canSubmitSharePointCredentials({ ...ok, tenantName: 'a b' }, false)).toBe(false);
    expect(canSubmitSharePointCredentials({ ...ok, clientId: ' ' }, false)).toBe(false);
    expect(canSubmitSharePointCredentials({ ...ok, certificate: '' }, false)).toBe(false);
  });
  it('keeps the stored certificate on edit, but refuses a broken new one', () => {
    expect(canSubmitSharePointCredentials({ ...ok, certificate: '' }, true)).toBe(true);
    expect(canSubmitSharePointCredentials({ ...ok, certificate: '-----BEGIN CERTIFICATE-----x' }, true)).toBe(false);
    expect(canSubmitSharePointCredentials({ ...ok, certificate: 'junk' }, true)).toBe(false);
  });
});

describe('parseUrlList', () => {
  it('splits on lines and commas and drops trailing slashes', () => {
    expect(parseUrlList('https://a/sites/x/\nhttps://a/sites/y, https://a/sites/z')).toEqual(['https://a/sites/x', 'https://a/sites/y', 'https://a/sites/z']);
    expect(parseUrlList(undefined)).toEqual([]);
  });
});

describe('buildSharePointConfig', () => {
  const form = { ...ok, tenantName: 'https://contoso.sharepoint.com', siteUrls: 'https://c/sites/a/', excludeUrls: '', includeSubsites: true, includeLists: false, includeLimitedAccess: false, password: '', schedules: [] };
  it('normalises fields and includes the certificate only when typed', () => {
    const c = buildSharePointConfig(form);
    expect(c).toMatchObject({ tenantId: TID, tenantName: 'contoso', clientId: 'c', siteUrls: ['https://c/sites/a'], excludeUrls: [], includeSubsites: true, includeLists: false, includeLimitedAccess: false, certificate: PEM });
    expect(c).not.toHaveProperty('password');
    expect(c).not.toHaveProperty('schedules');
    expect(buildSharePointConfig({ ...form, certificate: '  ' })).not.toHaveProperty('certificate');
  });
  it('carries a password and schedules when given', () => {
    const c = buildSharePointConfig({ ...form, password: 'p', schedules: [{ hour: 3 }] });
    expect(c.password).toBe('p');
    expect(c.schedules).toEqual([{ hour: 3 }]);
  });
});

describe('siteScopeLabel', () => {
  it('says all, one or many, and how many are left out', () => {
    expect(siteScopeLabel({})).toBe('All site collections');
    expect(siteScopeLabel({ excludeUrls: ['x', 'y'] })).toBe('All site collections (2 left out)');
    expect(siteScopeLabel({ siteUrls: ['a'] })).toBe('1 site collection');
    expect(siteScopeLabel({ siteUrls: ['a', 'b'] })).toBe('2 site collections');
    expect(siteScopeLabel(null)).toBe('All site collections');
  });
});
