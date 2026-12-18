// Pure helpers behind the file-share wizard: seeding from a stored config,
// validation and the saved payload. Kept out of the component so they test directly.

export const DEFAULT_EXCLUDED_SHARES = ['NETLOGON', 'SYSVOL', 'print$'];

const toInt = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isInteger(n) ? n : fallback;
};

// "a, b\nc" → ['a', 'b', 'c'] — one list field for shares and SIDs alike.
export function parseList(text) {
  return String(text ?? '').split(/[\n,;]/).map(s => s.trim()).filter(Boolean);
}

// The directory a host name belongs to, as the base DN the AD crawler uses:
// fs01.corp.local → DC=corp,DC=local. Null for an address or a single label.
export function deriveBaseDn(host) {
  const h = String(host ?? '').trim().toLowerCase();
  if (!h || /^[\d.]+$/.test(h) || !h.includes('.')) return null;
  return h.split('.').slice(1).map(l => `DC=${l}`).join(',');
}

export function isValidBaseDn(dn) {
  const text = String(dn ?? '').trim();
  if (!text) return true;
  return text.split(',').every(p => /^\s*[A-Za-z][A-Za-z0-9-]*=.+$/.test(p));
}

export function isValidSidList(text) {
  return parseList(text).every(s => /^S-1-\d+(-\d+)*$/i.test(s));
}

export function seedWizardState(initialConfig) {
  const cfg = initialConfig || {};
  return {
    displayName: cfg.displayName || 'File shares',
    host: cfg.host || '',
    domain: cfg.domain || '',
    directoryBaseDn: cfg.directoryBaseDn || '',
    includeShares: (cfg.includeShares || []).join('\n'),
    excludeShares: (cfg.excludeShares || DEFAULT_EXCLUDED_SHARES).join('\n'),
    includeHiddenShares: cfg.includeHiddenShares === true,
    maxDepth: cfg.maxDepth ?? 4,
    maxFolders: cfg.maxFolders ?? 5000,
    excludeTrusteeSids: (cfg.excludeTrusteeSids || []).join('\n'),
    systemName: cfg.systemName || '',
    schedules: cfg.schedules || [],
  };
}

// The directory must be knowable: named, or derivable from the host name.
export function canSubmitConnection({ displayName, host, directoryBaseDn }) {
  if (!String(displayName ?? '').trim() || !String(host ?? '').trim()) return false;
  if (!isValidBaseDn(directoryBaseDn)) return false;
  return !!(String(directoryBaseDn ?? '').trim() || deriveBaseDn(host));
}

export function canSubmitScope({ maxDepth, maxFolders, excludeTrusteeSids }) {
  const depth = toInt(maxDepth, -1);
  const folders = toInt(maxFolders, 0);
  return depth >= 0 && depth <= 32 && folders >= 1 && isValidSidList(excludeTrusteeSids);
}

export function buildFileShareConfigPayload({
  host = '', domain, directoryBaseDn, includeShares, excludeShares, includeHiddenShares,
  maxDepth, maxFolders, excludeTrusteeSids, systemName, schedules,
}) {
  const config = {
    host: host.trim(),
    includeShares: parseList(includeShares),
    excludeShares: parseList(excludeShares),
    includeHiddenShares: includeHiddenShares === true,
    maxDepth: toInt(maxDepth, 4),
    maxFolders: toInt(maxFolders, 5000),
    excludeTrusteeSids: parseList(excludeTrusteeSids).map(s => s.toUpperCase()),
  };
  if (domain && domain.trim()) config.domain = domain.trim();
  if (directoryBaseDn && directoryBaseDn.trim()) config.directoryBaseDn = directoryBaseDn.trim();
  if (systemName && systemName.trim()) config.systemName = systemName.trim();
  if (schedules && schedules.length) config.schedules = schedules;
  return config;
}
