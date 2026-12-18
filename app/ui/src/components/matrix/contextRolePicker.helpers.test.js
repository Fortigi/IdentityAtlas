import { describe, it, expect } from 'vitest';
import { rolePickerOptions } from './contextRolePicker.helpers';

describe('rolePickerOptions', () => {
  it('offers each role name of the context with how many members have it, in the order given', () => {
    expect(rolePickerOptions([{ name: 'Team member', members: 12 }, { name: 'Project manager', members: 1 }], [])).toEqual([
      { name: 'Team member', label: 'Team member (12)' },
      { name: 'Project manager', label: 'Project manager (1)' },
    ]);
  });

  it('keeps a role the condition names that the context no longer has, marked so', () => {
    expect(rolePickerOptions([{ name: 'Tester', members: 2 }], ['Architect', 'Tester'])).toEqual([
      { name: 'Tester', label: 'Tester (2)' },
      { name: 'Architect', label: 'Architect (none now)' },
    ]);
  });

  it('is empty without role names, and skips nameless or odd entries', () => {
    expect(rolePickerOptions([], [])).toEqual([]);
    expect(rolePickerOptions(null, undefined)).toEqual([]);
    expect(rolePickerOptions([{ name: '' }, { members: 3 }, null, { name: 'Lead' }], ['', 7])).toEqual([{ name: 'Lead', label: 'Lead (0)' }]);
  });
});
