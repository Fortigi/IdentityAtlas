// The template a contextType falls under, now DERIVED from the one
// classification registry (tools/crawlers/shared/classifications/context-types.json).
// The work unit types come from the registry's `workUnit` flag, so a project an
// upload writes gets its template (and with it Accountable / Responsible, the
// people overview and the project page).
import { describe, it, expect } from 'vitest';
import { categoryForContextType, CONTEXT_TYPE_CATEGORY } from './contextCategories.js';
import { WORK_UNIT_TYPES, UPLOAD_UNIT_KINDS } from '../contexts/unitKinds.js';
import { readContextClassification, classifiedContextTypes } from '../ingest/contextClassification.js';

// The table as it stood before the registry existed, written out here rather
// than read back from the registry: converting the map must not quietly move,
// drop or re-template a type, and only a second, independent copy can say so.
const EXPECTED = {
  ManagerHierarchy: 'OrganizationalUnit',
  OrganisationalUnit: 'OrganizationalUnit',
  Department: 'OrganizationalUnit',
  OrgUnit: 'OrganizationalUnit',
  Team: 'OrganizationalUnit',
  AdministrativeUnit: 'OrganizationalUnit',
  CostCenter: 'OrganizationalUnit',
  Project: 'OrganizationalUnit',
  Program: 'OrganizationalUnit',
  LogicalApplication: 'LogicalApplication',
  ContextRecipe: 'LogicalApplication',
  Tag: 'Tag',
  PrincipalType: 'Segment',
  ResourceType: 'Segment',
  ResourcePlane: 'Segment',
  ResourceRole: 'Segment',
  Scope: 'Segment',
  EntraGroupCategory: 'Segment',
  SystemMembership: 'Segment',
  OrphanedAccounts: 'Segment',
  RiskyConsent: 'Segment',
  RiskyAppConsent: 'Segment',
  ResourceCluster: 'Segment',
  Location: 'Segment',
  Catalog: 'Catalog',
  AccessPackageCatalog: 'Catalog',
};

describe('CONTEXT_TYPE_CATEGORY — derived, entry for entry', () => {
  it('is exactly the mapping the application had before the registry', () => {
    expect(CONTEXT_TYPE_CATEGORY).toEqual(EXPECTED);
  });

  it("leaves the registry's label-only types unplaced", () => {
    // They name a kind of thing the application can word but not template
    // (BusinessUnit, BusinessProcess, Manual, the American spelling of an OU) —
    // placing one would change what the ingest stores for every context a source
    // sends with that type.
    for (const type of ['BusinessUnit', 'BusinessProcess', 'Manual', 'OrganizationalUnit']) {
      expect(Object.hasOwn(CONTEXT_TYPE_CATEGORY, type), type).toBe(false);
      expect(categoryForContextType(type), type).toBeNull();
    }
  });
});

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

  it('matches on the exact key — a lower-cased type is not a known one', () => {
    // Deliberate asymmetry with the UI's wording lookup, which normalizes: what
    // the ingest STORES must not change because a source shouted the type.
    expect(categoryForContextType('department')).toBeNull();
    expect(categoryForContextType('DEPARTMENT')).toBeNull();
  });
});

describe('teaching the application a new context type', () => {
  it('needs one registry entry and nothing else', () => {
    const registry = readContextClassification('/reg', () => JSON.stringify({
      name: 'context-types', appliesTo: 'Contexts.contextType', description: 'Fixture.',
      categories: [{ key: 'Segment', iconName: 'pie', label: 'Segment', groupLabel: 'Segments', description: 'A slice.', order: 0 }],
      types: { JoinerCohort: { category: 'Segment', label: 'Joiner cohort' } },
    }));
    expect(classifiedContextTypes(registry)).toEqual({ JoinerCohort: 'Segment' });
    expect(registry.types.JoinerCohort.label).toBe('Joiner cohort');
  });
});
