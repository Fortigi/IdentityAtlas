import { describe, it, expect } from 'vitest';
import { guessArrange, statusGroups, ACTIVE, FINISHED } from './arrangeGuess.js';

const col = (name, values, shape = 'text') => ({ name, shape, values: values && values.map(v => ({ value: v, count: 1 })) });
const PROFILE = [
  col('Project code', null), col('Cluster', ['A', 'B']), col('Status', ['Active', 'On hold', 'Closed', 'Cancelled']),
  col('Phase', ['Build', 'Run']), col('Owning department', ['IT', 'HR', 'Finance']),
  col('Start date', null, 'date'), col('Planned delivery', null, 'date'), col('Remarks', ['x', 'y', 'z']),
];
const mapping = (over = {}) => ({
  template: 'OrganizationalUnit', parentColumn: null,
  attributeColumns: ['Cluster', 'Status', 'Phase', 'Owning department', 'Start date', 'Planned delivery', 'Remarks'], ...over,
});

describe('statusGroups', () => {
  it('folds statuses into Active and Finished when some status is a finished one', () => {
    expect(statusGroups([{ value: 'Lopend' }, { value: 'Afgerond' }, { value: ' CLOSED ' }]))
      .toEqual({ Lopend: ACTIVE, Afgerond: FINISHED, ' CLOSED ': FINISHED });
  });
  it('leaves the statuses alone when none is a finished one', () => {
    expect(statusGroups([{ value: 'Build' }, { value: 'Run' }])).toBe(null);
    expect(statusGroups(undefined)).toBe(null);
  });
});

describe('guessArrange', () => {
  it('arranges a project list by status (Active / Finished), then by owning department; shows status, dates and department', () => {
    expect(guessArrange(PROFILE, mapping())).toEqual({
      levels: [
        { column: 'Status', groups: { Active: ACTIVE, 'On hold': ACTIVE, Closed: FINISHED, Cancelled: FINISHED } },
        { column: 'Owning department', groups: null },
      ],
      factColumns: ['Status', 'Start date', 'Planned delivery', 'Owning department'],
    });
  });

  it('only uses columns that are attributes, with a handful of text values', () => {
    const profile = [col('Status', ['Open']), col('Afdeling', ['IT', 'HR'], 'email'), col('Department', ['IT', 'HR'])];
    expect(guessArrange(profile, mapping({ attributeColumns: ['Status', 'Afdeling'] }))).toEqual({ levels: [], factColumns: [] });
    const many = [col('Status', Array.from({ length: 13 }, (_, i) => `s${i}`)), col('Dept', ['IT', 'HR'], 'lookup')];
    expect(guessArrange(many, mapping({ attributeColumns: ['Status', 'Dept'] })).levels).toEqual([{ column: 'Dept', groups: null }]);
  });

  it('arranges nothing for applications, a list with its own parent column, or no profile', () => {
    const none = { levels: [], factColumns: [] };
    expect(guessArrange(PROFILE, mapping({ template: 'LogicalApplication' }))).toEqual(none);
    expect(guessArrange(PROFILE, mapping({ parentColumn: 'Cluster' }))).toEqual(none);
    expect(guessArrange(PROFILE, null)).toEqual(none);
    expect(guessArrange(null, mapping())).toEqual(none);
    expect(guessArrange(PROFILE, mapping({ attributeColumns: undefined }))).toEqual(none);
  });

  it('shows at most six details', () => {
    const dates = Array.from({ length: 8 }, (_, i) => col(`D${i}`, null, 'date'));
    expect(guessArrange(dates, mapping({ attributeColumns: dates.map(d => d.name) })).factColumns).toHaveLength(6);
  });
});
