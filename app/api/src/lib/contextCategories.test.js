// The template a contextType falls under. The work unit types come from
// contexts/unitKinds.js, so a project an upload writes gets its template (and
// with it Accountable / Responsible, the people overview and the project page).
import { describe, it, expect } from 'vitest';
import { categoryForContextType, CONTEXT_TYPE_CATEGORY } from './contextCategories.js';
import { WORK_UNIT_TYPES, UPLOAD_UNIT_KINDS } from '../contexts/unitKinds.js';

describe('categoryForContextType', () => {
  it('places projects and programmes under organizational units', () => {
    expect(categoryForContextType('Project')).toBe('OrganizationalUnit');
    expect(categoryForContextType('Program')).toBe('OrganizationalUnit');
    for (const t of WORK_UNIT_TYPES) expect(CONTEXT_TYPE_CATEGORY[t]).toBe('OrganizationalUnit');
  });

  it('places every kind the upload can write under organizational units', () => {
    for (const { contextType } of UPLOAD_UNIT_KINDS) expect(categoryForContextType(contextType)).toBe('OrganizationalUnit');
  });

  it('keeps the other templates, and gives an unknown or inherited name none', () => {
    expect(categoryForContextType('LogicalApplication')).toBe('LogicalApplication');
    expect(categoryForContextType('Tag')).toBe('Tag');
    expect(categoryForContextType('Something new')).toBeNull();
    expect(categoryForContextType('toString')).toBeNull();
    expect(categoryForContextType(undefined)).toBeNull();
  });
});
