import { describe, it, expect } from 'vitest';
import { groupOf, levelPathOf, arrangeUnits, isLevelKey, LEVEL_PREFIX, MAX_LEVELS } from './levels.js';

const unit = (key, levelPath, over = {}) => ({ key, name: key, parentKey: null, levelPath, firstRow: 1, ...over });

describe('groupOf', () => {
  const status = { column: 'Status', groups: { Closed: 'Finished', Cancelled: ' Finished ', Odd: '  ', Num: 7 } };
  it('renames a value to its group, trimmed', () => {
    expect(groupOf(status, 'Closed')).toBe('Finished');
    expect(groupOf(status, ' Cancelled ')).toBe('Finished');
  });
  it('keeps a value without a group, or with a blank or non-text one', () => {
    expect(groupOf(status, 'Active')).toBe('Active');
    expect(groupOf(status, 'Odd')).toBe('Odd');
    expect(groupOf(status, 'Num')).toBe('Num');
    expect(groupOf({ column: 'Status' }, ' On hold ')).toBe('On hold');
  });
  it('puts an empty cell in "No <column>"', () => {
    expect(groupOf(status, '  ')).toBe('No Status');
    expect(groupOf(status, undefined)).toBe('No Status');
    expect(groupOf(status, null)).toBe('No Status');
  });
});

describe('levelPathOf', () => {
  it('reads each level from the row, outermost first', () => {
    const levels = [{ column: 'Status', groups: { Closed: 'Finished' } }, { column: 'Dept' }];
    expect(levelPathOf({ Status: 'Closed', Dept: 'IT' }, levels)).toEqual(['Finished', 'IT']);
    expect(levelPathOf(undefined, levels)).toEqual(['No Status', 'No Dept']);
  });
});

describe('isLevelKey', () => {
  it('knows a group key from a unit key', () => {
    expect(isLevelKey(`${LEVEL_PREFIX}Active`)).toBe(true);
    expect(isLevelKey('Active')).toBe(false);
    expect(isLevelKey(null)).toBe(false);
  });
});

describe('arrangeUnits', () => {
  it('makes each group once, parents first, and moves the top units under their innermost group', () => {
    const units = [unit('P1', ['Active', 'IT']), unit('P2', ['Finished', 'IT'], { firstRow: 2 }), unit('P3', ['Active', 'IT'], { firstRow: 3 })];
    const groups = arrangeUnits(units, [{ column: 'Status' }, { column: 'Dept' }]);
    expect(groups.map(g => [g.key, g.name, g.parentKey, g.firstRow])).toEqual([
      [`${LEVEL_PREFIX}Active`, 'Active', null, 1],
      [`${LEVEL_PREFIX}Active › IT`, 'IT', `${LEVEL_PREFIX}Active`, 1],
      [`${LEVEL_PREFIX}Finished`, 'Finished', null, 2],
      [`${LEVEL_PREFIX}Finished › IT`, 'IT', `${LEVEL_PREFIX}Finished`, 2],
    ]);
    expect(groups.every(g => g.level && g.owner === null && Object.keys(g.members).length === 0)).toBe(true);
    // Each group says which column it groups by: a status group, then a department group.
    expect(groups.map(g => g.attributes.groupedBy)).toEqual(['Status', 'Dept', 'Status', 'Dept']);
    expect(units.map(u => u.parentKey)).toEqual([`${LEVEL_PREFIX}Active › IT`, `${LEVEL_PREFIX}Finished › IT`, `${LEVEL_PREFIX}Active › IT`]);
  });

  it('leaves a unit with a parent in the list, or without a path, where it is', () => {
    const units = [unit('P1', ['Active']), unit('P1a', ['Finished'], { parentKey: 'P1' }), unit('X', null)];
    const groups = arrangeUnits(units, [{ column: 'Status' }]);
    expect(groups.map(g => g.key)).toEqual([`${LEVEL_PREFIX}Active`]);
    expect(units.map(u => u.parentKey)).toEqual([`${LEVEL_PREFIX}Active`, 'P1', null]);
  });

  it('does nothing without levels', () => {
    const units = [unit('P1', ['Active'])];
    expect(arrangeUnits(units, [])).toEqual([]);
    expect(arrangeUnits(units, undefined)).toEqual([]);
    expect(units[0].parentKey).toBe(null);
  });

  it('allows a few levels', () => { expect(MAX_LEVELS).toBe(3); });
});
