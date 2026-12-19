// The claim-kind colours, moved out of transcript.helpers.js in #1901 so that
// file holds transcript logic and no colour.
//
// transcript.helpers.test.js covers how markClass() PICKS from this map. What
// is asserted here is the map's own shape: six distinguishable hues, each with
// every variant a view asks for, in both themes, and at the saturation tier the
// Style Guide gives a fill versus a thin mark. A missing dark fill or a legend
// swatch dropped to a 50 tier reads as styled and passes markClass's tests.
import { describe, it, expect } from 'vitest';
import { CLAIM_KIND_STYLES, MARK_TEXT, REJECTED_MARK } from '@ui/utils/claimKindStyles';

const entries = Object.entries(CLAIM_KIND_STYLES);

/** The hue of every `<prefix>-<hue>-<tier>` class in a class string. */
const hues = (cls) => (cls.match(/-(?:[a-z]+)-\d{2,3}\b/g) ?? []).map(m => m.split('-')[1]);

/** The tiers a given utility prefix is painted at, in one theme only. */
const tiers = (cls, prefix, theme) =>
  cls.split(/\s+/)
    .filter(t => (theme === 'dark' ? t.startsWith('dark:') : !t.startsWith('dark:')))
    .map(t => new RegExp(`^(?:dark:)?${prefix}-[a-z]+-(\\d{2,3})`).exec(t))
    .filter(Boolean)
    .map(m => Number(m[1]));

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

  it('keeps every kind to one hue, and no two kinds to the same one', () => {
    // Telling six kinds apart at a glance in a wall of transcript text is the
    // whole reason this is a hue map and not the status tokens.
    const perKind = entries.map(([kind, style]) => {
      const used = new Set(hues(`${style.proposed} ${style.confirmed} ${style.swatch}`));
      expect([...used], `${kind} must be one hue in every variant and theme`).toHaveLength(1);
      return [kind, [...used][0]];
    });
    const used = perKind.map(([, hue]) => hue);
    expect(new Set(used).size, `two kinds share a hue: ${used.join(', ')}`).toBe(used.length);
  });

  it('paints both themes, and the proposed mark its underline colour too', () => {
    // The map is applied raw — markClass adds the dashed underline but no
    // colour of its own — so an entry without a dark variant breaks that mark
    // in dark mode, and a `proposed` without `decoration-` underlines it in the
    // inherited text colour.
    for (const [kind, style] of entries) {
      expect(style.proposed, `${kind} proposed fill`).toMatch(/\bbg-/);
      expect(style.proposed, `${kind} proposed dark fill`).toMatch(/\bdark:bg-/);
      expect(style.proposed, `${kind} proposed underline`).toMatch(/\bdecoration-/);
      expect(style.proposed, `${kind} proposed dark underline`).toMatch(/\bdark:decoration-/);
      expect(style.confirmed, `${kind} confirmed fill`).toMatch(/\bbg-/);
      expect(style.confirmed, `${kind} confirmed dark fill`).toMatch(/\bdark:bg-/);
    }
  });

  it('keeps the legend swatch saturated and the fills behind text soft', () => {
    // The Style Guide's saturation rule: a thin mark (the legend chip) holds
    // the 500 tier, while a fill that text is read on top of stays in the soft
    // 50–200 tiers — mirrored in dark mode, where soft means the deep 700–900
    // end. A swatch dropped to 50 is invisible in the legend; a fill raised to
    // 500 makes the quote under it unreadable.
    for (const [kind, style] of entries) {
      expect(tiers(style.swatch, 'bg', 'light'), `${kind} swatch`).toEqual([500]);
      const fills = `${style.proposed} ${style.confirmed}`;
      for (const tier of tiers(fills, 'bg', 'light')) {
        expect(tier, `${kind} light fill tier ${tier}`).toBeLessThanOrEqual(200);
      }
      for (const tier of tiers(fills, 'bg', 'dark')) {
        expect(tier, `${kind} dark fill tier ${tier}`).toBeGreaterThanOrEqual(700);
      }
    }
  });
});

describe('REJECTED_MARK', () => {
  it('drops the kind colour entirely and strikes the quote through', () => {
    // A rejected claim is no longer one of the six — it is painted from the
    // neutral tokens, so it reads as withdrawn in either theme.
    expect(hues(REJECTED_MARK), 'a rejected mark keeps no hue').toEqual([]);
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
  it('sets the mark text colour in both themes', () => {
    // The fill underneath flips from a near-white tint to a dark one, so the
    // text on it cannot inherit the page colour in either theme.
    expect(MARK_TEXT).toMatch(/(?<!dark:)\btext-gray-\d{2,3}\b/);
    expect(MARK_TEXT).toMatch(/\bdark:text-gray-\d{2,3}\b/);
  });
});
