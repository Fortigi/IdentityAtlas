import { describe, it, expect } from 'vitest';
import { hopsOf, hopOf, HOP_ALIAS } from './linkedHops.js';
import { CONTEXT_ROLE_TYPES } from '../ingest/validation.js';
import { LINKED_PERSON_FIELDS } from './linkedFields.js';

describe('hopsOf / hopOf', () => {
  it('offers a context one hop per role it can be answered for, read as a role holder', () => {
    const hops = hopsOf('context');
    expect(hops.map(h => [h.key, h.label, h.target])).toEqual([
      ['accountable', 'Accountable', 'holder'],
      ['responsible', 'Responsible', 'holder'],
    ]);
    // Derived from the one role list, not a copy of it.
    expect(hops.map(h => h.label)).toEqual(CONTEXT_ROLE_TYPES);
  });

  it('gives an account and a person their manager, each in their own table', () => {
    expect(hopsOf().map(h => [h.key, h.target])).toEqual([['manager', 'account']]);
    expect(hopsOf('person').map(h => [h.key, h.target])).toEqual([['manager', 'person']]);
  });

  it('has no hops from a holder, an unknown target or an inherited member name', () => {
    expect(hopsOf('holder')).toEqual([]);
    expect(hopsOf('nope')).toEqual([]);
    expect(hopsOf('constructor')).toEqual([]);
    expect(hopOf('constructor', 'manager')).toBeNull();
  });

  it('finds a hop by key on its own target only', () => {
    expect(hopOf('context', 'responsible').label).toBe('Responsible');
    expect(hopOf(undefined, 'manager').target).toBe('account');
    expect(hopOf('context', 'manager')).toBeNull();
    expect(hopOf('account', 'accountable')).toBeNull();
  });
});

describe('hop joins', () => {
  it('reads an account\'s manager through managerId, skipping a tombstoned one', () => {
    expect(hopOf('account', 'manager').join('rp', HOP_ALIAS))
      .toBe('JOIN "Principals" hop ON hop.id = rp."managerId" AND hop."deletedAt" IS NULL');
  });

  it('reads a person\'s manager through managerIdentityId', () => {
    expect(hopOf('person', 'manager').join('dr', HOP_ALIAS))
      .toBe('JOIN "Identities" hop ON hop.id = dr."managerIdentityId"');
  });

  it('joins exactly the asked role on the context or on a SameUnitAs view of it, either direction', () => {
    const acc = hopOf('context', 'accountable').join('cx', 'hop');
    expect(acc).toContain(`JOIN "ContextRoles" hopr ON hopr.role = 'Accountable'`);
    expect(acc).not.toContain(`'Responsible'`);
    expect(acc).toContain('hopr."contextId" = cx.id OR EXISTS');
    expect(acc).toContain(`hops."relationshipType" = 'SameUnitAs'`);
    expect(acc).toContain('(hops."contextId" = cx.id AND hops."relatedContextId" = hopr."contextId")');
    expect(acc).toContain('(hops."relatedContextId" = cx.id AND hops."contextId" = hopr."contextId")');
    expect(hopOf('context', 'responsible').join('cx', 'hop')).toContain(`hopr.role = 'Responsible'`);
  });

  it('reads the holder as one row: the live account\'s field, else the person\'s', () => {
    const sql = hopOf('context', 'accountable').join('cx', 'hop');
    expect(sql).toContain('LEFT JOIN "Principals" hopp ON hopp.id = hopr."principalId" AND hopp."deletedAt" IS NULL');
    expect(sql).toContain('LEFT JOIN "Identities" hopi ON hopi.id = hopr."identityId"');
    for (const { field } of LINKED_PERSON_FIELDS) {
      expect(sql).toContain(`COALESCE(hopp."${field}", hopi."${field}") AS "${field}"`);
    }
    expect(sql).toMatch(/CROSS JOIN LATERAL \(SELECT .*\) hop$/);
  });
});
