import { describe, it, expect } from 'vitest';
import {
  VARIANT_META, TARGET_TYPE_META, CATEGORY_META, CATEGORY_ORDER,
  variantMeta, targetTypeMeta, categoryMeta, editedMeta, memberKindLabel, MEMBER_KINDS, MEMBER_KIND_LOOK,
} from './contextStyles';
import { CLASSIFICATION_CATEGORIES } from './contextClassification';
import { unthemedColours } from '../../e2e/designTokens.js';

describe('memberKindLabel', () => {
  it('names each kind of member in the template screens\' words', () => {
    expect(MEMBER_KINDS.map(memberKindLabel)).toEqual(['People', 'Accounts', 'Resources']);
    // 'System' stopped being a kind of member (migration 139): the generic word.
    expect(memberKindLabel('System')).toBe('Members');
  });

  it('falls back to "Members" for an unknown or missing kind', () => {
    expect(memberKindLabel('Gadget')).toBe('Members');
    expect(memberKindLabel(undefined)).toBe('Members');
  });
});

// These metas are applied raw (no per-call dark: overrides) by every Contexts
// component, so a colour class without a dark: variant breaks the whole tab in
// dark mode. Guard against that regressing.

describe('contextStyles dark-mode coverage', () => {
  // The badge tokens are theme-aware (index.css re-points each --cat-* under
  // .dark), so "covers both themes" now means: every colour class names such a
  // token, and none is a dark: twin. unthemedColours lists the offenders.
  it('every variant textClass follows the theme', () => {
    for (const [key, meta] of Object.entries(VARIANT_META)) {
      expect(unthemedColours(meta.textClass), `VARIANT_META.${key}.textClass`).toEqual([]);
    }
  });

  it('every target-type badgeClass follows the theme', () => {
    for (const [key, meta] of Object.entries(TARGET_TYPE_META)) {
      expect(unthemedColours(meta.badgeClass), `TARGET_TYPE_META.${key}.badgeClass`).toEqual([]);
    }
  });

  it('the unknown/fallback metas follow the theme too', () => {
    expect(unthemedColours(variantMeta('nope').textClass)).toEqual([]);
    expect(unthemedColours(targetTypeMeta('nope').badgeClass)).toEqual([]);
  });

  it('Principal is visually distinct from the Unknown fallback', () => {
    expect(TARGET_TYPE_META.Principal.badgeClass).not.toEqual(targetTypeMeta('nope').badgeClass);
  });

  it('every template badgeClass follows the theme, and so does Other', () => {
    for (const [key, meta] of Object.entries(CATEGORY_META)) {
      expect(unthemedColours(meta.badgeClass), `CATEGORY_META.${key}.badgeClass`).toEqual([]);
    }
    expect(unthemedColours(categoryMeta(null).badgeClass)).toEqual([]);
  });

  it('every member-kind chip and text follows the theme', () => {
    for (const [key, look] of Object.entries(MEMBER_KIND_LOOK)) {
      for (const [member, cls] of Object.entries(look)) {
        if (typeof cls === 'string' && /(?:^|\s)(?:bg|text|border)-/.test(cls)) {
          expect(unthemedColours(cls), `MEMBER_KIND_LOOK.${key}.${member}`).toEqual([]);
        }
      }
    }
  });
});


describe('categoryMeta — the four templates plus Other', () => {
  it('labels the four templates and describes each one', () => {
    expect(categoryMeta('OrganizationalUnit').label).toBe('Organisation');
    expect(categoryMeta('LogicalApplication').label).toBe('Application');
    expect(categoryMeta('Tag').label).toBe('Tag');
    expect(categoryMeta('Segment').label).toBe('Segment');
    expect(categoryMeta('Catalog').label).toBe('Role portfolio');
    expect(categoryMeta('Catalog').groupLabel).toBe('Role portfolios');
    for (const meta of Object.values(CATEGORY_META)) expect(meta.description).toMatch(/\S/);
  });

  it('falls back to Other for null, undefined and an unknown value', () => {
    expect(categoryMeta(null).label).toBe('Other');
    expect(categoryMeta(undefined).groupLabel).toBe('Other');
    expect(categoryMeta('Nope').label).toBe('Other');
  });

  it('uses hues no variant or target-type meta already uses', () => {
    const taken = [
      ...Object.values(VARIANT_META).map(m => m.dotClass),
      ...Object.values(TARGET_TYPE_META).map(m => m.badgeClass),
    ].join(' ');
    for (const [key, meta] of Object.entries(CATEGORY_META)) {
      const hue = meta.badgeClass.match(/^bg-([a-z]+)-/)[1];
      expect(taken, `${key} reuses ${hue}`).not.toMatch(new RegExp(`\\b(bg|text)-${hue}-`));
    }
  });

  it('orders the templates with Other last', () => {
    expect(CATEGORY_ORDER).toEqual(['OrganizationalUnit', 'LogicalApplication', 'Catalog', 'Tag', 'Segment', 'Other']);
    expect(CATEGORY_ORDER.slice(0, 5).every(k => CATEGORY_META[k])).toBe(true);
  });

  // The registry carries the template KEYS; the paint is a literal map here,
  // because Tailwind cannot emit a class name built at run time. These two
  // cases are what keeps the pair complete in both directions — a new template
  // ships with its badge or fails CI, and a recipe for a template that no
  // longer exists is found rather than quietly compiled into the bundle.
  it('paints every template the registry declares, in the registry\'s own order', () => {
    expect(Object.keys(CATEGORY_META)).toEqual(CLASSIFICATION_CATEGORIES.map(c => c.key));
    for (const c of CLASSIFICATION_CATEGORIES) {
      expect(CATEGORY_META[c.key]?.badgeClass, `no badge classes for the "${c.key}" template — add them to CATEGORY_BADGE_CLASS in utils/contextStyles.js`)
        .toMatch(/^bg-category-[a-z]+-soft text-category-[a-z]+-ink border-category-[a-z]+-edge$/);
    }
  });

  it('takes each template\'s wording straight from the registry', () => {
    for (const c of CLASSIFICATION_CATEGORIES) {
      expect(CATEGORY_META[c.key], c.key).toMatchObject({ label: c.label, groupLabel: c.groupLabel, description: c.description });
    }
  });
});

describe('editedMeta — analyst-curation marker', () => {
  it('marks a renamed generated node', () => {
    const m = editedMeta({ variant: 'generated', userRenamed: true });
    expect(m).not.toBeNull();
    expect(m.label).toBe('Edited');
    expect(m.title).toMatch(/renamed/);
    expect(unthemedColours(m.ringClass)).toEqual([]);
    expect(unthemedColours(m.badgeClass)).toEqual([]);
  });

  it('marks a re-parented generated node and names the change "moved"', () => {
    const m = editedMeta({ variant: 'generated', userReparented: true });
    expect(m.title).toMatch(/moved/);
  });

  it('reports both edits when a node was renamed AND moved', () => {
    const m = editedMeta({ variant: 'generated', userRenamed: true, userReparented: true });
    expect(m.title).toMatch(/renamed \+ moved/);
  });

  it('returns null for an untouched generated node', () => {
    expect(editedMeta({ variant: 'generated' })).toBeNull();
  });

  it('returns null for manual and synced nodes (they are not generated)', () => {
    expect(editedMeta({ variant: 'manual', userRenamed: true })).toBeNull();
    expect(editedMeta({ variant: 'synced', userReparented: true })).toBeNull();
  });

  it('handles a null/undefined node', () => {
    expect(editedMeta(null)).toBeNull();
    expect(editedMeta(undefined)).toBeNull();
  });
});
