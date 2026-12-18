// Pure logic of the SharePoint Online wizard and summary (unit-tested in wizardLogic.test.js).

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** contoso / contoso.sharepoint.com / https://contoso.sharepoint.com/... → contoso, or '' when it is not one. */
export function normalizeTenantName(value) {
  const v = String(value || '').trim().toLowerCase()
    .replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    .replace(/-admin\.sharepoint\.com$/, '').replace(/\.sharepoint\.com$/, '');
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(v) ? v : '';
}

/** Does the text look like a certificate the crawler can use (PEM with a key, or base64 PFX)? */
export function certificateKind(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (t.includes('-----BEGIN')) {
    return /-----BEGIN CERTIFICATE-----/.test(t) && /PRIVATE KEY-----/.test(t) ? 'pem' : 'pem-incomplete';
  }
  return /^[A-Za-z0-9+/=\s]{100,}$/.test(t) ? 'pfx' : 'unknown';
}

/** Step 1 gate. On edit a blank certificate keeps the stored one. */
export function canSubmitSharePointCredentials({ tenantId, tenantName, clientId, certificate }, isEdit) {
  if (!GUID.test(String(tenantId || '').trim())) return false;
  if (!normalizeTenantName(tenantName)) return false;
  if (!String(clientId || '').trim()) return false;
  const kind = certificateKind(certificate);
  if (!kind) return !!isEdit;
  return kind === 'pem' || kind === 'pfx';
}

/** One URL per line / comma → a clean list of site URLs without a trailing slash. */
export function parseUrlList(raw) {
  return String(raw || '').split(/[\s,]+/).map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
}

/** The config the wizard saves. Secrets only when typed, so an edit keeps the stored ones. */
export function buildSharePointConfig(form) {
  const config = {
    tenantId: form.tenantId.trim(),
    tenantName: normalizeTenantName(form.tenantName),
    clientId: form.clientId.trim(),
    siteUrls: parseUrlList(form.siteUrls),
    excludeUrls: parseUrlList(form.excludeUrls),
    includeSubsites: !!form.includeSubsites,
    includeLists: !!form.includeLists,
    includeLimitedAccess: !!form.includeLimitedAccess,
  };
  if (String(form.certificate || '').trim()) config.certificate = form.certificate.trim();
  if (String(form.password || '')) config.password = form.password;
  if (form.schedules?.length) config.schedules = form.schedules;
  return config;
}

// ─── Scope: which sites the crawler reads ────────────────────────────────────
// The wizard's include / exclude marks are the config's siteUrls / excludeUrls, and
// mean what the crawler does with them (Get-SpoWebScope in SharePointCrawler.Read.ps1):
//   nothing included    → every site collection;
//   a URL               → covers that site and every subsite below it;
//   an included subsite → only that subsite (and below) of its collection is read, plus
//                         the sites on the way to it for the permissions it inherits;
//   an exclude wins over an include, and covers the subsites below it too.

const norm = (u) => String(u || '').trim().replace(/\/+$/, '').toLowerCase();

/** Is `url` the pattern itself or below it (whole path segments)? */
export function urlUnder(url, pattern) {
  const u = norm(url);
  const p = norm(pattern);
  return !!p && (u === p || u.startsWith(`${p}/`));
}

/**
 * What the crawler does with one site: 'read' (it, its lists and its subsites), 'path'
 * (only its own permissions, on the way to an included subsite below it) or 'skip'.
 */
export function siteScopeState(url, include = [], exclude = []) {
  if (exclude.some((x) => urlUnder(url, x))) return 'skip';
  if (!include.length || include.some((i) => urlUnder(url, i))) return 'read';
  const u = norm(url);
  return include.some((i) => norm(i).startsWith(`${u}/`)) ? 'path' : 'skip';
}

/** The mark set on this very site: 'include', 'exclude' or null. */
export function siteMark(url, include = [], exclude = []) {
  const u = norm(url);
  if (include.some((i) => norm(i) === u)) return 'include';
  if (exclude.some((x) => norm(x) === u)) return 'exclude';
  return null;
}

/** Set (or, when it is already set, clear) one mark; a site is never in both lists. */
export function toggleSiteMark({ include = [], exclude = [] }, url, mark) {
  const u = norm(url);
  const without = (list) => list.filter((x) => norm(x) !== u);
  const was = siteMark(url, include, exclude);
  const next = { include: without(include), exclude: without(exclude) };
  if (was !== mark) next[mark].push(url);
  return next;
}

/** The scope as the form keeps it (one URL per line) ⇄ lists. */
export const scopeFromForm = (form) => ({ include: parseUrlList(form.siteUrls), exclude: parseUrlList(form.excludeUrls) });
export const scopeToForm = ({ include, exclude }) => ({ siteUrls: include.join('\n'), excludeUrls: exclude.join('\n') });

/** Discovered sites whose title or URL holds the text (all when it is empty). */
export function filterSites(sites = [], text = '') {
  const q = String(text || '').trim().toLowerCase();
  if (!q) return sites;
  return sites.filter((s) => s.url.toLowerCase().includes(q) || String(s.title || '').toLowerCase().includes(q));
}

/** Configured URLs the discovered tree does not show (typed by hand, or gone). */
export function unlistedUrls(sites = [], { include = [], exclude = [] }) {
  const known = new Set(sites.map((s) => norm(s.url)));
  return [...include, ...exclude].filter((u) => !known.has(norm(u)));
}

/** The inline config discovery signs in with (the typed certificate, or none on edit). */
export function discoveryConfig(form) {
  return {
    tenantId: form.tenantId.trim(), tenantName: normalizeTenantName(form.tenantName), clientId: form.clientId.trim(),
    certificate: String(form.certificate || '').trim(), password: form.password || '',
  };
}

/** "All site collections" / "3 sites and the subsites below them" for the card. */
export function siteScopeLabel(cfg) {
  const n = cfg?.siteUrls?.length || 0;
  const excl = cfg?.excludeUrls?.length ? ` (${cfg.excludeUrls.length} left out)` : '';
  if (n === 0) return `All site collections${excl}`;
  return `${n} site${n === 1 ? '' : 's'} and the subsites below ${n === 1 ? 'it' : 'them'}${excl}`;
}
