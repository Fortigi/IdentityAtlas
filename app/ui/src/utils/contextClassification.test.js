// The UI half of the one classification registry. Its whole job is reshaping,
// so the assertions are exact values rather than "is defined": a reshaping that
// loses an entry, reorders the templates or normalizes a key differently is
// precisely the regression this slice must not ship.
import { describe, it, expect } from 'vitest';
import {
  CLASSIFICATION_CATEGORIES, CLASSIFICATION_CATEGORY_ORDER,
  CONTEXT_TYPE_LABELS, classificationCategory, normalizeContextTypeKey,
} from './contextClassification';

describe('the templates the registry declares', () => {
  it('offers them in declaration order — the order a template picker lists', () => {
    expect(CLASSIFICATION_CATEGORIES.map(c => c.key))
      .toEqual(['OrganizationalUnit', 'LogicalApplication', 'Tag', 'Segment', 'Catalog']);
  });

  it('groups them in the registry\'s own order — Role portfolios beside Applications', () => {
    expect(CLASSIFICATION_CATEGORY_ORDER)
      .toEqual(['OrganizationalUnit', 'LogicalApplication', 'Catalog', 'Tag', 'Segment']);
  });

  it('carries the wording and the icon NAME for each, never a class or a path', () => {
    expect(classificationCategory('Catalog')).toEqual({
      key: 'Catalog', iconName: 'book', label: 'Role portfolio', groupLabel: 'Role portfolios',
      description: 'A set of business roles that its owners answer for, as the governance source groups them (an Entra ID access package catalog).',
      order: 2,
    });
    for (const c of CLASSIFICATION_CATEGORIES) {
      expect(Object.keys(c).sort(), c.key).toEqual(['description', 'groupLabel', 'iconName', 'key', 'label', 'order']);
    }
  });

  it('knows nothing about Other, which is the UI\'s own neutral default', () => {
    expect(classificationCategory('Other')).toBeUndefined();
    expect(classificationCategory(null)).toBeUndefined();
    expect(CLASSIFICATION_CATEGORY_ORDER).not.toContain('Other');
  });

  it('is frozen, so a screen cannot edit the shipped registry', () => {
    expect(Object.isFrozen(CLASSIFICATION_CATEGORIES)).toBe(true);
    expect(() => { CLASSIFICATION_CATEGORIES[0].label = 'Nope'; }).toThrow();
  });
});

describe('normalizeContextTypeKey', () => {
  it('ignores case, spaces, dashes and underscores', () => {
    expect(normalizeContextTypeKey('ManagerHierarchy')).toBe('managerhierarchy');
    expect(normalizeContextTypeKey('MANAGERHIERARCHY')).toBe('managerhierarchy');
    expect(normalizeContextTypeKey('manager hierarchy')).toBe('managerhierarchy');
    expect(normalizeContextTypeKey('cost_center')).toBe('costcenter');
    expect(normalizeContextTypeKey('entra-group-category')).toBe('entragroupcategory');
  });
});

describe('CONTEXT_TYPE_LABELS — every wording the registry declares', () => {
  it('is exactly the fifteen entries, keyed as the lookup keys them', () => {
    expect({ ...CONTEXT_TYPE_LABELS }).toEqual({
      department: 'Department',
      team: 'Team',
      managerhierarchy: 'Manager hierarchy',
      administrativeunit: 'Administrative unit',
      orphanedaccounts: 'Orphaned accounts',
      orgunit: 'Organisational unit',
      organisationalunit: 'Organisational unit',
      organizationalunit: 'Organisational unit',
      costcenter: 'Cost center',
      businessunit: 'Business unit',
      businessprocess: 'Business process',
      logicalapplication: 'Application',
      principaltype: 'Account type',
      resourcetype: 'Resource type',
      manual: '',
    });
  });

  it('inherits nothing: an entry can never be a function off Object.prototype', () => {
    // `key in CONTEXT_TYPE_LABELS` used to answer true for "constructor" and
    // return the function, which rendered as source code in the subtitle.
    expect(Object.getPrototypeOf(CONTEXT_TYPE_LABELS)).toBeNull();
    for (const inherited of ['constructor', 'tostring', 'valueof', 'hasownproperty']) {
      expect(CONTEXT_TYPE_LABELS[inherited], inherited).toBeUndefined();
    }
  });
});
