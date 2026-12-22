// The loader of the one classification registry. Everything the application
// knows about a context type comes through here, so a registry it accepts that
// is actually wrong costs every screen its wording and the ingest its derived
// template — which is why each malformed shape is asserted to THROW rather than
// to be tolerated.

import { describe, it, expect } from 'vitest';
import {
  readContextClassification, classifiedContextTypes, contextTypesFlagged,
  CONTEXT_CLASSIFICATION, CLASSIFICATION_CATEGORY_KEYS, CONTEXT_CLASSIFICATION_FILE,
} from './contextClassification.js';

const CATEGORY = {
  key: 'OrganizationalUnit', iconName: 'building', label: 'Organisation',
  groupLabel: 'Organisation', description: 'A unit of the organisation.', order: 0,
};

/** A minimal well-formed registry, with `patch` merged over it. */
function doc(patch = {}) {
  return {
    name: 'context-types', appliesTo: 'Contexts.contextType', description: 'Test registry.',
    categories: [CATEGORY],
    types: { Department: { category: 'OrganizationalUnit', label: 'Department', uploadLabel: 'Departments', uploadDefault: true } },
    uploadUnitKinds: ['Department'],
    ...patch,
  };
}

const reader = (value) => () => (typeof value === 'string' ? value : JSON.stringify(value));
const load = (value) => readContextClassification('/reg', reader(value));
const loadPatched = (patch) => load(doc(patch));

describe('readContextClassification — a registry it accepts', () => {
  it('returns the categories in declaration order, the types and the upload order', () => {
    const reg = loadPatched();
    expect(reg.categories).toEqual([CATEGORY]);
    expect(reg.types.Department.label).toBe('Department');
    expect(reg.uploadUnitKinds).toEqual(['Department']);
  });

  it('freezes what it returns, so no consumer can edit the shipped registry', () => {
    const reg = loadPatched();
    expect(Object.isFrozen(reg)).toBe(true);
    expect(Object.isFrozen(reg.categories)).toBe(true);
    expect(Object.isFrozen(reg.categories[0])).toBe(true);
  });
});

describe('readContextClassification — the error path', () => {
  it('throws naming the file when it cannot be read', () => {
    expect(() => readContextClassification('/reg', () => { throw new Error('ENOENT'); }))
      .toThrow(/could not be read \(.*context-types\.json\): ENOENT/);
  });

  it('throws naming the file when it is not JSON', () => {
    expect(() => load('{ not json')).toThrow(/could not be read \(.*context-types\.json\)/);
  });

  it.each([
    ['no categories at all', { categories: [] }, /"categories" must be a non-empty array/],
    ['a category missing its wording', { categories: [{ key: 'A', iconName: 'building', order: 0 }] }, /is missing label, groupLabel, description/],
    ['a category with an empty key', { categories: [{ ...CATEGORY, key: '' }] }, /needs a non-empty "key" and "iconName"/],
    ['a category with an empty iconName', { categories: [{ ...CATEGORY, iconName: '' }] }, /needs a non-empty "key" and "iconName"/],
    ['a category whose order is not a whole number', { categories: [{ ...CATEGORY, order: 1.5 }] }, /needs an integer "order"/],
    ['a category carrying a field the registry does not define', { categories: [{ ...CATEGORY, badgeClass: 'bg-blue-600' }] }, /carries a field this registry does not define/],
    ['the same category twice', { categories: [CATEGORY, { ...CATEGORY, order: 1 }] }, /category "OrganizationalUnit" is declared twice/],
    ['two categories in the same place', { categories: [CATEGORY, { ...CATEGORY, key: 'Tag' }] }, /two categories share "order" 0/],
  ])('throws on %s', (_what, patch, message) => {
    expect(() => loadPatched(patch)).toThrow(message);
  });

  it.each([
    ['no types at all', { types: {} }, /"types" must be an object with at least one entry/],
    ['a type that is not an object', { types: { Department: 'OrganizationalUnit' }, uploadUnitKinds: undefined }, /type "Department" must be an object/],
    ['a type carrying an unknown field', { types: { Department: { category: 'OrganizationalUnit', colour: 'blue' } }, uploadUnitKinds: undefined }, /unknown field\(s\) colour/],
    ['a type naming a category that is not declared', { types: { Department: { category: 'Nope' } }, uploadUnitKinds: undefined }, /names category "Nope", which the registry does not declare/],
    ['a type whose label is not text', { types: { Department: { label: 7 } }, uploadUnitKinds: undefined }, /non-string "label"/],
    ['a type whose uploadLabel is empty', { types: { Department: { uploadLabel: '' } }, uploadUnitKinds: undefined }, /empty "uploadLabel"/],
  ])('throws on %s', (_what, patch, message) => {
    expect(() => loadPatched(patch)).toThrow(message);
  });

  it.each([
    ['an empty upload list', { uploadUnitKinds: [] }, /"uploadUnitKinds" must be a non-empty array/],
    ['an upload answer with no type entry', { uploadUnitKinds: ['Squad'] }, /names "Squad", which has no type entry/],
    ['an upload answer carrying no wording', {
      types: { Department: { category: 'OrganizationalUnit' }, Team: { category: 'OrganizationalUnit', uploadLabel: 'Teams', uploadDefault: true } },
      uploadUnitKinds: ['Department', 'Team'],
    }, /names "Department", which carries no "uploadLabel"/],
    ['wording the upload list forgets to offer', {
      types: {
        Department: { uploadLabel: 'Departments', uploadDefault: true },
        Team: { uploadLabel: 'Teams' },
      },
      uploadUnitKinds: ['Department'],
    }, /type\(s\) Team carry an "uploadLabel" but "uploadUnitKinds" does not list them/],
    ['no default among the upload answers', {
      types: { Department: { uploadLabel: 'Departments' } },
    }, /exactly one "uploadUnitKinds" type must carry "uploadDefault": true \(found none\)/],
    ['two defaults among the upload answers', {
      types: {
        Department: { uploadLabel: 'Departments', uploadDefault: true },
        Team: { uploadLabel: 'Teams', uploadDefault: true },
      },
      uploadUnitKinds: ['Department', 'Team'],
    }, /\(found Department, Team\)/],
  ])('throws on %s', (_what, patch, message) => {
    expect(() => loadPatched(patch)).toThrow(message);
  });

  it('accepts a registry that offers the upload nothing at all', () => {
    expect(loadPatched({ types: { Tag: { category: 'OrganizationalUnit' } }, uploadUnitKinds: undefined }).uploadUnitKinds)
      .toEqual([]);
  });
});

describe('the derivations every consumer reads', () => {
  it('classifiedContextTypes keeps the placed types and drops the label-only ones', () => {
    const reg = loadPatched({
      types: {
        Department: { category: 'OrganizationalUnit', label: 'Department', uploadLabel: 'Departments', uploadDefault: true },
        BusinessUnit: { label: 'Business unit' },
      },
    });
    expect(classifiedContextTypes(reg)).toEqual({ Department: 'OrganizationalUnit' });
  });

  it('contextTypesFlagged lists the types carrying the flag, in file order', () => {
    const reg = loadPatched({
      types: {
        Program: { category: 'OrganizationalUnit', workUnit: true },
        Department: { category: 'OrganizationalUnit', uploadLabel: 'Departments', uploadDefault: true },
        Project: { category: 'OrganizationalUnit', workUnit: true },
      },
    });
    expect(contextTypesFlagged('workUnit', reg)).toEqual(['Program', 'Project']);
    expect(contextTypesFlagged('uploadDefault', reg)).toEqual(['Department']);
    expect(contextTypesFlagged('label', reg)).toEqual([]);
  });

  it('reads the shipped registry at module init, categories in picker order', () => {
    expect(CONTEXT_CLASSIFICATION_FILE).toBe('context-types.json');
    expect(CLASSIFICATION_CATEGORY_KEYS).toEqual(['OrganizationalUnit', 'LogicalApplication', 'Tag', 'Segment', 'Catalog']);
    expect(CONTEXT_CLASSIFICATION.types.Department.category).toBe('OrganizationalUnit');
  });
});
