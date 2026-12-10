import { describe, it, expect } from 'vitest';
import {
  holdingsUrl, whatOf, whatLabel, holdingFacets, filterHoldings, holdingsSummary, cardFilter, holdingsCsv, syncedNote, ALL_HOLDINGS,
} from './accessGraphHoldings';

const h = (label, type, how, through = []) => ({ id: label.toLowerCase(), label, type, system: 'Entra ID', how, through });
// Groups: 3 direct, 2 via a role, 1 through group nesting; app roles: 1 direct, 2 through group nesting;
// one business role; owner of one group; one Azure role (another type).
const HOLDINGS = [
  h('Sales', 'Group', 'direct'), h('Finance', 'Group', 'direct'), h('All Staff', 'Group', 'direct'),
  h('Miro', 'Group', 'role', ['Role B', 'Role A']), h('Office', 'Group', 'role', ['Role A']),
  h('Parent', 'Group', 'nested', ['Sales']),
  h('Reader', 'AppRole', 'direct'), h('Writer', 'AppRole', 'nested', ['Finance']), h('Admin', 'AppRole', 'nested', ['Sales']),
  h('Role A', 'BusinessRole', 'direct'),
  h('Sales', 'Group', 'owner'),
  h('Contributor', 'AzureRoleAssignment', 'eligible'),
];

describe('what a holding is', () => {
  it('its type, or owner for an ownership; Other without a type', () => {
    expect(whatOf(h('x', 'AppRole', 'direct'))).toBe('AppRole');
    expect(whatOf(h('x', 'Group', 'owner'))).toBe('owner');
    expect(whatOf(h('x', null, 'direct'))).toBe('Other');
  });
  it('named in the plural for the kinds we know, friendly otherwise', () => {
    expect(['Group', 'AppRole', 'BusinessRole', 'owner'].map(whatLabel)).toEqual(['Groups', 'App roles', 'Business roles', 'Owner of']);
    expect(whatLabel('AzureRoleAssignment')).not.toBe('AzureRoleAssignment');
  });
  it('the request names the account', () => {
    expect(holdingsUrl('a b')).toBe('/api/access-graph/principal/a%20b/holdings');
  });
});

describe('holdingFacets', () => {
  it('What: all, then groups, app roles, business roles, other types, ownerships last, each counted', () => {
    const { what } = holdingFacets(HOLDINGS, ALL_HOLDINGS);
    expect(what.map(w => [w.key, w.count])).toEqual([
      ['all', 12], ['Group', 6], ['AppRole', 3], ['BusinessRole', 1], ['AzureRoleAssignment', 1], ['owner', 1],
    ]);
    expect(what[0].label).toBe('All');
  });
  it('How counts only within the chosen What, in a fixed order, leaving out what is not there', () => {
    expect(holdingFacets(HOLDINGS, { what: 'Group', how: 'any' }).how.map(x => [x.key, x.count])).toEqual([['any', 6], ['direct', 3], ['role', 2], ['nested', 1]]);
    expect(holdingFacets(HOLDINGS, { what: 'AppRole', how: 'any' }).how.map(x => [x.key, x.count])).toEqual([['any', 3], ['direct', 1], ['nested', 2]]);
    expect(holdingFacets(HOLDINGS, ALL_HOLDINGS).how.map(x => [x.key, x.count])).toEqual([['any', 12], ['direct', 5], ['role', 2], ['nested', 3], ['eligible', 1]]);
  });
  it('an ownership has no How of its own', () => {
    expect(holdingFacets(HOLDINGS, { what: 'owner', how: 'any' }).how).toEqual([{ key: 'any', label: 'Any', count: 1 }]);
  });
});

describe('filterHoldings', () => {
  const names = (f) => filterHoldings(HOLDINGS, f).map(x => x.label);
  it('every group, by name: direct, via a role and through group nesting together', () => {
    expect(names({ what: 'Group', how: 'any' })).toEqual(['All Staff', 'Finance', 'Miro', 'Office', 'Parent', 'Sales']);
  });
  it('one How across every kind', () => {
    expect(names({ what: 'all', how: 'nested' })).toEqual(['Admin', 'Parent', 'Writer']);
  });
  it('both at once', () => {
    expect(names({ what: 'AppRole', how: 'direct' })).toEqual(['Reader']);
  });
  it('search matches the name or what it comes through, any case, ignoring spaces around it', () => {
    expect(names({ what: 'all', how: 'any', search: ' ROLE a ' })).toEqual(['Miro', 'Office', 'Role A']);
    expect(names({ what: 'AppRole', how: 'any', search: 'sales' })).toEqual(['Admin']);
  });
});

describe('holdingsSummary', () => {
  it('one line per kind, with how when that varies', () => {
    expect(holdingsSummary(HOLDINGS)).toEqual([
      { key: 'Group', label: 'Groups', count: 6, parts: '3 direct · 2 via a business role · 1 through group nesting' },
      { key: 'AppRole', label: 'App roles', count: 3, parts: '1 direct · 2 through group nesting' },
      { key: 'BusinessRole', label: 'Business roles', count: 1, parts: '' },
      { key: 'AzureRoleAssignment', label: whatLabel('AzureRoleAssignment'), count: 1, parts: '' },
      { key: 'owner', label: 'Owner of', count: 1, parts: '' },
    ]);
  });
  it('nothing held, no lines', () => {
    expect(holdingsSummary([])).toEqual([]);
  });
});

describe('cardFilter', () => {
  const card = (rel, over = {}) => ({ kind: 'cluster', side: 'down', anchor: 'principal:c', rel, ...over });
  it('a card on the account stands for its relation', () => {
    expect(cardFilter(card('direct'), 'principal:c')).toEqual({ what: 'all', how: 'direct' });
    expect(cardFilter(card('eligible'), 'principal:c')).toEqual({ what: 'all', how: 'eligible' });
    expect(cardFilter(card('governed'), 'principal:c')).toEqual({ what: 'BusinessRole', how: 'any' });
    expect(cardFilter(card('owner'), 'principal:c')).toEqual({ what: 'owner', how: 'any' });
  });
  it('no card, a card on another node, on the left, or of another relation: none', () => {
    expect(cardFilter(null, 'principal:c')).toBeNull();
    expect(cardFilter(card('direct', { anchor: 'resource:g' }), 'principal:c')).toBeNull();
    expect(cardFilter(card('direct', { side: 'up' }), 'principal:c')).toBeNull();
    expect(cardFilter(card('inContext'), 'principal:c')).toBeNull();
  });
});

describe('holdingsCsv', () => {
  it('a header and one line per row, what it comes through joined, every cell quoted', () => {
    const csv = holdingsCsv([HOLDINGS[3], h('Lone', null, 'weird')]);
    expect(csv.split('\r\n')).toEqual([
      'Name,Type,System,How,Through,Synced from',
      '"Miro","Group","Entra ID","Via a business role","Role B; Role A",""',
      '"Lone","","Entra ID","weird","",""',
    ]);
  });
  it('a name that starts like a formula is defused, and quotes are doubled', () => {
    const csv = holdingsCsv([h('=cmd|x', 'Group', 'direct'), { ...h('Say "hi"', 'Group', 'direct'), system: null }]);
    expect(csv).not.toContain('"=cmd');
    expect(csv).toContain('"Say ""hi""","Group","","Direct","",""');
  });
});

describe('syncedNote — a group another system provisioned', () => {
  const copy = { ...h('APP-Requester', 'Group', 'direct'), syncedFrom: { id: 'eg', label: 'APP-Requester', system: 'EntraID' } };
  it('names the source group and its system', () => {
    expect(syncedNote(copy)).toBe('Copy of APP-Requester in EntraID');
  });
  it('without a system, only the group', () => {
    expect(syncedNote({ ...copy, syncedFrom: { id: 'eg', label: 'APP-Requester', system: null } })).toBe('Copy of APP-Requester');
  });
  it('nothing for a group that is no copy', () => {
    expect(syncedNote(h('Sales', 'Group', 'direct'))).toBe('');
  });
  it('goes into the CSV', () => {
    expect(holdingsCsv([copy]).split('\r\n')[1]).toBe('"APP-Requester","Group","Entra ID","Direct","","Copy of APP-Requester in EntraID"');
  });
});
