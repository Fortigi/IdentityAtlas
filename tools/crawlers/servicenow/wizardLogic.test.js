/**
 * Unit tests for the ServiceNow wizard's pure helpers: seeding, step gates and
 * the saved payload. Runs under the UI's vitest.
 */
import { describe, it, expect } from 'vitest';
import {
  buildServiceNowConfigPayload, buildServiceNowCredentialFields, canSubmitConnection, canSubmitEntraLink,
  canSubmitObjects, canSubmitServiceNowCredentials, entraLinkNotice, isValidAnchorField, isValidTenantId,
  objectSelectionWarning, resolveInstanceUrl, seedWizardState,
} from './wizardLogic.js';

const TENANT = '72f988bf-86f1-41af-91ab-2d7cd011db47';
const allOn = { users: true, groups: true, roles: true, groupMembers: true, roleAssignments: true, groupOwners: true, entraLinks: true, businessApps: true };
const basic = { username: 'svc-ia', password: 'pw', clientId: '', clientSecret: '' };
const oauth = { username: '', password: '', clientId: 'abc', clientSecret: 's3cret' };

describe('resolveInstanceUrl', () => {
  it('turns a bare instance name into its service-now.com URL', () => {
    expect(resolveInstanceUrl(' dev12345 ')).toBe('https://dev12345.service-now.com');
  });

  it('adds only a scheme to a host, and keeps a URL as typed minus trailing slashes', () => {
    expect(resolveInstanceUrl('snow.corp.example')).toBe('https://snow.corp.example');
    expect(resolveInstanceUrl('http://10.0.0.5:8080//')).toBe('http://10.0.0.5:8080');
    expect(resolveInstanceUrl('   ')).toBe('');
  });
});

describe('isValidAnchorField / isValidTenantId', () => {
  it('accepts a field name or blank, and rejects a dotted path or spaces', () => {
    expect(isValidAnchorField('u_entra_object_id')).toBe(true);
    expect(isValidAnchorField('')).toBe(true);
    expect(isValidAnchorField('u_entra.id')).toBe(false);
    expect(isValidAnchorField('u entra')).toBe(false);
  });

  it('accepts a GUID or blank, and rejects a domain name', () => {
    expect(isValidTenantId(` ${TENANT} `)).toBe(true);
    expect(isValidTenantId('')).toBe(true);
    expect(isValidTenantId('contoso.onmicrosoft.com')).toBe(false);
    expect(isValidTenantId(TENANT.slice(0, -1))).toBe(false);
  });
});

describe('credential gates', () => {
  it('BasicAuth needs a username and a password, except that edit may keep the stored password', () => {
    expect(canSubmitServiceNowCredentials('BasicAuth', basic, false)).toBe(true);
    expect(canSubmitServiceNowCredentials('BasicAuth', { ...basic, password: '' }, false)).toBe(false);
    expect(canSubmitServiceNowCredentials('BasicAuth', { ...basic, password: '' }, true)).toBe(true);
    expect(canSubmitServiceNowCredentials('BasicAuth', { ...basic, username: ' ' }, true)).toBe(false);
  });

  it('OAuth2CC needs a client id and secret but no token endpoint', () => {
    expect(canSubmitServiceNowCredentials('OAuth2CC', oauth, false)).toBe(true);
    expect(canSubmitServiceNowCredentials('OAuth2CC', { ...oauth, clientSecret: '' }, false)).toBe(false);
    expect(canSubmitServiceNowCredentials('OAuth2CC', { ...oauth, clientSecret: '' }, true)).toBe(true);
    expect(canSubmitServiceNowCredentials('OAuth2CC', { ...oauth, clientId: '' }, true)).toBe(false);
  });

  it('does not accept a username and password as OAuth credentials, nor an unknown method', () => {
    expect(canSubmitServiceNowCredentials('OAuth2CC', basic, false)).toBe(false);
    expect(canSubmitServiceNowCredentials('ApiToken', { ...basic, apiToken: 't' }, false)).toBe(false);
  });

  it('sends only the active method\'s fields, never a token endpoint, and drops a blank secret', () => {
    const both = { ...basic, ...oauth, username: 'svc-ia', password: 'pw' };
    expect(buildServiceNowCredentialFields('BasicAuth', both)).toEqual({ username: 'svc-ia', password: 'pw' });
    expect(buildServiceNowCredentialFields('OAuth2CC', both)).toEqual({ clientId: 'abc', clientSecret: 's3cret' });
    expect(buildServiceNowCredentialFields('OAuth2CC', { ...oauth, clientSecret: '  ' })).toEqual({ clientId: 'abc' });
  });
});

describe('canSubmitConnection', () => {
  const ok = { displayName: 'SN', baseUrl: 'dev12345', authMethod: 'BasicAuth', creds: basic, isEdit: false };
  it('passes a complete connection', () => {
    expect(canSubmitConnection(ok)).toBe(true);
  });

  it.each([
    ['name', { displayName: ' ' }],
    ['instance', { baseUrl: '' }],
    ['credential', { creds: { ...basic, password: '' } }],
    ['method/credential mismatch', { authMethod: 'OAuth2CC' }],
  ])('blocks a missing %s', (_, patch) => {
    expect(canSubmitConnection({ ...ok, ...patch })).toBe(false);
  });
});

describe('Entra link step', () => {
  it('gates on a valid field name and tenant id, both optional', () => {
    expect(canSubmitEntraLink({ entraAnchorField: 'u_entra_object_id', entraTenantId: TENANT })).toBe(true);
    expect(canSubmitEntraLink({ entraAnchorField: '', entraTenantId: '' })).toBe(true);
    expect(canSubmitEntraLink({ entraAnchorField: 'u-x', entraTenantId: TENANT })).toBe(false);
    expect(canSubmitEntraLink({ entraAnchorField: 'u_x', entraTenantId: 'contoso' })).toBe(false);
  });

  it('says when no account will be linked, and why', () => {
    expect(entraLinkNotice({ entraAnchorField: 'u_x', entraTenantId: TENANT, selectedObjects: allOn })).toBeNull();
    expect(entraLinkNotice({ entraAnchorField: ' ', entraTenantId: TENANT, selectedObjects: allOn })).toMatch(/No anchor field/);
    expect(entraLinkNotice({ entraAnchorField: 'u_x', entraTenantId: '', selectedObjects: allOn })).toMatch(/tenant id/);
  });

  it('stays quiet when Entra links are switched off', () => {
    expect(entraLinkNotice({ entraAnchorField: '', entraTenantId: '', selectedObjects: { ...allOn, entraLinks: false } })).toBeNull();
  });
});

describe('objectSelectionWarning / canSubmitObjects', () => {
  it('is quiet for the default selection', () => {
    expect(objectSelectionWarning(allOn)).toBeNull();
    expect(canSubmitObjects(allOn)).toBe(true);
  });

  it('blocks a selection with nothing to read', () => {
    const none = Object.fromEntries(Object.keys(allOn).map(k => [k, false]));
    expect(objectSelectionWarning(none)).toMatch(/^Select/);
    expect(canSubmitObjects(none)).toBe(false);
    expect(canSubmitObjects({ ...none, roles: true })).toBe(true);
    expect(canSubmitObjects({ ...none, businessApps: true })).toBe(true);
    expect(objectSelectionWarning({ ...none, businessApps: true })).toBeNull();
  });

  it('warns, without blocking, about links whose ends are not read', () => {
    expect(objectSelectionWarning({ ...allOn, users: false })).toMatch(/need users/);
    expect(objectSelectionWarning({ ...allOn, groups: false, groupOwners: false })).toBe('Group members need groups.');
    expect(objectSelectionWarning({ ...allOn, roles: false })).toBe('Role assignments need roles.');
    expect(objectSelectionWarning({ ...allOn, groups: false, groupMembers: false })).toBe('Group managers need groups.');
    expect(canSubmitObjects({ ...allOn, roles: false })).toBe(true);
  });
});

describe('seedWizardState', () => {
  it('defaults a new crawler to basic auth, the default anchor field and everything on', () => {
    const s = seedWizardState(null);
    expect(s.authMethod).toBe('BasicAuth');
    expect(s.entraAnchorField).toBe('u_entra_object_id');
    expect(s.displayName).toBe('ServiceNow');
    expect(s.pageSize).toBe(1000);
    expect(s.selectedObjects).toEqual(allOn);
  });

  it('keeps a stored blank anchor field blank (no linking) and switched-off objects off', () => {
    const s = seedWizardState({
      displayName: 'Prod SN', baseUrl: 'prod1', authMethod: 'OAuth2CC', entraAnchorField: '', entraTenantId: TENANT,
      pageSize: 500, selectedObjects: { groupOwners: false },
    });
    expect(s.entraAnchorField).toBe('');
    expect(s.authMethod).toBe('OAuth2CC');
    expect(s.entraTenantId).toBe(TENANT);
    expect(s.pageSize).toBe(500);
    expect(s.selectedObjects.groupOwners).toBe(false);
    expect(s.selectedObjects.roles).toBe(true);
  });

  it('falls back to basic auth for an auth method this crawler does not know', () => {
    expect(seedWizardState({ authMethod: 'ApiToken' }).authMethod).toBe('BasicAuth');
  });
});

describe('buildServiceNowConfigPayload', () => {
  it('trims, clamps and writes the anchor field and network flags even when blank or off', () => {
    const p = buildServiceNowConfigPayload({
      baseUrl: ' https://dev1.service-now.com/ ', authMethod: 'OAuth2CC', entraAnchorField: '  ', entraTenantId: ' ',
      systemName: ' ', pageSize: '50', network: { allowPrivateNetwork: true }, selectedObjects: { ...allOn, entraLinks: false },
    });
    expect(p).toEqual({
      baseUrl: 'https://dev1.service-now.com', authMethod: 'OAuth2CC', entraAnchorField: '',
      allowPrivateNetwork: true, allowInsecureHttp: false, pageSize: 100,
      selectedObjects: { ...allOn, entraLinks: false },
    });
  });

  it('keeps a tenant, a system name and schedules, and falls back to 1000 for a bad page size', () => {
    const schedules = [{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0 }];
    const p = buildServiceNowConfigPayload({
      baseUrl: 'dev1', entraAnchorField: ' u_oid ', entraTenantId: ` ${TENANT} `, systemName: ' Prod SN ',
      pageSize: 'x', schedules,
    });
    expect(p.baseUrl).toBe('https://dev1.service-now.com');
    expect(p.authMethod).toBe('BasicAuth');
    expect(p.entraAnchorField).toBe('u_oid');
    expect(p.entraTenantId).toBe(TENANT);
    expect(p.systemName).toBe('Prod SN');
    expect(p.pageSize).toBe(1000);
    expect(p.schedules).toBe(schedules);
    expect(p.selectedObjects).toEqual(allOn);
  });

  it('caps the page size at 10000', () => {
    expect(buildServiceNowConfigPayload({ pageSize: 50000 }).pageSize).toBe(10000);
    expect(buildServiceNowConfigPayload({ pageSize: '2500' }).pageSize).toBe(2500);
  });
});
