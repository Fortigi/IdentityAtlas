// @vitest-environment node
/**
 * SharePoint Online live discovery (./discover.js) and the certificate reader it
 * signs in with (./certificate.js). The handler is called directly with a mocked
 * db / vault and a stubbed global fetch. Runs under the API's vitest — see
 * tools/crawlers/CLAUDE.md → "JS/UI Testing".
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import handler, { discoverSites, signInMessage, PLUMBING, SIGN_IN_HINTS, SKIPPED_TEMPLATES, MAX_DEPTH, isSkippedTemplate } from './discover.js';
import { loadCertificate, clientAssertion, pkcs12Kdf, readTlv, decodeOid } from './certificate.js';
import { makeCertificate, makePfx } from './testCertificates.js';
import { makeReqRes } from '../shared/discoverTestKit.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const TID = '11111111-2222-3333-4444-555555555555';
const SP = 'https://contoso.sharepoint.com';
const ADMIN = 'https://contoso-admin.sharepoint.com';
const ADMIN_LIST = `${ADMIN}/_api/SPO.Tenant/GetSitePropertiesFromSharePointByFilters`;
// What the admin site lists, two per page as NextStartIndexFromSharePoint pages it.
const ADMIN_ROWS = [
  { Url: `${SP}/sites/hr`, Title: 'HR', Template: 'GROUP#0' }, { Url: `${SP}/sites/old-name`, Template: 'RedirectSite#0' },
  { Url: `${SP}/sites/apps`, Template: 'APPCATALOG#0' }, { Url: 'https://other.sharepoint.com/sites/x', Template: 'STS#3' },
  { Url: `${SP}/sites/it/`, Title: 'IT', Template: 'STS#3' },
];
function adminPage(opts) {
  const start = JSON.parse(String(opts.body)).speFilter.StartIndex;
  const i = start ? Number(start) : 0;
  return json({ value: ADMIN_ROWS.slice(i, i + 2), NextStartIndexFromSharePoint: i + 2 < ADMIN_ROWS.length ? String(i + 2) : null });
}

let cert;
beforeAll(() => { cert = makeCertificate(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const json = (payload, status = 200) => ({ ok: status < 400, status, json: async () => payload, text: async () => JSON.stringify(payload) });
const webs = (...urls) => json({ value: urls.map((u) => ({ Title: u.split('/').pop().toUpperCase(), Url: u })) });

// A tenant: the admin site (or Graph) lists the collections, SharePoint answers /webs per web.
// `over` replaces answers by exact URL (or 'token' / 'graph' / 'admin').
function stubTenant(over = {}) {
  const tree = {
    [`${SP}/sites/hr`]: [`${SP}/sites/hr/payroll`, `${SP}/sites/hr/recruitment`],
    [`${SP}/sites/hr/payroll`]: [`${SP}/sites/hr/payroll/2026`],
    [`${SP}/sites/hr/payroll/2026`]: [`${SP}/sites/hr/payroll/2026/q1`],
    [`${SP}/sites/it`]: ['https://evil.example.com/sites/x', `${SP}/sites/it/tools`],
  };
  const fetchMock = vi.fn(async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('https://login.microsoftonline.com/')) {
      if (over.token) return over.token(opts);
      const scope = new URLSearchParams(String(opts.body)).get('scope');
      const name = { [SP]: 'sp', [ADMIN]: 'admin' }[scope.replace('/.default', '')] || 'graph';
      return json({ access_token: `${name}-token` });
    }
    if (u === ADMIN_LIST) return over.admin ? over.admin(opts) : adminPage(opts);
    if (u.startsWith('https://graph.microsoft.com/')) {
      if (over.graph) return over.graph;
      if (new URL(u).pathname === '/v1.0/sites/page2') return json({ value: [{ webUrl: `${SP}/sites/it/`, displayName: 'IT' }, { webUrl: `${SP}/sites/hr`, displayName: 'HR' }] });
      return json({ value: [
        { webUrl: `${SP}/sites/hr`, displayName: 'HR' }, { webUrl: 'https://contoso-my.sharepoint.com/personal/a' },
        { webUrl: `${SP}/sites/appcatalog` }, { webUrl: 'https://other.sharepoint.com/sites/x' }, { webUrl: null },
      ], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/sites/page2' });
    }
    if (over[u]) return over[u];
    const m = u.match(/^(.*)\/_api\/web\/webs/);
    if (m) {
      if (over[m[1]]) return over[m[1]];
      return webs(...(tree[m[1]] || []));
    }
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const inline = (extra = {}) => ({ config: { tenantId: TID, tenantName: 'contoso', clientId: 'app', certificate: `${cert.certPem}\n${cert.keyPem}`, ...extra } });
async function run(body, deps = {}) {
  const { req, res } = makeReqRes(body);
  await handler(req, res, { db: { queryOne: vi.fn() }, ...deps });
  return res;
}
const requested = (f) => f.mock.calls.map(([u]) => String(u));

describe('sharepoint discover.js — the site tree', () => {
  it('lists site collections with their subsites depth-first, without OneDrive, system sites or other hosts', async () => {
    const f = stubTenant();
    const res = await run(inline());
    expect(res.statusCode).toBe(200);
    expect(res.body.source).toBe('admin');
    expect(res.body).not.toHaveProperty('note');
    expect(requested(f).some((u) => u.startsWith('https://graph.microsoft.com/'))).toBe(false);
    expect(requested(f).filter((u) => u === ADMIN_LIST)).toHaveLength(3);
    expect(res.body.sites.map((s) => [s.url, s.depth, s.parent, s.collection])).toEqual([
      [`${SP}/sites/hr`, 0, null, `${SP}/sites/hr`],
      [`${SP}/sites/hr/payroll`, 1, `${SP}/sites/hr`, `${SP}/sites/hr`],
      [`${SP}/sites/hr/payroll/2026`, 2, `${SP}/sites/hr/payroll`, `${SP}/sites/hr`],
      [`${SP}/sites/hr/payroll/2026/q1`, 3, `${SP}/sites/hr/payroll/2026`, `${SP}/sites/hr`],
      [`${SP}/sites/hr/recruitment`, 1, `${SP}/sites/hr`, `${SP}/sites/hr`],
      [`${SP}/sites/it`, 0, null, `${SP}/sites/it`],
      [`${SP}/sites/it/tools`, 1, `${SP}/sites/it`, `${SP}/sites/it`],
    ]);
    expect(res.body.sites[0].title).toBe('HR');
    expect(res.body.sites[1].title).toBe('PAYROLL');
    expect(res.body).toMatchObject({ truncated: false, maxDepth: MAX_DEPTH });
    expect(requested(f).some((u) => new URL(u).host === 'evil.example.com')).toBe(false);
    expect(requested(f).some((u) => u.includes('old-name') || u.includes('/sites/apps/'))).toBe(false);
  });

  it('asks the admin site for each next page by the start index it handed out', async () => {
    const f = stubTenant();
    await run(inline());
    const starts = f.mock.calls.filter(([u]) => u === ADMIN_LIST).map(([, o]) => JSON.parse(o.body).speFilter);
    expect(starts.map((s) => s.StartIndex)).toEqual([null, '2', '4']);
    expect(starts[0]).toMatchObject({ IncludePersonalSite: 0, IncludeDetail: false });
  });

  it('falls back to Graph, saying why, when the admin site refuses the app — without OneDrive, system sites or other hosts', async () => {
    const f = stubTenant({ admin: () => json({}, 403) });
    const res = await run(inline());
    expect(res.body.source).toBe('graph');
    expect(res.body.note).toBe('The SharePoint admin site did not list the sites (HTTP 403); Microsoft Graph listed them instead, and can miss sites created in the last hours.');
    expect(res.body.sites.filter((s) => s.depth === 0).map((s) => [s.url, s.title])).toEqual([[`${SP}/sites/hr`, 'HR'], [`${SP}/sites/it`, 'IT']]);
    expect(requested(f)).toContain('https://graph.microsoft.com/v1.0/sites/page2');
    expect(requested(f).some((u) => u.includes('appcatalog/_api'))).toBe(false);
  });

  it('falls back to Graph when the admin site lists nothing, or will not sign the app in', async () => {
    stubTenant({ admin: () => json({ value: [] }) });
    expect((await run(inline())).body.note).toMatch(/\(it listed no sites\)/);
    stubTenant({ token: (opts) => (String(opts.body).includes('-admin') ? json({ error_description: 'AADSTS1: no' }, 400) : json({ access_token: 't' })) });
    const res = await run(inline());
    expect(res.body.source).toBe('graph');
    expect(res.body.note).toMatch(/Sign-in for https:\/\/contoso-admin\.sharepoint\.com failed: AADSTS1: no/);
  });

  it('signs in with a certificate assertion, and sends each token only to its own API', async () => {
    const f = stubTenant();
    await run(inline());
    const tokenCalls = f.mock.calls.filter(([u]) => String(u).startsWith('https://login.microsoftonline.com/'));
    expect(new Set(tokenCalls.map(([u]) => u))).toEqual(new Set([`https://login.microsoftonline.com/${TID}/oauth2/v2.0/token`]));
    const form = new URLSearchParams(String(tokenCalls[0][1].body));
    expect(form.get('scope')).toBe(`${SP}/.default`);
    expect(form.get('client_secret')).toBeNull();
    expect(form.get('client_assertion_type')).toBe('urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
    expect(new URLSearchParams(String(tokenCalls[1][1].body)).get('scope')).toBe(`${ADMIN}/.default`);
    for (const [u, o] of f.mock.calls) {
      const auth = o?.headers?.Authorization;
      if (new URL(String(u)).origin === ADMIN) expect(auth).toBe('Bearer admin-token');
      if (new URL(String(u)).origin === SP) expect(auth).toBe('Bearer sp-token');
    }
    stubTenant({ admin: () => json({}, 403) });
    await run(inline());
    for (const [u, o] of fetch.mock.calls) {
      if (new URL(String(u)).origin === 'https://graph.microsoft.com') expect(o.headers.Authorization).toBe('Bearer graph-token');
    }
  });

  it('stops at the depth cap without asking for deeper subsites', async () => {
    const f = stubTenant();
    const res = await run(inline({ maxSubsiteDepth: 2 }));
    expect(Math.max(...res.body.sites.map((s) => s.depth))).toBe(2);
    expect(res.body.maxDepth).toBe(2);
    expect(requested(f)).not.toContain(`${SP}/sites/hr/payroll/2026/_api/web/webs?$select=Title,Url`);
    expect(requested(f)).toContain(`${SP}/sites/hr/payroll/_api/web/webs?$select=Title,Url`);
  });

  it('never walks deeper than its own cap, whatever the config says', async () => {
    stubTenant();
    expect((await run(inline({ maxSubsiteDepth: 50 }))).body.maxDepth).toBe(MAX_DEPTH);
    expect((await run(inline({ maxSubsiteDepth: 0 }))).body.maxDepth).toBe(MAX_DEPTH);
  });

  it('follows SharePoint paging on the tenant host only', async () => {
    const f = stubTenant({
      [`${SP}/sites/it`]: json({ value: [{ Title: 'A', Url: `${SP}/sites/it/a` }], 'odata.nextLink': `${SP}/sites/it/_api/web/webs?page=2` }),
      [`${SP}/sites/it/_api/web/webs?page=2`]: json({ value: [{ Title: 'B', Url: `${SP}/sites/it/b` }] }),
      [`${SP}/sites/hr`]: json({ value: [], 'odata.nextLink': 'https://evil.example.com/next' }),
    });
    const res = await run(inline());
    expect(requested(f)).toContain(`${SP}/sites/it/_api/web/webs?page=2`);
    expect(requested(f)).not.toContain('https://evil.example.com/next');
    expect(res.body.sites.map((s) => s.url)).toContain(`${SP}/sites/it/a`);
  });

  it('marks a site whose subsites SharePoint refuses, naming the permission, and lists the rest', async () => {
    stubTenant({ [`${SP}/sites/hr`]: json({}, 403), [`${SP}/sites/it`]: json({}, 500) });
    const res = await run(inline());
    expect(res.statusCode).toBe(200);
    const [hr, it] = res.body.sites;
    expect(hr.error).toMatch(/HTTP 403.*Sites\.FullControl\.All/);
    expect(it.url).toBe(`${SP}/sites/it`);
    expect(it.error).toBe('Subsites could not be listed (HTTP 500).');
  });

  it('says it stopped early when subsites take too long', async () => {
    stubTenant();
    const out = await discoverSites({ tenantId: TID, clientId: 'app', cert: loadCertificate(`${cert.certPem}\n${cert.keyPem}`), host: 'contoso.sharepoint.com', now: () => Date.now() - 60_000 });
    expect(out.truncated).toBe(true);
    expect(out.sites.map((s) => s.depth)).toEqual([0, 0]);
  });
});

describe('sharepoint discover.js — failures', () => {
  it('explains a tenant without a SharePoint licence, before asking Graph anything', async () => {
    const f = stubTenant({ token: () => json({ error: 'invalid_resource', error_description: 'AADSTS500014: The service principal for resource is disabled.\r\nTrace ID: x' }, 400) });
    const res = await run(inline());
    expect(res.statusCode).toBe(502);
    expect(res.body.error).toBe(`Sign-in for ${SP} failed: AADSTS500014: The service principal for resource is disabled. The tenant has no active SharePoint Online subscription: give it a licence that includes SharePoint.`);
    expect(requested(f).some((u) => u.startsWith('https://graph.microsoft.com/'))).toBe(false);
  });

  it('names the certificate as the fix when the app does not know it', () => {
    expect(signInMessage('x', JSON.stringify({ error_description: 'AADSTS700027: bad' }), 401)).toMatch(/AADSTS700027: bad The certificate is not \(or no longer\) on the app registration/);
    expect(signInMessage('x', 'not json', 503)).toBe('Sign-in for x failed: HTTP 503');
    expect(signInMessage('x', JSON.stringify({ error_description: 'AADSTS1: other' }), 400)).toBe('Sign-in for x failed: AADSTS1: other');
  });

  it('names Sites.Read.All when Graph will not list the sites', async () => {
    stubTenant({ graph: json({}, 403), admin: () => json({}, 401) });
    const res = await run(inline());
    expect(res.statusCode).toBe(502);
    expect(res.body.error).toBe('Could not list the site collections (HTTP 403): the app needs the Microsoft Graph application permission Sites.Read.All, admin-consented.');
  });

  it('refuses an incomplete config and an unreadable certificate without calling out', async () => {
    const f = stubTenant();
    expect((await run(inline({ tenantName: 'not a tenant!' }))).statusCode).toBe(400);
    expect((await run(inline({ certificate: '' }))).body.error).toBe('tenantId, tenantName, clientId and certificate are required to discover sites');
    const bad = await run(inline({ certificate: cert.certPem }));
    expect(bad.statusCode).toBe(400);
    expect(bad.body.error).toBe('Certificate: the PEM text must hold both the CERTIFICATE and its PRIVATE KEY');
    expect((await run(undefined)).body.error).toBe('configId or config required');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('sharepoint discover.js — a saved config', () => {
  it('reads the stored config and its vaulted certificate and password', async () => {
    stubTenant();
    const pfx = makePfx({ key: cert.key, certs: [cert.certDer], password: 'secret' });
    const db = { queryOne: vi.fn(async () => ({ config: JSON.stringify({ tenantId: TID, tenantName: 'contoso', clientId: 'app' }) })) };
    const getConfigCredentials = vi.fn(async () => ({ certificate: pfx, password: 'secret' }));
    const res = await run({ configId: '7' }, { db, getConfigCredentials });
    expect(res.statusCode).toBe(200);
    expect(db.queryOne).toHaveBeenCalledWith('SELECT config FROM "CrawlerConfigs" WHERE id = $1', [7]);
    expect(getConfigCredentials).toHaveBeenCalledWith(7);
    expect(res.body.sites.length).toBe(7);
  });

  it('answers 400 / 404 / 500 for a bad id, a missing config and a failing lookup', async () => {
    expect((await run({ configId: 'x' })).statusCode).toBe(400);
    expect((await run({ configId: 3 }, { db: { queryOne: vi.fn(async () => null) } })).statusCode).toBe(404);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await run({ configId: 3 }, { db: { queryOne: vi.fn(async () => { throw new Error('db down'); }) } });
    expect(res.statusCode).toBe(500);
    expect(res.body.error).toBe('Failed to load config');
  });
});

describe('certificate.js', () => {
  // The certificate's own SHA-1 fingerprint, as Windows shows it (what x5t carries).
  const sha1 = (der) => Buffer.from(new crypto.X509Certificate(der).fingerprint.replace(/:/g, ''), 'hex');

  it('reads PEM, picking the certificate that belongs to the key out of a chain', () => {
    const other = makeCertificate('ca');
    const c = loadCertificate(`${other.certPem}\n${cert.certPem}\n${cert.keyPem}`);
    expect(c.thumbprint.equals(sha1(cert.certDer))).toBe(true);
    expect(c.key.asymmetricKeyType).toBe('rsa');
  });

  it('opens an encrypted PEM key with its password, and says so when the password is wrong', () => {
    const enc = cert.key.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'pw' });
    expect(loadCertificate(`${cert.certPem}\n${enc}`, 'pw').thumbprint.equals(sha1(cert.certDer))).toBe(true);
    expect(() => loadCertificate(`${cert.certPem}\n${enc}`, 'nope')).toThrow('the private key could not be read (wrong password?)');
  });

  it.each(['aes', '3des', 'none'])('opens a %s PFX and finds its own certificate among others', (scheme) => {
    const other = makeCertificate('ca');
    const c = loadCertificate(makePfx({ key: cert.key, certs: [other.certDer, cert.certDer], scheme }), 'pw');
    expect(c.thumbprint.equals(sha1(cert.certDer))).toBe(true);
  });

  it('refuses a wrong PFX password, an RC2 PFX, and a PFX without key or certificate', () => {
    expect(() => loadCertificate(makePfx({ key: cert.key, certs: [cert.certDer] }), 'nope')).toThrow('the certificate password is wrong');
    expect(() => loadCertificate(makePfx({ key: cert.key, certs: [cert.certDer], scheme: 'rc2' }), 'pw')).toThrow(/old encryption \(RC2\)/);
    expect(() => loadCertificate(makePfx({ key: cert.key, certs: [], scheme: 'none' }))).toThrow('the PFX holds no certificate');
    expect(() => loadCertificate('')).toThrow('no certificate');
    expect(() => loadCertificate(`-----BEGIN CERTIFICATE-----
AAEC
-----END CERTIFICATE-----
${cert.keyPem}`)).toThrow('the certificate could not be read');
  });

  it('reads the PKCS#12 key derivation the way Windows and .NET do (vectors checked against a .NET-made PFX)', () => {
    const salt = Buffer.from('0102030405060708', 'hex');
    expect(pkcs12Kdf('pw', salt, 3, 1, 24).toString('hex')).toBe('6725aad6221abd99b206d8d4116c54dbab3135ca36dc5348');
    expect(pkcs12Kdf('pw', salt, 3, 2, 8).toString('hex')).toBe('01996e57c3895ca7');
    expect(pkcs12Kdf('', salt, 1, 1, 40).toString('hex')).toBe('2bbd27af16eb22f296aaced12543545e08a50a3307d5cfb61dd385c031aa56aa60a0635fe6cfa69d');
  });

  it('refuses BER indefinite lengths and truncated input, and decodes multi-byte OIDs', () => {
    expect(() => readTlv(Buffer.from([0x30, 0x80, 0, 0]))).toThrow(/indefinite-length/);
    expect(() => readTlv(Buffer.from([0x30, 0x05, 0]))).toThrow('truncated DER');
    expect(() => readTlv(Buffer.from([0x30]))).toThrow('truncated DER');
    expect(decodeOid(Buffer.from([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01]))).toBe('1.2.840.113549.1.7.1');
  });

  it('signs an RS256 client assertion the certificate verifies, with the claims Entra ID wants', () => {
    const c = loadCertificate(`${cert.certPem}\n${cert.keyPem}`);
    const jwt = clientAssertion(c, 'app', 'https://login/x', 1_700_000_000_000);
    const [h, p, s] = jwt.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
    expect(header).toEqual({ alg: 'RS256', typ: 'JWT', x5t: sha1(cert.certDer).toString('base64url') });
    expect(claims).toMatchObject({ aud: 'https://login/x', iss: 'app', sub: 'app', nbf: 1_700_000_000, iat: 1_700_000_000, exp: 1_700_000_600 });
    expect(crypto.verify('sha256', Buffer.from(`${h}.${p}`), crypto.createPublicKey(c.key), Buffer.from(s, 'base64url'))).toBe(true);
  });
});

describe('guard: discover.js keeps step with the PowerShell crawler', () => {
  const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
  it('leaves out the same plumbing sites as Test-SpoSiteWanted', () => {
    const ps = read('SharePointCrawler.Read.ps1');
    for (const p of PLUMBING) expect(ps, `SharePointCrawler.Read.ps1 lacks '${p}'`).toContain(`'${p}'`);
  });
  it('skips the same site templates as Get-SpoAdminSiteUrls', () => {
    const ps = read('SharePointCrawler.Read.ps1');
    expect(ps).toContain(`$script:SpoSkippedTemplates = @(${SKIPPED_TEMPLATES.map((t) => `'${t}'`).join(', ')})`);
  });
  it('gives the same sign-in hints as Get-SpoSignInError', () => {
    const ps = read('SharePointCrawler.Functions.ps1');
    for (const [, hint] of SIGN_IN_HINTS) expect(ps, 'SharePointCrawler.Functions.ps1 hint differs').toContain(`'${hint}'`);
  });
});

describe('isSkippedTemplate', () => {
  it('skips redirect, app catalog, search centre and the OneDrive host whatever the case SharePoint spells them in', () => {
    for (const t of ['RedirectSite#0', 'appcatalog#0', 'SRCHCEN#0', 'srchcen#0', 'SPSMSITEHOST#0']) expect(isSkippedTemplate(t)).toBe(true);
    for (const t of ['STS#3', 'SITEPAGEPUBLISHING#0', 'GROUP#0', '', undefined]) expect(isSkippedTemplate(t)).toBe(false);
  });
});