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

/** "All site collections" / "3 site collections" for the card. */
export function siteScopeLabel(cfg) {
  const n = cfg?.siteUrls?.length || 0;
  const excl = cfg?.excludeUrls?.length ? ` (${cfg.excludeUrls.length} left out)` : '';
  if (n === 0) return `All site collections${excl}`;
  return `${n} site collection${n === 1 ? '' : 's'}${excl}`;
}
