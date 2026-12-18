import { describe, it, expect } from 'vitest';
import {
  DEFAULT_EXCLUDED_SHARES, buildFileShareConfigPayload, canSubmitConnection, canSubmitScope, deriveBaseDn,
  isValidBaseDn, isValidSidList, parseList, seedWizardState,
} from './wizardLogic.js';

describe('parseList', () => {
  it('splits on newlines, commas and semicolons and drops blanks', () => {
    expect(parseList(' Finance ,HR\n\nIT;Sales ')).toEqual(['Finance', 'HR', 'IT', 'Sales']);
    expect(parseList(undefined)).toEqual([]);
  });
});

describe('deriveBaseDn', () => {
  it('takes the domain part of a host name', () => {
    expect(deriveBaseDn('LAB-DC-01.lab.identityatlas.io')).toBe('DC=lab,DC=identityatlas,DC=io');
  });

  it('gives nothing for an address, a single label or a blank', () => {
    expect(deriveBaseDn('10.12.0.157')).toBeNull();
    expect(deriveBaseDn('fs01')).toBeNull();
    expect(deriveBaseDn('  ')).toBeNull();
  });
});

describe('validators', () => {
  it('accepts a blank or well-formed base DN only', () => {
    expect(isValidBaseDn('')).toBe(true);
    expect(isValidBaseDn('DC=corp, DC=local')).toBe(true);
    expect(isValidBaseDn('corp.local')).toBe(false);
  });

  it('accepts a list of SIDs only', () => {
    expect(isValidSidList('S-1-5-21-1-2-3-1105\ns-1-1-0')).toBe(true);
    expect(isValidSidList('')).toBe(true);
    expect(isValidSidList('S-1-5-21-1-2-3-1105, alice')).toBe(false);
  });
});

describe('canSubmitConnection', () => {
  it('needs a name, a host and a directory it can name', () => {
    expect(canSubmitConnection({ displayName: 'FS', host: 'fs01.corp.local', directoryBaseDn: '' })).toBe(true);
    expect(canSubmitConnection({ displayName: 'FS', host: '10.0.0.5', directoryBaseDn: '' })).toBe(false);
    expect(canSubmitConnection({ displayName: 'FS', host: '10.0.0.5', directoryBaseDn: 'DC=corp,DC=local' })).toBe(true);
    expect(canSubmitConnection({ displayName: 'FS', host: 'fs01.corp.local', directoryBaseDn: 'corp' })).toBe(false);
    expect(canSubmitConnection({ displayName: ' ', host: 'fs01.corp.local', directoryBaseDn: '' })).toBe(false);
    expect(canSubmitConnection({ displayName: 'FS', host: '', directoryBaseDn: 'DC=c' })).toBe(false);
  });
});

describe('canSubmitScope', () => {
  it('bounds depth to 0..32, folders to at least 1, and wants valid SIDs', () => {
    expect(canSubmitScope({ maxDepth: 0, maxFolders: 1, excludeTrusteeSids: '' })).toBe(true);
    expect(canSubmitScope({ maxDepth: 32, maxFolders: '5000', excludeTrusteeSids: '' })).toBe(true);
    expect(canSubmitScope({ maxDepth: 33, maxFolders: 5000, excludeTrusteeSids: '' })).toBe(false);
    expect(canSubmitScope({ maxDepth: '', maxFolders: 5000, excludeTrusteeSids: '' })).toBe(false);
    expect(canSubmitScope({ maxDepth: 4, maxFolders: 0, excludeTrusteeSids: '' })).toBe(false);
    expect(canSubmitScope({ maxDepth: 4, maxFolders: 10, excludeTrusteeSids: 'bob' })).toBe(false);
  });
});

describe('seedWizardState', () => {
  it('defaults a new crawler, excluding the logon and policy shares', () => {
    const s = seedWizardState(null);
    expect(s.displayName).toBe('File shares');
    expect(s.excludeShares).toBe(DEFAULT_EXCLUDED_SHARES.join('\n'));
    expect(s.maxDepth).toBe(4);
    expect(s.maxFolders).toBe(5000);
    expect(s.includeHiddenShares).toBe(false);
  });

  it('seeds a stored config, lists one per line', () => {
    const s = seedWizardState({ displayName: 'FS01', host: 'fs01', includeShares: ['A', 'B'], excludeShares: [], maxDepth: 0, includeHiddenShares: true, excludeTrusteeSids: ['S-1-1-0'] });
    expect(s.includeShares).toBe('A\nB');
    expect(s.excludeShares).toBe('');
    expect(s.maxDepth).toBe(0);
    expect(s.includeHiddenShares).toBe(true);
    expect(s.excludeTrusteeSids).toBe('S-1-1-0');
  });
});

describe('buildFileShareConfigPayload', () => {
  it('trims, splits lists, upper-cases SIDs and leaves blank overrides out', () => {
    expect(buildFileShareConfigPayload({
      host: ' fs01.corp.local ', domain: ' ', directoryBaseDn: '', includeShares: 'Finance\nHR', excludeShares: 'NETLOGON',
      includeHiddenShares: 'yes', maxDepth: '2', maxFolders: 'x', excludeTrusteeSids: 's-1-5-21-1-2-3-4', systemName: '', schedules: [],
    })).toEqual({
      host: 'fs01.corp.local', includeShares: ['Finance', 'HR'], excludeShares: ['NETLOGON'], includeHiddenShares: false,
      maxDepth: 2, maxFolders: 5000, excludeTrusteeSids: ['S-1-5-21-1-2-3-4'],
    });
  });

  it('keeps the overrides that were filled in', () => {
    const sched = [{ enabled: true }];
    const p = buildFileShareConfigPayload({ host: 'fs', domain: 'CORP', directoryBaseDn: 'DC=corp,DC=local', systemName: ' FS01 ', includeHiddenShares: true, schedules: sched });
    expect(p.domain).toBe('CORP');
    expect(p.directoryBaseDn).toBe('DC=corp,DC=local');
    expect(p.systemName).toBe('FS01');
    expect(p.includeHiddenShares).toBe(true);
    expect(p.schedules).toBe(sched);
    expect(p.maxDepth).toBe(4);
  });
});
