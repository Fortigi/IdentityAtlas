// Pure helpers behind the LDAP wizard: seeding from a stored config, validation
// and the saved payload. Kept out of the component so they test directly.

export const SECURITY_MODES = [
  { key: 'ldaps',    label: 'LDAPS',    description: 'TLS from the first byte (port 636) — recommended' },
  { key: 'starttls', label: 'StartTLS', description: 'upgrade a port-389 connection to TLS' },
  { key: 'none',     label: 'None',     description: 'unencrypted; the password crosses the network in clear text — labs only' },
];

export const OBJECT_OPTIONS = [
  { key: 'users',        label: 'Users',          description: 'person accounts, including admin and service accounts' },
  { key: 'computers',    label: 'Computers',      description: 'computer accounts and (group) managed service accounts' },
  { key: 'groups',       label: 'Groups',         description: 'security and distribution groups' },
  { key: 'groupMembers', label: 'Group members',  description: 'memberships, nesting and primary groups' },
  { key: 'groupOwners',  label: 'Group owners',   description: 'the managedBy of each group' },
];

const DEFAULT_PORT = { ldaps: 636, starttls: 389, none: 389 };

export function defaultPort(security) {
  return DEFAULT_PORT[security] ?? 636;
}

const toInt = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isInteger(n) ? n : fallback;
};

export function parsePort(port) {
  const text = String(port ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= 65535 ? n : null;
}

export function isValidPort(port) {
  return String(port ?? '').trim() === '' || parsePort(port) !== null;
}

// A base DN is a comma-separated list of attr=value parts (DC=corp,DC=local).
export function isValidBaseDn(dn) {
  const parts = String(dn ?? '').split(',').map(p => p.trim());
  return parts.length > 0 && parts.every(p => /^[A-Za-z][A-Za-z0-9-]*=.+$/.test(p));
}

// Blank is fine; anything else must hold at least one PEM certificate block.
export function isValidCaPem(pem) {
  const text = String(pem ?? '').trim();
  return text === '' || /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.test(text);
}

export function seedWizardState(initialConfig) {
  const cfg = initialConfig || {};
  const sel = cfg.selectedObjects || {};
  return {
    displayName: cfg.displayName || 'Active Directory',
    host: cfg.host || '',
    port: String(cfg.port ?? ''),
    security: cfg.security || 'ldaps',
    baseDn: cfg.baseDn || '',
    caCertificate: cfg.caCertificate || '',
    skipCertificateValidation: cfg.skipCertificateValidation === true,
    systemName: cfg.systemName || '',
    pageSize: cfg.pageSize ?? 500,
    timeoutSeconds: cfg.timeoutSeconds ?? 120,
    selectedObjects: Object.fromEntries(OBJECT_OPTIONS.map(o => [o.key, sel[o.key] !== false])),
    schedules: cfg.schedules || [],
  };
}

export function canSubmitConnection({ displayName, host, port, baseDn, caCertificate }) {
  return !!(String(displayName ?? '').trim() && String(host ?? '').trim()
    && isValidPort(port) && isValidBaseDn(baseDn) && isValidCaPem(caCertificate));
}

// Memberships and owners need both accounts and groups; with either switched off
// the crawler skips them, so the wizard says so instead of letting it look on.
export function objectSelectionWarning(selected) {
  const accounts = selected.users || selected.computers;
  if ((selected.groupMembers || selected.groupOwners) && !(accounts && selected.groups)) {
    return 'Group members and owners are only read when groups and at least one account type are selected.';
  }
  if (!accounts && !selected.groups) return 'Select at least one object type.';
  return null;
}

export function buildLdapConfigPayload({
  host = '', port, security = 'ldaps', baseDn = '', caCertificate, skipCertificateValidation,
  systemName, pageSize, timeoutSeconds, selectedObjects = {}, schedules,
}) {
  const config = {
    host: host.trim(),
    security,
    baseDn: baseDn.trim(),
    skipCertificateValidation: skipCertificateValidation === true,
    pageSize: toInt(pageSize, 500),
    timeoutSeconds: toInt(timeoutSeconds, 120),
    selectedObjects: Object.fromEntries(OBJECT_OPTIONS.map(o => [o.key, selectedObjects[o.key] !== false])),
  };
  const portNumber = parsePort(port);
  if (portNumber !== null) config.port = portNumber;
  const pem = String(caCertificate ?? '').trim();
  if (pem) config.caCertificate = pem;
  // An override: blank leaves the key out so the system follows the crawler name.
  if (systemName && systemName.trim()) config.systemName = systemName.trim();
  if (schedules && schedules.length) config.schedules = schedules;
  return config;
}
