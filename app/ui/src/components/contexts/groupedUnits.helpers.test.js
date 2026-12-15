import { describe, it, expect } from 'vitest';
import { groupSummary, namesLine, rolesLine } from './groupedUnits.helpers';

describe('groupedUnits.helpers', () => {
  it('counts the units and their members, one and many', () => {
    expect(groupSummary([{ members: 1 }])).toBe('1 unit · 1 member');
    expect(groupSummary([{ members: 14 }, { members: 3 }, {}])).toBe('3 units · 17 members');
    expect(groupSummary([])).toBe('0 units · 0 members');
  });
  it('names the people, or a dash when nobody is named', () => {
    expect(namesLine(['Sara', 'Bas'])).toBe('Sara, Bas');
    expect(namesLine([])).toBe('—');
    expect(namesLine(undefined)).toBe('—');
  });
  it('lists the roles most used first, and how many more there are past the first three', () => {
    const roles = [{ name: 'Team member', members: 9 }, { name: 'Test lead', members: 2 }, { name: 'PM', members: 1 }, { name: 'Architect', members: 1 }, { name: 'Sponsor', members: 1 }];
    expect(rolesLine(roles)).toBe('Team member 9 · Test lead 2 · PM 1 · +2 more');
    expect(rolesLine(roles.slice(0, 3))).toBe('Team member 9 · Test lead 2 · PM 1');
    expect(rolesLine(roles, 1)).toBe('Team member 9 · +4 more');
    expect(rolesLine([])).toBe('—');
    expect(rolesLine(null)).toBe('—');
  });
});
