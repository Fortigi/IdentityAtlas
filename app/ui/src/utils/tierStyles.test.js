// The risk-tier presentation map (#1904). It has no JSX and ~30 importers read
// its members straight into a className, so the two things that can break it
// are a changed shape (a consumer reads `undefined` and the badge loses a
// colour) and a light class without its dark companion (the badge disappears
// into the dark surface). Both are asserted here, plus the fallbacks every
// caller relies on for an unscored or unknown tier.

import { describe, it, expect } from 'vitest';
import { TIER_STYLES, TIER_BAR_COLORS, tierBarColor, tierBoxStyle, tierClass } from './tierStyles';

/** The severity ramp, in order. A tier added or dropped must be a deliberate edit. */
const TIERS = ['Critical', 'High', 'Medium', 'Low', 'Minimal', 'None'];

const MEMBERS = [
  'bg', 'text', 'border', 'dot', 'avatar', 'box', 'boxBorder',
  'darkBg', 'darkText', 'darkBorder', 'darkBox', 'darkBoxBorder',
];

/** The light class and the `dark:` class that must cover the same property. */
const PAIRS = [['bg', 'darkBg', 'bg'], ['text', 'darkText', 'text'], ['border', 'darkBorder', 'border']];

describe('TIER_STYLES — shape', () => {
  it('names the six tiers of the severity ramp, in order', () => {
    expect(Object.keys(TIER_STYLES)).toEqual(TIERS);
  });

  it('gives every tier the same twelve members', () => {
    for (const tier of TIERS) {
      expect(Object.keys(TIER_STYLES[tier]).sort(), tier).toEqual([...MEMBERS].sort());
    }
  });

  it('keeps the inline-hex members hex (they move onto tokens in #1905)', () => {
    for (const tier of TIERS) {
      for (const member of ['avatar', 'box', 'boxBorder', 'darkBox', 'darkBoxBorder']) {
        expect(TIER_STYLES[tier][member], `${tier}.${member}`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });
});

describe('TIER_STYLES — both themes', () => {
  it('pairs every light class with a dark: class on the same property and the same tier', () => {
    for (const tier of TIERS) {
      const s = TIER_STYLES[tier];
      for (const [light, dark, prefix] of PAIRS) {
        // e.g. bg: 'bg-tier-low-soft' / darkBg: 'dark:bg-tier-low-soft-dark/40'
        const entry = s[light].replace(new RegExp(`^${prefix}-`), '');
        expect(s[dark], `${tier}.${dark}`).toMatch(new RegExp(`^dark:${prefix}-${entry}-dark(?:/\\d+)?$`));
      }
    }
  });

  it('paints every class from a tier token, never a palette tier', () => {
    for (const tier of TIERS) {
      for (const member of ['bg', 'text', 'border', 'dot', 'darkBg', 'darkText', 'darkBorder']) {
        expect(TIER_STYLES[tier][member], `${tier}.${member}`).toMatch(/^(?:dark:)?(?:bg|text|border)-tier-[a-z]+-/);
      }
    }
  });

  it('leaves the thin mark one colour in both themes (the saturation rule)', () => {
    // `dot` is a 8px swatch / 2px rule: saturated enough to read on either
    // surface, so unlike bg/text/border it deliberately has no dark companion.
    for (const tier of TIERS) expect(TIER_STYLES[tier].dot).toBe(`bg-tier-${tier.toLowerCase()}-mark`);
  });
});

describe('tierClass', () => {
  it('combines the fill and the label for both themes', () => {
    expect(tierClass('Critical')).toBe(
      'bg-tier-critical-soft text-tier-critical-ink dark:bg-tier-critical-soft-dark/40 dark:text-tier-critical-ink-dark',
    );
  });

  it('gives an unknown or missing tier no classes at all', () => {
    // A badge for "no score yet" is styled by its caller, not greyed out here.
    expect(tierClass(undefined)).toBe('');
    expect(tierClass(null)).toBe('');
    expect(tierClass('NoSuchTier')).toBe('');
    expect(tierClass('critical')).toBe('');   // the keys are capitalised
  });
});

describe('tierBoxStyle', () => {
  it('returns the light box colours by default and the dark ones when asked', () => {
    expect(tierBoxStyle('Low', false)).toEqual({ backgroundColor: '#eff6ff', borderColor: '#93c5fd' });
    expect(tierBoxStyle('Low', true)).toEqual({ backgroundColor: '#0c1a2e', borderColor: '#1e3a5f' });
  });

  it('falls back to the None entry for an unknown tier, in both themes', () => {
    expect(tierBoxStyle('NoSuchTier', false)).toEqual(tierBoxStyle('None', false));
    expect(tierBoxStyle(undefined, true)).toEqual(tierBoxStyle('None', true));
    // and that fallback is the grey box, not the critical one
    expect(tierBoxStyle('NoSuchTier', false).backgroundColor).toBe('#f3f4f6');
  });
});

describe('tierBarColor', () => {
  it('gives each tier its soft bar fill', () => {
    expect(TIERS.map(tierBarColor)).toEqual(['#f87171', '#fb923c', '#facc15', '#60a5fa', '#9ca3af', '#e5e7eb']);
  });

  it('falls back to the None grey for an unscored or unknown tier', () => {
    expect(tierBarColor(undefined)).toBe(TIER_BAR_COLORS.None);
    expect(tierBarColor('NoSuchTier')).toBe('#e5e7eb');
  });
});
