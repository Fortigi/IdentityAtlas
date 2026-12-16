import { describe, it, expect, vi } from 'vitest';
import { holdingRow, accountHoldings, grantPaths, HOLDINGS_MAX } from './holdings.js';

const row = (over) => ({ id: 'r1', label: 'Sales', type: 'Group', system: 'Entra ID', assignmentType: 'Direct', governed: false, roles: null, through: null, owned: null, ...over });

describe('holdingRow — how she has it', () => {
  it('a plain Direct assignment is direct, through nothing', () => {
    expect(holdingRow(row())).toEqual({ id: 'r1', label: 'Sales', type: 'Group', system: 'Entra ID', how: 'direct', through: [] });
  });
  it('a governed one (a business role she holds) is still direct', () => {
    expect(holdingRow(row({ type: 'BusinessRole', governed: true })).how).toBe('direct');
  });
  it('a Direct one a business role of hers delivers is via that role, every role named, sorted', () => {
    expect(holdingRow(row({ roles: ['Role B', 'Role A'] }))).toMatchObject({ how: 'role', through: ['Role A', 'Role B'] });
  });
  it('an empty role list is direct', () => {
    expect(holdingRow(row({ roles: [] })).how).toBe('direct');
  });
  it('an Indirect one is nested, through what she holds that holds it', () => {
    expect(holdingRow(row({ assignmentType: 'Indirect', through: ['Team Z', 'Team A'], roles: ['Role'] }))).toMatchObject({ how: 'nested', through: ['Team A', 'Team Z'] });
  });
  it('an Indirect one whose link is further away is nested through nothing named', () => {
    expect(holdingRow(row({ assignmentType: 'Indirect', through: null })).through).toEqual([]);
  });
  it('an Eligible one is eligible, even when a role delivers it', () => {
    expect(holdingRow(row({ assignmentType: 'Eligible', roles: ['Role'] }))).toMatchObject({ how: 'eligible', through: [] });
  });
  it('an ownership record is listed as the resource it is about', () => {
    expect(holdingRow(row({ id: 'rec', label: 'Sales (owners)', type: 'GroupOwnership', owned: { id: 'g1', label: 'Sales', type: 'Group' } })))
      .toEqual({ id: 'g1', label: 'Sales', type: 'Group', system: 'Entra ID', how: 'owner', through: [] });
  });
  it('a record whose resource is gone is still an ownership, under its own name', () => {
    expect(holdingRow(row({ id: 'rec', label: 'Old (owners)', type: 'ApplicationOwnership' }))).toMatchObject({ id: 'rec', label: 'Old (owners)', how: 'owner' });
  });
  it('falls back to the id for a missing name, and null for a missing type and system', () => {
    expect(holdingRow(row({ label: null, type: null, system: null }))).toMatchObject({ label: 'r1', type: null, system: null });
    expect(holdingRow(row({ type: 'GroupOwnership', owned: { id: 'g1' } }))).toMatchObject({ label: 'g1', type: null });
  });
});

describe('accountHoldings', () => {
  it('reads the rows of the account asked for and shapes each', async () => {
    const load = vi.fn(async () => ({ rows: [row(), row({ id: 'r2', assignmentType: 'Eligible' })] }));
    const out = await accountHoldings('p1', load);
    expect(load).toHaveBeenCalledWith('p1');
    expect(out.holdings.map(h => h.how)).toEqual(['direct', 'eligible']);
    expect(out.truncated).toBe(false);
  });
  it('keeps HOLDINGS_MAX rows and says the rest were cut', async () => {
    const rows = Array.from({ length: HOLDINGS_MAX + 1 }, (_, i) => row({ id: `r${i}` }));
    const out = await accountHoldings('p1', async () => ({ rows }));
    expect(out.holdings).toHaveLength(HOLDINGS_MAX);
    expect(out.truncated).toBe(true);
  });
  it('puts the usage answer on the row it is about, and on no other', async () => {
    const load = async () => ({ rows: [row(), row({ id: 'r2' })] });
    const loadUsage = vi.fn(async () => new Map([['r2', { status: 'notUsed' }]]));
    const out = await accountHoldings('p1', load, loadUsage);
    expect(loadUsage).toHaveBeenCalledWith('p1');
    expect(out.holdings.map(h => h.usage)).toEqual([undefined, { status: 'notUsed' }]);
    expect('usage' in out.holdings[0]).toBe(false);
  });
  it('lists without usage when reading it fails', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await accountHoldings('p1', async () => ({ rows: [row()] }), async () => { throw new Error('boom'); });
    expect(out.holdings).toHaveLength(1);
    expect('usage' in out.holdings[0]).toBe(false);
    expect(quiet).toHaveBeenCalledWith('holdings: usage per grant failed:', 'boom');
    quiet.mockRestore();
  });
  it('exactly HOLDINGS_MAX rows is not cut', async () => {
    const rows = Array.from({ length: HOLDINGS_MAX }, (_, i) => row({ id: `r${i}` }));
    expect((await accountHoldings('p1', async () => ({ rows }))).truncated).toBe(false);
  });
});

// ServiceNow-shaped: a group grants a role, the role contains roles.
const link = (parent, child, parentLabel = parent.toUpperCase()) => ({ parent, child, parentLabel });

describe('grantPaths — the GrantsAccessTo chain from what she holds directly', () => {
  it('names every step before the holding, root first', () => {
    const paths = grantPaths([link('ops', 'itil'), link('itil', 'cmdb')], ['ops']);
    expect(paths.get('itil')).toEqual(['OPS']);
    expect(paths.get('cmdb')).toEqual(['OPS → ITIL']);
  });
  it('keeps the shortest chain from a root when there are two', () => {
    const paths = grantPaths([link('ops', 'itil'), link('itil', 'cmdb'), link('ops', 'cmdb')], ['ops']);
    expect(paths.get('cmdb')).toEqual(['OPS']);
  });
  it('one chain per root that reaches it', () => {
    const paths = grantPaths([link('ops', 'cmdb'), link('dev', 'cmdb')], ['ops', 'dev']);
    expect(paths.get('cmdb').sort()).toEqual(['DEV', 'OPS']);
  });
  it('stops at a loop and gives the root no chain to itself', () => {
    const paths = grantPaths([link('ops', 'itil'), link('itil', 'ops')], ['ops']);
    expect(paths.get('itil')).toEqual(['OPS']);
    expect(paths.has('ops')).toBe(false);
  });
  it('starts only at a root: links from something she does not hold directly are not a chain', () => {
    expect(grantPaths([link('other', 'cmdb')], ['ops']).size).toBe(0);
  });
  it('a parent without a name is named by its id', () => {
    expect(grantPaths([{ parent: 'ops', child: 'itil', parentLabel: null }], ['ops']).get('itil')).toEqual(['ops']);
  });
});

describe('holdingRow — chains through GrantsAccessTo', () => {
  it('an Indirect one lists its groups and its chains together, once each, sorted', () => {
    expect(holdingRow(row({ assignmentType: 'Indirect', through: ['Team Z'] }), ['Ops → itil', 'Team Z', 'Admins']).through)
      .toEqual(['Admins', 'Ops → itil', 'Team Z']);
  });
  it('a Direct one is direct, whatever chain also reaches it', () => {
    expect(holdingRow(row(), ['Ops'])).toMatchObject({ how: 'direct', through: [] });
  });
});

describe('accountHoldings — chains', () => {
  const ops = row({ id: 'ops', label: 'Ops' });
  const cmdb = row({ id: 'cmdb', label: 'cmdb_read', type: 'ServiceNowRole', assignmentType: 'Indirect' });
  it('an Indirect holding comes through the chain from a group she holds directly', async () => {
    const out = await accountHoldings('p1', async () => ({ rows: [ops, cmdb], links: [link('ops', 'itil', 'Ops'), link('itil', 'cmdb', 'itil')] }));
    expect(out.holdings.find(h => h.id === 'cmdb').through).toEqual(['Ops → itil']);
  });
  it('an Eligible holding or an ownership record is no start of a chain', async () => {
    const rows = [row({ id: 'pim', assignmentType: 'Eligible' }), row({ id: 'rec', type: 'GroupOwnership' }), cmdb];
    const out = await accountHoldings('p1', async () => ({ rows, links: [link('pim', 'cmdb'), link('rec', 'cmdb')] }));
    expect(out.holdings.find(h => h.id === 'cmdb').through).toEqual([]);
  });
});

describe('holdingRow — a group provisioned from another system', () => {
  const src = { id: 'eg', label: 'APP-ServiceNow-Requester', system: 'EntraID' };
  it('carries the group it is a copy of, whatever way she holds it', () => {
    expect(holdingRow(row({ syncedFrom: src }))).toEqual({ id: 'r1', label: 'Sales', type: 'Group', system: 'Entra ID', how: 'direct', through: [], syncedFrom: src });
    expect(holdingRow(row({ assignmentType: 'Indirect', syncedFrom: src })).syncedFrom).toEqual(src);
  });
  it('a group that is no copy has no syncedFrom at all', () => {
    expect('syncedFrom' in holdingRow(row())).toBe(false);
  });
});
