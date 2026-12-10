import { describe, it, expect } from 'vitest';
import { WORK_UNIT_TYPES, UPLOAD_UNIT_KINDS, DEFAULT_UPLOAD_UNIT_KIND, isUploadUnitKind, unitFamilyOf } from './unitKinds.js';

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
