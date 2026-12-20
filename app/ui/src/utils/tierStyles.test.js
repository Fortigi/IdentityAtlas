// The risk-tier presentation map (#1904). It has no JSX and ~30 importers read
// its members straight into a className, so the things that can break it are a
// changed shape (a consumer reads `undefined` and the badge loses a colour) and
// a class that does not follow the theme. The tier tokens are theme-aware —
// index.css declares each one in :root and .dark as --cat-* — so a member is
// one class with no dark: companion; that both themes really have a value is
// asserted once, for every map, in __tests__/badgePalette.guard.test.js.

import { describe, it, expect } from 'vitest';
import { TIER_STYLES, TIER_BAR_COLORS, tierBarColor, tierClass } from './tierStyles';
import { catTokens } from '../../e2e/designTokens.js';

/** The severity ramp, in order. A tier added or dropped must be a deliberate edit. */
const TIERS = ['Critical', 'High', 'Medium', 'Low', 'Minimal', 'None'];

const MEMBERS = ['bg', 'text', 'border', 'dot', 'avatar'];

describe('TIER_STYLES — shape', () => {
  it('names the six tiers of the severity ramp, in order', () => {
    expect(Object.keys(TIER_STYLES)).toEqual(TIERS);
  });

  it('gives every tier the same five members', () => {
    for (const tier of TIERS) {
      expect(Object.keys(TIER_STYLES[tier]).sort(), tier).toEqual([...MEMBERS].sort());
    }
  });

  it('paints the avatar from the tier\'s mark token, not a copied hex', () => {
    for (const tier of TIERS) {
      expect(TIER_STYLES[tier].avatar, tier).toBe(`var(--color-tier-${tier.toLowerCase()}-mark)`);
    }
  });
});

describe('TIER_STYLES — both themes', () => {
  it('paints every class from the tier\'s own token, with no dark: companion', () => {
    for (const tier of TIERS) {
      const t = tier.toLowerCase();
      expect(TIER_STYLES[tier].bg, `${tier}.bg`).toBe(`bg-tier-${t}-soft`);
      expect(TIER_STYLES[tier].text, `${tier}.text`).toBe(`text-tier-${t}-ink`);
      expect(TIER_STYLES[tier].border, `${tier}.border`).toBe(`border-tier-${t}-edge`);
    }
  });

  it('leaves the thin mark one colour in both themes (the saturation rule)', () => {
    // `dot` is a 8px swatch / 2px rule: saturated enough to read on either
    // surface, so unlike bg/text/border it is a constant, not a theme token.
    for (const tier of TIERS) expect(TIER_STYLES[tier].dot).toBe(`bg-tier-${tier.toLowerCase()}-mark`);
    expect(Object.keys(catTokens('light')).filter(n => /^tier-.*-mark$/.test(n))).toEqual([]);
  });
});

describe('tierClass', () => {
  it('combines the fill and the label', () => {
    expect(tierClass('Critical')).toBe('bg-tier-critical-soft text-tier-critical-ink');
  });

  it('gives an unknown or missing tier no classes at all', () => {
    // A badge for "no score yet" is styled by its caller, not greyed out here.
    expect(tierClass(undefined)).toBe('');
    expect(tierClass(null)).toBe('');
    expect(tierClass('NoSuchTier')).toBe('');
    expect(tierClass('critical')).toBe('');   // the keys are capitalised
  });
});

describe('tierBarColor', () => {
  it('gives each tier its soft bar fill, from the --cat-tier-*-bar tokens', () => {
    expect(TIERS.map(tierBarColor)).toEqual(TIERS.map(t => `var(--cat-tier-${t.toLowerCase()}-bar)`));
    // and those are the soft -400 fills, the same in both themes
    expect(TIERS.map(t => catTokens('light')[`tier-${t.toLowerCase()}-bar`]))
      .toEqual(['#f87171', '#fb923c', '#facc15', '#60a5fa', '#9ca3af', '#e5e7eb']);
  });

  it('falls back to the None grey for an unscored or unknown tier', () => {
    expect(tierBarColor(undefined)).toBe(TIER_BAR_COLORS.None);
    expect(tierBarColor('NoSuchTier')).toBe('var(--cat-tier-none-bar)');
  });
});
