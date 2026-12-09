import { describe, it, expect, vi } from 'vitest';
import { holdingRow, accountHoldings, HOLDINGS_MAX } from './holdings.js';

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
    const load = vi.fn(async () => [row(), row({ id: 'r2', assignmentType: 'Eligible' })]);
    const out = await accountHoldings('p1', load);
    expect(load).toHaveBeenCalledWith('p1');
    expect(out.holdings.map(h => h.how)).toEqual(['direct', 'eligible']);
    expect(out.truncated).toBe(false);
  });
  it('keeps HOLDINGS_MAX rows and says the rest were cut', async () => {
    const rows = Array.from({ length: HOLDINGS_MAX + 1 }, (_, i) => row({ id: `r${i}` }));
    const out = await accountHoldings('p1', async () => rows);
    expect(out.holdings).toHaveLength(HOLDINGS_MAX);
    expect(out.truncated).toBe(true);
  });
  it('exactly HOLDINGS_MAX rows is not cut', async () => {
    const rows = Array.from({ length: HOLDINGS_MAX }, (_, i) => row({ id: `r${i}` }));
    expect((await accountHoldings('p1', async () => rows)).truncated).toBe(false);
  });
});
