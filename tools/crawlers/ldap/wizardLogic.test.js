/**
 * Unit tests for the LDAP wizard's pure helpers: seeding, validation gates and
 * the saved payload. Runs under the UI's vitest.
 */
import { describe, it, expect } from 'vitest';
import {
  buildLdapConfigPayload, canSubmitConnection, defaultPort, isValidBaseDn, isValidCaPem,
  isValidPort, objectSelectionWarning, parsePort, seedWizardState,
} from './wizardLogic.js';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
const allOn = { users: true, computers: true, groups: true, groupMembers: true, groupOwners: true };

describe('ports', () => {
  it('defaults to 636 for LDAPS and 389 otherwise', () => {
    expect(defaultPort('ldaps')).toBe(636);
    expect(defaultPort('starttls')).toBe(389);
    expect(defaultPort('none')).toBe(389);
    expect(defaultPort('weird')).toBe(636);
  });

  it('parses only whole numbers in range', () => {
    expect(parsePort(' 3269 ')).toBe(3269);
    expect(parsePort('0')).toBeNull();
    expect(parsePort('65536')).toBeNull();
    expect(parsePort('63a')).toBeNull();
    expect(isValidPort('')).toBe(true);
    expect(isValidPort('x')).toBe(false);
  });
});

describe('isValidBaseDn', () => {
  it('accepts DC and OU paths, with spaces after commas', () => {
    expect(isValidBaseDn('DC=corp,DC=local')).toBe(true);
    expect(isValidBaseDn('OU=Staff, DC=corp, DC=local')).toBe(true);
  });

  it('rejects a domain name, an empty part and blank', () => {
    expect(isValidBaseDn('corp.local')).toBe(false);
    expect(isValidBaseDn('DC=corp,,DC=local')).toBe(false);
    expect(isValidBaseDn('')).toBe(false);
  });
});

describe('isValidCaPem', () => {
  it('accepts blank or a PEM certificate and rejects other text', () => {
    expect(isValidCaPem('')).toBe(true);
    expect(isValidCaPem(PEM)).toBe(true);
    expect(isValidCaPem('MIIB')).toBe(false);
    expect(isValidCaPem('-----BEGIN CERTIFICATE-----')).toBe(false);
  });
});

describe('canSubmitConnection', () => {
  const ok = { displayName: 'AD', host: 'dc01', port: '', baseDn: 'DC=corp,DC=local', caCertificate: '' };
  it('passes a complete connection', () => {
    expect(canSubmitConnection(ok)).toBe(true);
  });

  it.each([
    ['name', { displayName: ' ' }],
    ['host', { host: '' }],
    ['port', { port: '99999' }],
    ['base DN', { baseDn: 'corp.local' }],
    ['CA', { caCertificate: 'junk' }],
  ])('blocks a bad %s', (_, patch) => {
    expect(canSubmitConnection({ ...ok, ...patch })).toBe(false);
  });
});

describe('objectSelectionWarning', () => {
  it('is quiet for the default selection', () => {
    expect(objectSelectionWarning(allOn)).toBeNull();
  });

  it('warns that members and owners need groups and an account type', () => {
    expect(objectSelectionWarning({ ...allOn, groups: false })).toMatch(/only read when/);
    expect(objectSelectionWarning({ ...allOn, users: false, computers: false })).toMatch(/only read when/);
    expect(objectSelectionWarning({ ...allOn, users: false })).toBeNull();
  });

  it('asks for at least one object type when nothing is readable', () => {
    expect(objectSelectionWarning({ users: false, computers: false, groups: false, groupMembers: false, groupOwners: false }))
      .toBe('Select at least one object type.');
  });
});

describe('seedWizardState', () => {
  it('defaults a new crawler to LDAPS with every object type on', () => {
    const s = seedWizardState(null);
    expect(s.security).toBe('ldaps');
    expect(s.port).toBe('');
    expect(s.displayName).toBe('Active Directory');
    expect(s.selectedObjects).toEqual(allOn);
    expect(s.skipCertificateValidation).toBe(false);
  });

  it('seeds an edit from the stored config, keeping switched-off object types off', () => {
    const s = seedWizardState({
      displayName: 'Corp', host: 'dc01', port: 3269, security: 'starttls', baseDn: 'DC=c',
      caCertificate: PEM, skipCertificateValidation: true, selectedObjects: { computers: false }, pageSize: 200,
    });
    expect(s.port).toBe('3269');
    expect(s.security).toBe('starttls');
    expect(s.caCertificate).toBe(PEM);
    expect(s.skipCertificateValidation).toBe(true);
    expect(s.selectedObjects.computers).toBe(false);
    expect(s.selectedObjects.users).toBe(true);
    expect(s.pageSize).toBe(200);
  });
});

describe('buildLdapConfigPayload', () => {
  it('trims, types and leaves blank optionals out', () => {
    const p = buildLdapConfigPayload({
      host: ' dc01 ', port: '', security: 'ldaps', baseDn: ' DC=corp,DC=local ', caCertificate: '  ',
      systemName: ' ', pageSize: '250', timeoutSeconds: 'x', selectedObjects: { ...allOn, groupOwners: false },
    });
    expect(p).toEqual({
      host: 'dc01', security: 'ldaps', baseDn: 'DC=corp,DC=local', skipCertificateValidation: false,
      pageSize: 250, timeoutSeconds: 120,
      selectedObjects: { ...allOn, groupOwners: false },
    });
  });

  it('keeps a port, a CA, a system name and schedules when given', () => {
    const schedules = [{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0 }];
    const p = buildLdapConfigPayload({
      host: 'dc01', port: '3269', baseDn: 'DC=c', caCertificate: ` ${PEM} `, skipCertificateValidation: true,
      systemName: ' Corp AD ', schedules,
    });
    expect(p.port).toBe(3269);
    expect(p.caCertificate).toBe(PEM);
    expect(p.systemName).toBe('Corp AD');
    expect(p.skipCertificateValidation).toBe(true);
    expect(p.schedules).toBe(schedules);
    expect(p.security).toBe('ldaps');
  });
});
