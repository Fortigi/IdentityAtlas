// The one UI registry of principal types, built from the closed vocabulary (#1887).
//
// Two things are worth asserting here and nowhere else. First, that the
// registry really reads `tools/crawlers/shared/vocabularies/principal-types.json`
// — a map that silently fell back to a literal would pass every per-type
// assertion below while defeating the whole slice. Second, the NEUTRAL DEFAULT:
// a type that carries only its semantic fields must still render, because that
// is exactly what adding a principal type now looks like, and a thrown
// `undefined` or a blank label is the failure mode. The defaults are therefore
// tested against a stubbed entry list, not by editing the shipped JSON.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  PRINCIPAL_TYPES, PRINCIPAL_TYPE_ENTRIES, NON_HUMAN_PRINCIPAL_TYPES, ALL_TYPES_TAB,
  principalTypeEntry, principalTypeLabel, principalTypeWord, principalTypeBadge,
  principalTypeGraphKeys, isNonHumanPrincipalType, principalTypeTabs,
} from './principalTypeRegistry';

const VOCABULARY = path.resolve(
  fileURLToPath(import.meta.url),
  '../../../../../tools/crawlers/shared/vocabularies/principal-types.json',
);

describe('the registry is the vocabulary', () => {
  it('holds exactly the committed values, in file order', () => {
    const onDisk = JSON.parse(readFileSync(VOCABULARY, 'utf8')).values.map(e => e.value);
    expect(onDisk.length).toBeGreaterThan(1);
    expect(PRINCIPAL_TYPES).toEqual(onDisk);
    expect(PRINCIPAL_TYPE_ENTRIES.map(e => e.value)).toEqual(onDisk);
  });

  it('freezes what it hands out', () => {
    expect(Object.isFrozen(PRINCIPAL_TYPE_ENTRIES)).toBe(true);
    expect(Object.isFrozen(PRINCIPAL_TYPE_ENTRIES[0])).toBe(true);
    expect(Object.isFrozen(PRINCIPAL_TYPES)).toBe(true);
  });

  it('finds an entry by value and nothing by anything else', () => {
    expect(principalTypeEntry('User').value).toBe('User');
    expect(principalTypeEntry('Guest')).toBeUndefined();
    expect(principalTypeEntry(undefined)).toBeUndefined();
    // A Map, not a plain object, so an inherited name resolves to nothing.
    expect(principalTypeEntry('constructor')).toBeUndefined();
  });
});

// The values the maps this registry replaced held, type by type: the Users-page
// tab labels, the plain words, the badge families and the graph keys. Written
// out rather than read off the entries, so "no visual change" is a claim the
// test makes and not one it derives from the thing under test.
describe('every type keeps the presentation it had before the registry', () => {
  it.each([
    ['User',             { label: 'Users',              word: 'Member',          badge: undefined, icon: undefined, chip: undefined }],
    ['ServicePrincipal', { label: 'Service Principals',  word: 'Service account', badge: 'service', icon: 'service', chip: 'service' }],
    ['ManagedIdentity',  { label: 'Managed Identities',  word: 'Service account', badge: 'managed', icon: 'service', chip: 'service' }],
    ['WorkloadIdentity', { label: 'WorkloadIdentity',    word: 'WorkloadIdentity', badge: undefined, icon: 'service', chip: 'service' }],
    ['AIAgent',          { label: 'AI Agents',           word: 'AI agent',        badge: undefined, icon: 'service', chip: 'service' }],
    ['ExternalUser',     { label: 'ExternalUser',        word: 'ExternalUser',    badge: undefined, icon: undefined, chip: undefined }],
    ['SharedMailbox',    { label: 'SharedMailbox',       word: 'SharedMailbox',   badge: undefined, icon: 'mailbox', chip: 'account' }],
    ['MachineAccount',   { label: 'Machine Accounts',    word: 'Machine account', badge: 'machine', icon: 'machine', chip: 'machine' }],
  ])('%s', (type, expected) => {
    expect({
      label: principalTypeLabel(type),
      word: principalTypeWord(type),
      badge: principalTypeBadge(type),
      ...principalTypeGraphKeys(type),
    }).toEqual(expected);
  });
});

describe('the neutral default', () => {
  // A type nobody has given presentation to — the state the dry run of #1887
  // leaves a newly added entry in, and the state a type from a source ahead of
  // us is in for real.
  const UNKNOWN = 'TestRobot';

  it('uses the raw value as both label and word', () => {
    expect(principalTypeLabel(UNKNOWN)).toBe(UNKNOWN);
    expect(principalTypeWord(UNKNOWN)).toBe(UNKNOWN);
  });

  it('names no colour family and no graph keys, so each reader falls back', () => {
    expect(principalTypeBadge(UNKNOWN)).toBeUndefined();
    expect(principalTypeGraphKeys(UNKNOWN)).toEqual({ icon: undefined, chip: undefined });
  });

  it('answers the semantic question with "human", never with undefined', () => {
    expect(isNonHumanPrincipalType(UNKNOWN)).toBe(false);
  });

  it('survives a missing or empty type without throwing', () => {
    for (const value of [undefined, null, '']) {
      expect(() => principalTypeLabel(value)).not.toThrow();
      expect(principalTypeBadge(value)).toBeUndefined();
      expect(isNonHumanPrincipalType(value)).toBe(false);
    }
  });

  // A legacy spelling still stored on an old row. Its word is unchanged by
  // dropping the alias keys, because the fallback returns the raw value — which
  // is what those keys said (#1887 D6).
  it('shows a legacy Member / Guest row as stored', () => {
    expect(principalTypeWord('Member')).toBe('Member');
    expect(principalTypeWord('Guest')).toBe('Guest');
    expect(principalTypeBadge('Deleted')).toBeUndefined();
  });
});

describe('the non-human flag', () => {
  it('is the five account classes that are nobody\'s', () => {
    expect(NON_HUMAN_PRINCIPAL_TYPES)
      .toEqual(['ServicePrincipal', 'ManagedIdentity', 'WorkloadIdentity', 'AIAgent', 'MachineAccount']);
  });

  it('is true for each of them and false for every account a person signs in with', () => {
    for (const type of NON_HUMAN_PRINCIPAL_TYPES) expect(isNonHumanPrincipalType(type), type).toBe(true);
    for (const type of ['User', 'ExternalUser', 'SharedMailbox']) {
      expect(isNonHumanPrincipalType(type), type).toBe(false);
    }
  });

  it('covers every type, so the two halves together are the whole vocabulary', () => {
    const human = PRINCIPAL_TYPES.filter(t => !isNonHumanPrincipalType(t));
    expect([...NON_HUMAN_PRINCIPAL_TYPES, ...human].sort()).toEqual([...PRINCIPAL_TYPES].sort());
  });
});

describe('principalTypeTabs', () => {
  it('starts with All and then follows vocabulary order', () => {
    const tabs = principalTypeTabs();
    expect(tabs[0]).toEqual(ALL_TYPES_TAB);
    const order = tabs.slice(1).map(t => t.key);
    expect(order).toEqual(PRINCIPAL_TYPES.filter(t => order.includes(t)));
  });

  // The exact set and order the page had before the registry: #1887 changes
  // where the tabs come from, not which ones there are.
  it('is the same tab bar the Users page had before', () => {
    expect(principalTypeTabs()).toEqual([
      { key: 'all', label: 'All' },
      { key: 'User', label: 'Users' },
      { key: 'ServicePrincipal', label: 'Service Principals' },
      { key: 'ManagedIdentity', label: 'Managed Identities' },
      { key: 'AIAgent', label: 'AI Agents' },
      { key: 'MachineAccount', label: 'Machine Accounts' },
    ]);
  });

  it('leaves out exactly the types that opt out with tab: false', () => {
    const keys = principalTypeTabs().map(t => t.key);
    const optedOut = PRINCIPAL_TYPE_ENTRIES.filter(e => e.tab === false).map(e => e.value);
    expect(optedOut).toEqual(['WorkloadIdentity', 'ExternalUser', 'SharedMailbox']);
    for (const value of optedOut) expect(keys, value).not.toContain(value);
  });

  it('gives a new type a tab unless it says otherwise', () => {
    // `tab` absent means "yes" — so an entry added with only its semantic fields
    // shows up, which is what the dry run of this slice asks for. Asserted
    // against the real entries: every type that is not opted out has a tab.
    const expected = PRINCIPAL_TYPE_ENTRIES.filter(e => e.tab !== false).map(e => e.value);
    expect(principalTypeTabs().slice(1).map(t => t.key)).toEqual(expected);
  });
});
