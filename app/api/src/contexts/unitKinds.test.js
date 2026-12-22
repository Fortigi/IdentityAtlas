import { describe, it, expect } from 'vitest';
import { WORK_UNIT_TYPES, UPLOAD_UNIT_KINDS, DEFAULT_UPLOAD_UNIT_KIND, isUploadUnitKind, unitFamilyOf } from './unitKinds.js';
import { readContextClassification, contextTypesFlagged } from '../ingest/contextClassification.js';

// What the two lists held before they derived from the classification registry
// (tools/crawlers/shared/classifications/context-types.json) — written out, not
// read back, so a wrong flag or a reordered upload question fails here.
describe('unitKinds — derived from the registry, unchanged', () => {
  it('reads the work-unit family off the registry flag, exactly as before', () => {
    expect(WORK_UNIT_TYPES).toEqual(['Project', 'Program']);
  });

  it('asks the upload question with the same five answers, in the same order', () => {
    expect(UPLOAD_UNIT_KINDS).toEqual([
      { contextType: 'Department', label: 'Departments' },
      { contextType: 'Team', label: 'Teams' },
      { contextType: 'Project', label: 'Projects' },
      { contextType: 'Program', label: 'Programmes' },
      { contextType: 'OrgUnit', label: 'Other units' },
    ]);
    expect(DEFAULT_UPLOAD_UNIT_KIND).toBe('OrgUnit');
  });

  it('takes a new kind of work from one registry entry', () => {
    const registry = readContextClassification('/reg', () => JSON.stringify({
      name: 'context-types', appliesTo: 'Contexts.contextType', description: 'Fixture.',
      categories: [{ key: 'OrganizationalUnit', iconName: 'building', label: 'Organisation', groupLabel: 'Organisation', description: 'A unit.', order: 0 }],
      types: {
        Department: { category: 'OrganizationalUnit', uploadLabel: 'Departments', uploadDefault: true },
        Engagement: { category: 'OrganizationalUnit', label: 'Engagement', workUnit: true },
      },
      uploadUnitKinds: ['Department'],
    }));
    expect(contextTypesFlagged('workUnit', registry)).toEqual(['Engagement']);
  });
});

describe('unitKinds', () => {
  it('reads a project or a programme as work, any other organizational unit as formal', () => {
    expect(unitFamilyOf({ contextCategory: 'OrganizationalUnit', contextType: 'Project' })).toBe('work');
    expect(unitFamilyOf({ contextCategory: 'OrganizationalUnit', contextType: 'Program' })).toBe('work');
    expect(unitFamilyOf({ contextCategory: 'OrganizationalUnit', contextType: 'Department' })).toBe('formal');
    expect(unitFamilyOf({ contextCategory: 'OrganizationalUnit', contextType: 'Division' })).toBe('formal');
    expect(unitFamilyOf({ contextCategory: 'OrganizationalUnit' })).toBe('formal');
  });
  it('has no family for anything that is not an organizational unit', () => {
    expect(unitFamilyOf({ contextCategory: 'LogicalApplication', contextType: 'Project' })).toBeNull();
    expect(unitFamilyOf(null)).toBeNull();
  });
  it('offers the upload a choice whose answers are known types, the default among them', () => {
    expect(UPLOAD_UNIT_KINDS.map(k => k.contextType)).toEqual(['Department', 'Team', 'Project', 'Program', 'OrgUnit']);
    expect(isUploadUnitKind(DEFAULT_UPLOAD_UNIT_KIND)).toBe(true);
    expect(isUploadUnitKind('Project')).toBe(true);
    expect(isUploadUnitKind('Squad')).toBe(false);
    for (const t of WORK_UNIT_TYPES) expect(isUploadUnitKind(t)).toBe(true);
  });
});
