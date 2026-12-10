// Live discovery for the SharePoint Online crawler wizard: signs in with the app's
// certificate (as the crawler does) and lists the site collections with their
// subsites, so the wizard can show a tree to include / exclude from.
//
// Loaded dynamically by the generic POST /api/admin/crawlers/:type/discover route.
// handler(req, res, { db, getConfigCredentials })
//   db                   — app/api/src/db/connection.js pool wrapper
//   getConfigCredentials — the vaulted certificate / password of a saved config
//
// Requests only go to login.microsoftonline.com, graph.microsoft.com and the
// tenant's own <name>.sharepoint.com and <name>-admin.sharepoint.com (the name is
// validated): a URL SharePoint hands back on another host is not followed, so no
// token leaves the tenant.
import { timedFetch } from '../shared/discoverAuth.js';
import { loadCertificate, clientAssertion } from './certificate.js';
import { normalizeTenantName } from './wizardLogic.js';

const GRAPH = 'https://graph.microsoft.com';
export const MAX_DEPTH = 5;          // subsite levels below a site collection
export const MAX_COLLECTIONS = 5000; // site collections listed at most
const DEADLINE_MS = 25_000;          // stop walking subsites after this, and say so
const CONCURRENCY = 6;               // site collections walked at once

// The system-site part of Test-SpoSiteWanted in SharePointCrawler.Read.ps1 (discover.test.js
// fails when the two disagree), matched on the URL's path. OneDrive (<tenant>-my.sharepoint.com)
// is another host, so onHost already leaves it out.
export const PLUMBING = ['/(portals|contentstorage)(/|$)', '/sites/appcatalog$'];
const plumbing = PLUMBING.map((p) => new RegExp(p, 'i'));
const isPlumbing = (url) => plumbing.some((re) => re.test(new URL(url).pathname));

// The hints Get-SpoSignInError (SharePointCrawler.Functions.ps1) gives for the two
// sign-in failures an admin can fix; discover.test.js keeps them in step.
export const SIGN_IN_HINTS = [
  [/AADSTS500014/, ' The tenant has no active SharePoint Online subscription: give it a licence that includes SharePoint.'],
  [/AADSTS700027|AADSTS700024/, ' The certificate is not (or no longer) on the app registration: upload its public key under Certificates & secrets.'],
];

const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
const onHost = (url, host) => { try { return new URL(url).host.toLowerCase() === host; } catch { return false; } };
const httpError = (message, status) => Object.assign(new Error(message), { status });

/** Entra ID's own reason for a failed sign-in, with what to do when an admin can fix it. */
export function signInMessage(resource, body, status) {
  let text = `HTTP ${status}`;
  try {
    const j = JSON.parse(body);
    if (j.error_description) [text] = String(j.error_description).split(/\r?\n/);
  } catch { /* not Entra ID JSON: keep the status */ }
  const hint = SIGN_IN_HINTS.find(([re]) => re.test(text));
  return `Sign-in for ${resource} failed: ${text}${hint ? hint[1] : ''}`;
}

async function getToken({ tenantId, clientId, cert }, resource) {
  const endpoint = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
  const res = await timedFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      scope: `${resource}/.default`,
      grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: clientAssertion(cert, clientId, endpoint),
    }),
  });
  if (!res.ok) throw httpError(signInMessage(resource, await res.text().catch(() => ''), res.status), 502);
  return (await res.json()).access_token;
}

// GET every row of a paged collection; `next` reads the next-page link of a body.
async function getAll(url, headers, next, allowed) {
  const rows = [];
  for (let u = url; u;) {
    const res = await timedFetch(u, { headers });
    if (!res.ok) throw httpError(`HTTP ${res.status}`, res.status);
    const body = await res.json();
    rows.push(...(body.value || []));
    u = next(body);
    if (u && !allowed(u)) u = null;
  }
  return rows;
}

// Site collections on the tenant's host, OneDrive and system sites left out, unique, sorted by URL.
function cleanCollections(rows, host) {
  const seen = new Set();
  return rows
    .map((s) => ({ url: trimUrl(s.url), title: s.title || '' }))
    .filter((s) => s.url && onHost(s.url, host) && !isPlumbing(s.url))
    .filter((s) => !seen.has(s.url.toLowerCase()) && seen.add(s.url.toLowerCase()))
    .sort((a, b) => a.url.localeCompare(b.url))
    .slice(0, MAX_COLLECTIONS);
}

// Redirect sites (left by a rename) and the app catalog: the same list as
// $script:SpoSkippedTemplates in SharePointCrawler.Read.ps1 (discover.test.js checks).
// SharePoint spells a template's case freely (SitePagePublishing#0 / SITEPAGEPUBLISHING#0).
export const isSkippedTemplate = (t) => SKIPPED_TEMPLATES.some((s) => s.toLowerCase() === String(t || '').toLowerCase());
export const SKIPPED_TEMPLATES = ['RedirectSite#0', 'APPCATALOG#0', 'SRCHCEN#0', 'SPSMSITEHOST#0'];
export const adminHost = (host) => host.replace(/\.sharepoint\.com$/, '-admin.sharepoint.com');

// Every site collection the SharePoint admin API lists, following NextStartIndexFromSharePoint
// (as Get-SpoAdminSiteUrls does). It sees a new site at once; Graph's getAllSites is search-backed and lags.
async function listAdminSites(token, host) {
  const url = `https://${adminHost(host)}/_api/SPO.Tenant/GetSitePropertiesFromSharePointByFilters`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json;odata=nometadata', 'Content-Type': 'application/json' };
  const rows = [];
  let start = null;
  for (let page = 0; page < 1000; page++) {
    const res = await timedFetch(url, { method: 'POST', headers, body: JSON.stringify({ speFilter: { IncludePersonalSite: 0, IncludeDetail: false, StartIndex: start, Filter: null } }) });
    if (!res.ok) throw httpError(`HTTP ${res.status}`, res.status);
    const body = await res.json();
    const value = body.value || [];
    rows.push(...value.filter((s) => !isSkippedTemplate(s.Template)).map((s) => ({ url: s.Url, title: s.Title })));
    const previous = start;
    start = body.NextStartIndexFromSharePoint || null;
    if (!start || start === previous || !value.length) break;
  }
  return rows;
}

async function listGraphSites(token) {
  try {
    const rows = await getAll(`${GRAPH}/v1.0/sites/getAllSites?$select=id,webUrl,displayName&$top=999`,
      { Authorization: `Bearer ${token}` }, (b) => b['@odata.nextLink'], (u) => u.startsWith(`${GRAPH}/`));
    return rows.map((s) => ({ url: s.webUrl, title: s.displayName }));
  } catch (err) {
    throw httpError(`Could not list the site collections (${err.message}): the app needs the Microsoft Graph application permission Sites.Read.All, admin-consented.`, 502);
  }
}

/**
 * Every site collection: from the SharePoint admin API, or from Graph when the admin site
 * refuses the app or lists nothing. RETURNS { collections, source ('admin' | 'graph'), note? }.
 */
export async function listCollections(creds, host) {
  let why;
  try {
    const collections = cleanCollections(await listAdminSites(await getToken(creds, `https://${adminHost(host)}`), host), host);
    if (collections.length) return { collections, source: 'admin' };
    why = 'it listed no sites';
  } catch (err) {
    why = err.message;
  }
  const collections = cleanCollections(await listGraphSites(await getToken(creds, GRAPH)), host);
  return { collections, source: 'graph', note: `The SharePoint admin site did not list the sites (${why}); Microsoft Graph listed them instead, and can miss sites created in the last hours.` };
}

// The subsites below one web, depth-first, appended to `out`.
async function addSubsites(ctx, parent, out) {
  if (parent.depth >= ctx.maxDepth) return;
  if (Date.now() > ctx.deadline) { ctx.truncated = true; return; }
  let webs;
  try {
    webs = await getAll(`${parent.url}/_api/web/webs?$select=Title,Url`,
      { Authorization: `Bearer ${ctx.token}`, Accept: 'application/json;odata=nometadata' },
      (b) => b['odata.nextLink'], (u) => onHost(u, ctx.host));
  } catch (err) {
    parent.error = err.status === 401 || err.status === 403
      ? `SharePoint refused to list subsites (${err.message}): the app needs the SharePoint application permission Sites.FullControl.All.`
      : `Subsites could not be listed (${err.message}).`;
    return;
  }
  const subs = webs.map((w) => ({ url: trimUrl(w.Url), title: w.Title || '' }))
    .filter((w) => onHost(w.url, ctx.host))
    .sort((a, b) => a.url.localeCompare(b.url));
  for (const w of subs) {
    const node = { url: w.url, title: w.title || w.url, depth: parent.depth + 1, parent: parent.url, collection: parent.collection };
    out.push(node);
    await addSubsites(ctx, node, out);
  }
}

async function eachLimited(items, limit, fn) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * Sign in, list the site collections and walk their subsites.
 * RETURNS { sites: [{ url, title, depth, parent, collection, error? }] (depth-first, each
 * collection followed by its subsites), truncated, maxDepth, source, note? }.
 */
export async function discoverSites({ tenantId, clientId, cert, host, maxDepth = MAX_DEPTH, now = Date.now }) {
  const creds = { tenantId, clientId, cert };
  // SharePoint first: a tenant without a SharePoint licence fails here, with the reason.
  const token = await getToken(creds, `https://${host}`);
  const { collections, source, note } = await listCollections(creds, host);
  const ctx = { token, host, maxDepth, deadline: now() + DEADLINE_MS, truncated: false };
  const trees = new Array(collections.length);
  await eachLimited(collections, CONCURRENCY, async (c, i) => {
    const root = { url: c.url, title: c.title || c.url, depth: 0, parent: null, collection: c.url };
    trees[i] = [root];
    await addSubsites(ctx, root, trees[i]);
  });
  return { sites: trees.flat(), truncated: ctx.truncated, maxDepth, source, ...(note ? { note } : {}) };
}

// The wizard's config, or a saved config with its vaulted certificate and password.
async function resolveConfig(body, db, getConfigCredentials) {
  const { configId, config } = body || {};
  if (configId == null) {
    if (config && typeof config === 'object') return config;
    throw httpError('configId or config required', 400);
  }
  const id = parseInt(configId, 10);
  if (Number.isNaN(id)) throw httpError('configId must be a number', 400);
  const row = await db.queryOne('SELECT config FROM "CrawlerConfigs" WHERE id = $1', [id]);
  if (!row) throw httpError('Config not found', 404);
  const stored = typeof row.config === 'string' ? JSON.parse(row.config) : { ...row.config };
  return { ...stored, ...(getConfigCredentials ? await getConfigCredentials(id) : {}) };
}

export default async function handler(req, res, { db, getConfigCredentials } = {}) {
  let c;
  try {
    c = await resolveConfig(req.body, db, getConfigCredentials);
  } catch (err) {
    if (!err.status) console.error('sharepoint/discover config lookup error:', err.message);
    return res.status(err.status || 500).json({ error: err.status ? err.message : 'Failed to load config' });
  }
  const tenantId = String(c.tenantId || '').trim();
  const clientId = String(c.clientId || '').trim();
  const tenantName = normalizeTenantName(c.tenantName);
  if (!tenantId || !clientId || !tenantName || !c.certificate) {
    return res.status(400).json({ error: 'tenantId, tenantName, clientId and certificate are required to discover sites' });
  }
  let cert;
  try {
    cert = loadCertificate(c.certificate, c.password || '');
  } catch (err) {
    return res.status(400).json({ error: `Certificate: ${err.message}` });
  }
  const maxDepth = Math.min(MAX_DEPTH, Math.max(1, parseInt(c.maxSubsiteDepth, 10) || MAX_DEPTH));
  try {
    return res.json(await discoverSites({ tenantId, clientId, cert, host: `${tenantName}.sharepoint.com`, maxDepth }));
  } catch (err) {
    return res.status(err.status && err.status >= 500 ? err.status : 502).json({ error: err.message });
  }
}
