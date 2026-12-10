import { describe, it, expect } from 'vitest';
import {
  normalizeTenantName, certificateKind, canSubmitSharePointCredentials, parseUrlList, buildSharePointConfig, siteScopeLabel,
  urlUnder, siteScopeState, siteMark, toggleSiteMark, scopeFromForm, scopeToForm, filterSites, unlistedUrls, discoveryConfig,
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
    expect(siteScopeLabel({ siteUrls: ['a'] })).toBe('1 site and the subsites below it');
    expect(siteScopeLabel({ siteUrls: ['a', 'b'], excludeUrls: ['c'] })).toBe('2 sites and the subsites below them (1 left out)');
    expect(siteScopeLabel(null)).toBe('All site collections');
  });
});

const HR = 'https://c.sharepoint.com/sites/hr';

describe('urlUnder', () => {
  it('matches the URL itself and what is below it, on whole path segments, ignoring case and slashes', () => {
    expect(urlUnder(HR, `${HR}/`)).toBe(true);
    expect(urlUnder(`${HR}/Payroll`, HR.toUpperCase())).toBe(true);
    expect(urlUnder(`${HR}x`, HR)).toBe(false);
    expect(urlUnder(HR, `${HR}/payroll`)).toBe(false);
    expect(urlUnder(HR, '')).toBe(false);
  });
});

describe('siteScopeState', () => {
  it('reads everything when nothing is included', () => {
    expect(siteScopeState(`${HR}/payroll`)).toBe('read');
  });
  it('reads what is included and below it, and passes through the sites above an included subsite', () => {
    const inc = [`${HR}/payroll`];
    expect(siteScopeState(`${HR}/payroll/2026`, inc)).toBe('read');
    expect(siteScopeState(HR, inc)).toBe('path');
    expect(siteScopeState(`${HR}/recruitment`, inc)).toBe('skip');
    expect(siteScopeState(`${HR}/pay`, inc)).toBe('skip');
  });
  it('lets an exclude win over an include, below it too', () => {
    expect(siteScopeState(`${HR}/payroll/2026`, [HR], [`${HR}/payroll`])).toBe('skip');
    expect(siteScopeState(`${HR}/recruitment`, [HR], [`${HR}/payroll`])).toBe('read');
  });
});

describe('siteMark / toggleSiteMark', () => {
  it('sets a mark, moves it between the lists, and clears it on a second click', () => {
    let s = toggleSiteMark({ include: [], exclude: [] }, HR, 'include');
    expect(s).toEqual({ include: [HR], exclude: [] });
    expect(siteMark(`${HR}/`, s.include, s.exclude)).toBe('include');
    s = toggleSiteMark(s, HR, 'exclude');
    expect(s).toEqual({ include: [], exclude: [HR] });
    expect(siteMark(HR, s.include, s.exclude)).toBe('exclude');
    s = toggleSiteMark(s, HR.toUpperCase(), 'exclude');
    expect(s).toEqual({ include: [], exclude: [] });
    expect(siteMark(HR)).toBeNull();
  });
  it('leaves the other marks alone', () => {
    const s = toggleSiteMark({ include: ['a'], exclude: ['b'] }, HR, 'include');
    expect(s).toEqual({ include: ['a', HR], exclude: ['b'] });
    expect(toggleSiteMark({}, HR, 'exclude')).toEqual({ include: [], exclude: [HR] });
  });
});

describe('scope in the form', () => {
  it('round-trips between the URL text and the lists', () => {
    const scope = scopeFromForm({ siteUrls: `${HR}/\nhttps://c/x`, excludeUrls: '' });
    expect(scope).toEqual({ include: [HR, 'https://c/x'], exclude: [] });
    expect(scopeToForm(scope)).toEqual({ siteUrls: `${HR}\nhttps://c/x`, excludeUrls: '' });
  });
});

describe('filterSites / unlistedUrls', () => {
  const sites = [{ url: HR, title: 'Personeelszaken' }, { url: `${HR}/payroll`, title: 'Salaris' }, { url: 'https://c/sites/it' }];
  it('filters on title or URL, case-insensitively, and shows all for an empty filter', () => {
    expect(filterSites(sites, ' SALARIS ').map((s) => s.url)).toEqual([`${HR}/payroll`]);
    expect(filterSites(sites, 'sites/hr').length).toBe(2);
    expect(filterSites(sites, '')).toBe(sites);
    expect(filterSites(undefined, 'x')).toEqual([]);
  });
  it('names configured URLs the tree does not show', () => {
    expect(unlistedUrls(sites, { include: [`${HR}/`, 'https://c/typed'], exclude: ['https://c/gone'] })).toEqual(['https://c/typed', 'https://c/gone']);
    expect(unlistedUrls(undefined, {})).toEqual([]);
  });
});

describe('discoveryConfig', () => {
  it('sends the normalised sign-in fields and the typed certificate only', () => {
    expect(discoveryConfig({ ...ok, tenantName: 'https://contoso.sharepoint.com', password: 'p', siteUrls: 'x' }))
      .toEqual({ tenantId: TID, tenantName: 'contoso', clientId: 'c', certificate: PEM, password: 'p' });
    expect(discoveryConfig({ ...ok, certificate: undefined, password: undefined })).toMatchObject({ certificate: '', password: '' });
  });
});
