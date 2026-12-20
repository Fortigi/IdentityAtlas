// The claim-kind colours, moved out of transcript.helpers.js in #1901 so that
// file holds transcript logic and no colour.
//
// transcript.helpers.test.js covers how markClass() PICKS from this map. What
// is asserted here is the map's own shape: six distinguishable colours, each
// with every variant a view asks for, in both themes, and at the saturation the
// Style Guide gives a fill versus a thin mark. A missing dark fill or a legend
// swatch dropped to a soft tint reads as styled and passes markClass's tests.
//
// Since #1906 the classes name `claim-*` entries of the categorical palette
// instead of Tailwind tiers, so hue and saturation are read off the token
// VALUES in index.css rather than off the class names.
import { describe, it, expect } from 'vitest';
import { CLAIM_KIND_STYLES, MARK_TEXT, REJECTED_MARK } from '@ui/utils/claimKindStyles';
import { catTokens, colourTokenOf, paletteTokens, unthemedColours } from '../../e2e/designTokens.js';

const entries = Object.entries(CLAIM_KIND_STYLES);

/** The palette tokens a class string names. */
const tokensOf = (cls) => cls.split(/\s+/).map(colourTokenOf).filter(Boolean);

/**
 * The oklch hue angle and lightness of a token's value in one theme. Two kinds
 * "share a hue" when their angles coincide; a fill is "soft" and a mark
 * "saturated" by lightness — which is what the tier numbers used to stand for.
 */
function oklch(name, theme = 'light') {
  const value = catTokens(theme)[name] ?? paletteTokens()[name];
  const m = /^oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)/.exec(value ?? '');
  if (!m) throw new Error(`${name} is not an oklch value in the ${theme} theme: ${value}`);
  return { lightness: Number(m[1]), chroma: Number(m[2]), hue: Number(m[3]) };
}

describe('CLAIM_KIND_STYLES', () => {
  it('gives every kind all three variants a view draws', () => {
    // `proposed` paints the transcript mark still to be reviewed, `confirmed`
    // the decided one, `swatch` the legend chip. A view indexes them by name,
    // so a missing one renders an unstyled mark rather than failing.
    for (const [kind, style] of entries) {
      for (const variant of ['proposed', 'confirmed', 'swatch']) {
        expect(style[variant], `${kind}.${variant}`).toEqual(expect.any(String));
        expect(style[variant], `${kind}.${variant}`).not.toBe('');
      }
    }
  });

  it('keeps every kind to one colour, and no two kinds to the same one', () => {
    // Telling six kinds apart at a glance in a wall of transcript text is the
    // whole reason this is a colour map and not the status tokens. Each kind
    // draws its three variants from its OWN `claim-<kind>-*` family — mixing
    // two families is how a kind ends up half one colour and half another.
    const perKind = entries.map(([kind, style]) => {
      const families = new Set(tokensOf(`${style.proposed} ${style.confirmed} ${style.swatch}`)
        .map(name => name.replace(/-(?:soft|fill|mark|swatch)$/, '')));
      expect([...families], `${kind} must draw every variant from one family`).toHaveLength(1);
      return [kind, [...families][0]];
    });
    const families = perKind.map(([, family]) => family);
    expect(new Set(families).size, `two kinds share a family: ${families.join(', ')}`)
      .toBe(families.length);

    // And the families really are different colours, not six aliases of one:
    // compare the values the legend swatches resolve to.
    const swatches = entries.map(([, style]) => paletteTokens()[tokensOf(style.swatch)[0]]);
    expect(swatches.every(Boolean), 'every swatch must be a declared constant').toBe(true);
    expect(new Set(swatches).size, `two kinds share a swatch colour: ${swatches.join(', ')}`)
      .toBe(swatches.length);
  });

  it('paints both themes, and the proposed mark its underline colour too', () => {
    // The map is applied raw — markClass adds the dashed underline but no
    // colour of its own — so an entry whose fill does not follow the theme
    // breaks that mark in dark mode, and a `proposed` without `decoration-`
    // underlines it in the inherited text colour. One theme-aware token covers
    // both themes now, so a `dark:` twin is itself the regression.
    for (const [kind, style] of entries) {
      expect(style.proposed, `${kind} proposed fill`).toMatch(/(^|\s)bg-claim-/);
      expect(style.proposed, `${kind} proposed underline`).toMatch(/(^|\s)decoration-claim-/);
      expect(style.confirmed, `${kind} confirmed fill`).toMatch(/(^|\s)bg-claim-/);
      for (const variant of ['proposed', 'confirmed', 'swatch']) {
        expect(unthemedColours(style[variant]), `${kind}.${variant}`).toEqual([]);
      }
      // The theme-aware pair really differs per theme (the swatch is a mark,
      // deliberately the same in both, so it is declared as a constant).
      for (const name of tokensOf(`${style.proposed} ${style.confirmed}`)) {
        expect(catTokens('dark')[name], `${name} dark step`).toBeTruthy();
        expect(catTokens('dark')[name], `${name} must differ between themes`)
          .not.toBe(catTokens('light')[name]);
      }
    }
  });

  it('keeps the legend swatch saturated and the fills behind text soft', () => {
    // The Style Guide's saturation rule, read off the token values: a thin mark
    // (the legend chip) is a mid, saturated colour, while a fill that text is
    // read on top of stays near-white in light mode and deep in dark mode. A
    // washed-out swatch is invisible in the legend; a saturated fill makes the
    // quote under it unreadable.
    for (const [kind, style] of entries) {
      const [swatch] = tokensOf(style.swatch);
      expect(oklch(swatch).lightness, `${kind} swatch lightness`).toBeGreaterThan(55);
      expect(oklch(swatch).lightness, `${kind} swatch lightness`).toBeLessThan(80);
      expect(oklch(swatch).chroma, `${kind} swatch chroma`).toBeGreaterThan(0.1);
      for (const name of tokensOf(`${style.proposed} ${style.confirmed}`).filter(n => n.endsWith('-soft') || n.endsWith('-fill'))) {
        expect(oklch(name, 'light').lightness, `${kind} light fill ${name}`).toBeGreaterThan(85);
        expect(oklch(name, 'dark').lightness, `${kind} dark fill ${name}`).toBeLessThan(60);
      }
    }
  });
});

describe('REJECTED_MARK', () => {
  it('drops the kind colour entirely and strikes the quote through', () => {
    // A rejected claim is no longer one of the six — it is painted from the
    // neutral tokens, so it reads as withdrawn in either theme.
    expect(
      tokensOf(REJECTED_MARK).filter(name => name.startsWith('claim-')),
      'a rejected mark keeps no kind colour',
    ).toEqual([]);
    expect(REJECTED_MARK).toMatch(/\bline-through\b/);
    expect(REJECTED_MARK).toMatch(/\bbg-surface-raised\b/);
    expect(REJECTED_MARK).toMatch(/\btext-text-muted\b/);
  });

  it('shares no kind styling, so it cannot be mistaken for a decided claim', () => {
    for (const [kind, style] of entries) {
      expect(REJECTED_MARK, kind).not.toBe(style.confirmed);
      expect(REJECTED_MARK, kind).not.toBe(style.proposed);
    }
  });
});

describe('MARK_TEXT', () => {
  it('sets the mark text colour in both themes, from one token', () => {
    // The fill underneath flips from a near-white tint to a dark one, so the
    // text on it cannot inherit the page colour in either theme — and since
    // #1906 that is one theme-aware token rather than a light/dark pair.
    expect(MARK_TEXT).toBe('text-claim-text');
    expect(unthemedColours(MARK_TEXT)).toEqual([]);
    expect(oklch('claim-text', 'light').lightness, 'dark ink on the light tint')
      .toBeLessThan(oklch('claim-text', 'dark').lightness);
  });
});
