// Pure helpers behind the ServiceNow wizard: seeding from a stored config, the
// step gates and the saved payload. Kept out of the component so they test directly.
import { buildCredentialFields, canSubmitCredentials } from '@ui/utils/crawlerCredentials';

export const DEFAULT_ANCHOR_FIELD = 'u_entra_object_id';

export const AUTH_METHODS = [
  { key: 'BasicAuth', label: 'Basic auth',                 description: 'a read account with a password' },
  { key: 'OAuth2CC',  label: 'OAuth2 client credentials',  description: 'an OAuth application registered on the instance' },
];

export const OBJECT_OPTIONS = [
  { key: 'users',           label: 'Users',             description: 'user accounts, including integration accounts' },
  { key: 'groups',          label: 'Groups',            description: 'assignment groups and other groups, with their parent group' },
  { key: 'roles',           label: 'Roles',             description: 'roles, which roles contain other roles, and which roles a group grants' },
  { key: 'groupMembers',    label: 'Group members',     description: 'who is in which group' },
  { key: 'roleAssignments', label: 'Role assignments',  description: 'who holds which role: directly, or through a group or another role' },
  { key: 'groupOwners',     label: 'Group managers',    description: 'the manager of each group, as its owner' },
  { key: 'entraLinks',      label: 'Links to Entra ID', description: 'link accounts provisioned from Entra ID to their Entra account' },
  { key: 'businessApps',    label: 'Business applications', description: 'CMDB business applications, with their owners, facts and tags' },
];

const ANCHOR_PATTERN = /^[A-Za-z0-9_]*$/;
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The same rule the crawler applies: a bare instance name ("dev12345") is
// https://dev12345.service-now.com; a host or URL is kept as typed (scheme added).
export function resolveInstanceUrl(value) {
  const v = String(value ?? '').trim().replace(/\/+$/, '');
  if (!v) return '';
  if (v.includes('://')) return v;
  return `https://${v.includes('.') ? v : `${v}.service-now.com`}`;
}

// Blank means "link nothing"; anything else must be a plain field name.
export function isValidAnchorField(field) {
  return ANCHOR_PATTERN.test(String(field ?? '').trim());
}

// Blank is allowed (the link step then skips); anything else must be a GUID.
export function isValidTenantId(tenantId) {
  const t = String(tenantId ?? '').trim();
  return t === '' || GUID_PATTERN.test(t);
}

export function seedWizardState(initialConfig) {
  const cfg = initialConfig || {};
  const sel = cfg.selectedObjects || {};
  return {
    displayName: cfg.displayName || 'ServiceNow',
    baseUrl: cfg.baseUrl || '',
    authMethod: AUTH_METHODS.some(m => m.key === cfg.authMethod) ? cfg.authMethod : 'BasicAuth',
    // A stored '' is a deliberate "no linking" and stays blank; only absent means the default.
    entraAnchorField: cfg.entraAnchorField ?? DEFAULT_ANCHOR_FIELD,
    entraTenantId: cfg.entraTenantId || '',
    systemName: cfg.systemName || '',
    pageSize: cfg.pageSize ?? 1000,
    selectedObjects: Object.fromEntries(OBJECT_OPTIONS.map(o => [o.key, sel[o.key] !== false])),
    schedules: cfg.schedules || [],
  };
}

// ServiceNow's token endpoint is always <instance>/oauth_token.do, so the shared
// OAuth2CC gate's token-endpoint requirement is met by a fixed stand-in here and
// the field is never sent.
const FIXED_TOKEN_ENDPOINT = 'oauth_token.do';

export function canSubmitServiceNowCredentials(authMethod, creds, isEdit) {
  if (!AUTH_METHODS.some(m => m.key === authMethod)) return false;
  return canSubmitCredentials(authMethod, { ...creds, tokenEndpoint: FIXED_TOKEN_ENDPOINT }, isEdit);
}

// Only the active method's fields; a blank secret is left out (keep the vaulted one).
export function buildServiceNowCredentialFields(authMethod, creds) {
  const { tokenEndpoint: _fixed, ...fields } = buildCredentialFields(authMethod, creds);
  return fields;
}

export function canSubmitConnection({ displayName, baseUrl, authMethod, creds, isEdit }) {
  return !!(String(displayName ?? '').trim() && String(baseUrl ?? '').trim()
    && canSubmitServiceNowCredentials(authMethod, creds, isEdit));
}

export function canSubmitEntraLink({ entraAnchorField, entraTenantId }) {
  return isValidAnchorField(entraAnchorField) && isValidTenantId(entraTenantId);
}

// Why the link step will skip, or null when it will run. The crawler skips
// (it does not fail) without a field and a tenant, so the wizard says so.
export function entraLinkNotice({ entraAnchorField, entraTenantId, selectedObjects }) {
  if (selectedObjects && selectedObjects.entraLinks === false) return null;
  if (!String(entraAnchorField ?? '').trim()) return 'No anchor field: accounts are not linked to Entra ID.';
  if (!String(entraTenantId ?? '').trim()) return 'Enter the Entra tenant id, or no accounts are linked.';
  return null;
}

// Memberships, role grants, managers and links all hang off users, groups or
// roles; with those off the crawler reads nothing for them.
export function objectSelectionWarning(selected) {
  if (!selected.users && !selected.groups && !selected.roles && !selected.businessApps) return 'Select at least one of users, groups, roles or business applications.';
  const needsUsers = ['groupMembers', 'roleAssignments', 'groupOwners', 'entraLinks'].filter(k => selected[k]);
  if (needsUsers.length && !selected.users) return 'Memberships, role assignments, managers and Entra links need users.';
  if (selected.groupMembers && !selected.groups) return 'Group members need groups.';
  if (selected.roleAssignments && !selected.roles) return 'Role assignments need roles.';
  if (selected.groupOwners && !selected.groups) return 'Group managers need groups.';
  return null;
}

export function canSubmitObjects(selected) {
  return !objectSelectionWarning(selected)?.startsWith('Select');
}

export function buildServiceNowConfigPayload({
  baseUrl = '', authMethod = 'BasicAuth', entraAnchorField, entraTenantId, systemName, pageSize,
  network, selectedObjects = {}, schedules,
}) {
  const parsedPageSize = parseInt(pageSize, 10);
  const config = {
    // Saved resolved: the API's URL guard runs on save and cannot parse a bare name.
    baseUrl: resolveInstanceUrl(baseUrl),
    authMethod,
    // Always written: '' is how the crawler knows to link nothing.
    entraAnchorField: String(entraAnchorField ?? '').trim(),
    // Connector-URL opt-ins — always written, so turning one off on edit sticks.
    allowPrivateNetwork: network?.allowPrivateNetwork === true,
    allowInsecureHttp: network?.allowInsecureHttp === true,
    pageSize: Number.isInteger(parsedPageSize) ? Math.min(10000, Math.max(100, parsedPageSize)) : 1000,
    selectedObjects: Object.fromEntries(OBJECT_OPTIONS.map(o => [o.key, selectedObjects[o.key] !== false])),
  };
  const tenant = String(entraTenantId ?? '').trim();
  if (tenant) config.entraTenantId = tenant;
  // An override: blank leaves the key out so the system follows the crawler name.
  if (systemName && systemName.trim()) config.systemName = systemName.trim();
  if (schedules && schedules.length) config.schedules = schedules;
  return config;
}
