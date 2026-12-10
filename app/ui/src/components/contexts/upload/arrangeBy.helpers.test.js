import { describe, it, expect } from 'vitest';
import { levelCandidates, canAddLevel, addLevel, removeLevel, setLevelColumn, renameGroup, levelValues, groupSummary,
  factCandidates, toggleFact, groupsLine } from './arrangeBy.helpers';

const vals = (...pairs) => pairs.map(([value, count]) => ({ value, count }));
const ANALYSIS = {
  limits: { levels: 2, facts: 2 },
  columns: [
    { header: 'Code', values: null }, { header: 'Name', values: vals(['A', 1]) }, { header: 'Status', values: vals(['Active', 3], ['Closed', 2], ['Cancelled', 1]) },
    { header: 'Dept', values: vals(['IT', 4], ['HR', 2]) }, { header: 'Team', values: vals(['x', 1]) }, { header: 'Empty', values: [] }, { header: 'Start', values: null },
  ],
};
const mapping = (over = {}) => ({
  nameColumn: 'Name', keyColumn: 'Code', ownerColumn: null, responsibleColumn: null, parentColumn: null,
  memberColumns: [{ column: 'Team' }], attributeColumns: ['Status'], levels: [], factColumns: [], ...over,
});

describe('levels', () => {
  it('offers the columns with values that nothing else takes', () => {
    expect(levelCandidates(ANALYSIS, mapping())).toEqual(['Status', 'Dept']);
    expect(levelCandidates(ANALYSIS, mapping({ levels: [{ column: 'Status' }], parentColumn: 'Dept' }))).toEqual([]);
  });

  it('adds a level on the first free column, up to the limit', () => {
    const one = addLevel(ANALYSIS, mapping());
    expect(one.levels).toEqual([{ column: 'Status', groups: null }]);
    const two = addLevel(ANALYSIS, one);
    expect(two.levels.map(l => l.column)).toEqual(['Status', 'Dept']);
    expect(canAddLevel(ANALYSIS, two)).toBe(false);
    expect(addLevel(ANALYSIS, two)).toBe(two);
    expect(canAddLevel({ ...ANALYSIS, limits: undefined }, mapping())).toBe(false);
    expect(addLevel(ANALYSIS, mapping({ levels: undefined })).levels).toHaveLength(1);
  });

  it('removes a level, and drops the renames when its column changes', () => {
    const m = mapping({ levels: [{ column: 'Status', groups: { Closed: 'Finished' } }, { column: 'Dept', groups: null }] });
    expect(removeLevel(m, 0).levels).toEqual([{ column: 'Dept', groups: null }]);
    expect(setLevelColumn(m, 0, 'Team').levels).toEqual([{ column: 'Team', groups: null }, { column: 'Dept', groups: null }]);
  });

  it('renames a value\'s group; blank or the value itself undoes it', () => {
    const m = mapping({ levels: [{ column: 'Dept', groups: null }, { column: 'Status', groups: null }] });
    const renamed = renameGroup(m, 1, 'Closed', ' Finished ');
    expect(renamed.levels[1].groups).toEqual({ Closed: 'Finished' });
    expect(renamed.levels[0]).toBe(m.levels[0]);
    expect(renameGroup(renamed, 1, 'Closed', '  ').levels[1].groups).toBe(null);
    expect(renameGroup(renamed, 1, 'Closed', 'Closed').levels[1].groups).toBe(null);
  });

  it('lists a level\'s values with their group, and sums the rows per group', () => {
    const rows = levelValues(ANALYSIS, { column: 'Status', groups: { Closed: 'Finished', Cancelled: 'Finished' } });
    expect(rows).toEqual([
      { value: 'Active', count: 3, group: 'Active', renamed: '' }, { value: 'Closed', count: 2, group: 'Finished', renamed: 'Finished' },
      { value: 'Cancelled', count: 1, group: 'Finished', renamed: 'Finished' },
    ]);
    expect(groupSummary(rows)).toBe('Active 3 · Finished 3');
    expect(levelValues(ANALYSIS, { column: 'Gone' })).toEqual([]);
    expect(levelValues(ANALYSIS, { column: 'Code' })).toEqual([]);
  });
});

describe('details shown on each unit', () => {
  it('offers every column the roles and members leave', () => {
    expect(factCandidates(ANALYSIS, mapping({ ownerColumn: 'Dept' }))).toEqual(['Status', 'Empty', 'Start']);
  });

  it('ticks a detail and keeps it as an attribute, up to the limit; unticks it', () => {
    const one = toggleFact(ANALYSIS, mapping(), 'Start');
    expect(one).toMatchObject({ factColumns: ['Start'], attributeColumns: ['Status', 'Start'] });
    const two = toggleFact(ANALYSIS, one, 'Status');
    expect(two).toMatchObject({ factColumns: ['Start', 'Status'], attributeColumns: ['Status', 'Start'] });
    expect(toggleFact(ANALYSIS, two, 'Dept')).toBe(two);
    expect(toggleFact(ANALYSIS, two, 'Start').factColumns).toEqual(['Status']);
    expect(toggleFact({ columns: [] }, mapping({ factColumns: undefined }), 'Start')).toMatchObject({ factColumns: undefined });
  });
});

describe('groupsLine', () => {
  it('counts the units under each outermost group, at any depth', () => {
    const groups = [
      { key: 'a', name: 'Active', parentKey: null, units: 1 }, { key: 'a/it', name: 'IT', parentKey: 'a', units: 2 },
      { key: 'f', name: 'Finished', parentKey: null, units: 0 }, { key: 'f/hr', name: 'HR', parentKey: 'f', units: 3 },
      { key: 'x', name: 'Stray', parentKey: 'gone', units: 1 },
    ];
    expect(groupsLine(groups)).toBe('5 groups — Active 3 · Finished 3 · Stray 1');
  });
  it('is null without groups', () => {
    expect(groupsLine([])).toBe(null);
    expect(groupsLine(undefined)).toBe(null);
  });
});
