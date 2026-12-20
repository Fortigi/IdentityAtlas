// One colour per KIND of interview claim — a domain palette, like TAG_COLORS
// and TIER_STYLES beside it.
//
// It is not a status, so it is not the status tokens: a role, a membership and
// an alias are equally fine, and the reader has to tell six of them apart at a
// glance in a wall of transcript text. Six distinguishable hues are the point,
// which is exactly what a token set deliberately does not offer — so this is a
// `*Styles.js` style map (lint-allowlisted, like `tierStyles.js`), moved out of
// `contexts/interviews/transcript.helpers.js` in #1901 so that file holds
// transcript LOGIC and no colour.
//
// Per kind:
//   proposed   a light fill plus the underline colour, for a claim still to be
//              reviewed (transcript.helpers.js adds the dashed underline);
//   confirmed  the solid fill of a decided claim;
//   swatch     the saturated chip the legend draws — a thin mark, so it keeps
//              one saturated step per the Style Guide's saturation rule, while
//              the fills behind text stay soft.
//
// Each class names a `claim-*` entry of the categorical palette in index.css
// (#1906): `soft` / `fill` / `mark` are theme-aware (one class covers both
// themes), and `swatch` is a constant because a thin mark is the same in
// either theme. Every class is written out in full so Tailwind's scanner
// keeps it; recolour a kind THERE, not here.
export const CLAIM_KIND_STYLES = {
  role: { proposed: 'bg-claim-role-soft decoration-claim-role-mark', confirmed: 'bg-claim-role-fill', swatch: 'bg-claim-role-swatch' },
  roleHistory: { proposed: 'bg-claim-history-soft decoration-claim-history-mark', confirmed: 'bg-claim-history-fill', swatch: 'bg-claim-history-swatch' },
  membership: { proposed: 'bg-claim-membership-soft decoration-claim-membership-mark', confirmed: 'bg-claim-membership-fill', swatch: 'bg-claim-membership-swatch' },
  alias: { proposed: 'bg-claim-alias-soft decoration-claim-alias-mark', confirmed: 'bg-claim-alias-fill', swatch: 'bg-claim-alias-swatch' },
  property: { proposed: 'bg-claim-property-soft decoration-claim-property-mark', confirmed: 'bg-claim-property-fill', swatch: 'bg-claim-property-swatch' },
  description: { proposed: 'bg-claim-description-soft decoration-claim-description-mark', confirmed: 'bg-claim-description-fill', swatch: 'bg-claim-description-swatch' },
};

/** A rejected claim's mark: no kind colour left, struck through. */
export const REJECTED_MARK = 'bg-surface-raised text-text-muted line-through';

/** The text colour a mark sets over its fill, in both themes. */
export const MARK_TEXT = 'text-claim-text';
