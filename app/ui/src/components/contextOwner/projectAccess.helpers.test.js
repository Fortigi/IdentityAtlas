// Words of the project access matrix. Inputs chosen so each branch gives a
// different sentence: singular vs plural, each way of holding, governed or not.
import { describe, it, expect } from 'vitest';
import { holdingLabel, holdingOf, rolesLine, othersLabel, sizeLine, resourceContextsLine, unheldLine, noResourcesLine } from './projectAccess.helpers';

describe('holdingLabel', () => {
  it('says how the person holds it', () => {
    expect(holdingLabel('Dana', 'SG-A', { how: 'Direct', governed: false })).toBe('Dana holds SG-A directly');
    expect(holdingLabel('Dana', 'SG-A', { how: 'Indirect', governed: false })).toBe('Dana holds SG-A through a group');
    expect(holdingLabel('Dana', 'SG-A', { how: 'Eligible', governed: false })).toBe('Dana holds SG-A as eligible (can activate it)');
  });
  it('adds the business role when governed, and reads an unknown way as direct', () => {
    expect(holdingLabel('Dana', 'SG-A', { how: 'Direct', governed: true })).toBe('Dana holds SG-A directly, through a business role');
    expect(holdingLabel('Dana', 'SG-A', { how: 'Other', governed: false })).toBe('Dana holds SG-A directly');
  });
});

describe('holdingOf', () => {
  const holdings = { p1: { r1: { how: 'Direct' } } };
  it('finds the holding, else null', () => {
    expect(holdingOf(holdings, 'p1', 'r1')).toEqual({ how: 'Direct' });
    expect(holdingOf(holdings, 'p1', 'r2')).toBeNull();
    expect(holdingOf(holdings, 'p2', 'r1')).toBeNull();
    expect(holdingOf(undefined, 'p1', 'r1')).toBeNull();
  });
});

describe('rolesLine', () => {
  it('joins the roles, or says there is none', () => {
    expect(rolesLine(['Accountable', 'Developer'])).toBe('Accountable, Developer');
    expect(rolesLine([])).toBe('No role');
    expect(rolesLine(undefined)).toBe('No role');
  });
});

describe('othersLabel', () => {
  it('nobody, one, several', () => {
    expect(othersLabel(0, 'SG-A')).toBe('Nobody outside the project holds SG-A');
    expect(othersLabel(1, 'SG-A')).toBe('1 person outside the project holds SG-A');
    expect(othersLabel(4, 'SG-A')).toBe('4 people outside the project hold SG-A');
  });
});

describe('sizeLine and resourceContextsLine', () => {
  it('counts with the right word', () => {
    expect(sizeLine([1], [1])).toBe('1 person · 1 resource');
    expect(sizeLine([1, 2], [1, 2, 3])).toBe('2 people · 3 resources');
  });
  it('names the resource halves', () => {
    expect(resourceContextsLine([{ displayName: 'A' }, { displayName: 'B' }])).toBe('A, B');
    expect(resourceContextsLine(undefined)).toBe('');
  });
});

describe('unheldLine and noResourcesLine', () => {
  it('says how many resources are left out, or nothing', () => {
    expect(unheldLine(0)).toBeNull();
    expect(unheldLine(undefined)).toBeNull();
    expect(unheldLine(1)).toBe('1 resource nobody holds is not shown.');
    expect(unheldLine(3)).toBe('3 resources nobody holds are not shown.');
  });
  it('tells a project without resources from one whose resources nobody holds', () => {
    expect(noResourcesLine(0)).toBe('The project has no resources yet.');
    expect(noResourcesLine(2)).toBe('Nobody holds the project\'s resources yet.');
  });
});
