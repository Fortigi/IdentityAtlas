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
//              the 500 tier per the Style Guide's saturation rule, while the
//              fills behind text stay in the soft 50–200 tiers.
//
// Every class is written out in full so Tailwind's scanner keeps it.
export const CLAIM_KIND_STYLES = {
  role: { proposed: 'bg-blue-50 decoration-blue-600 dark:bg-blue-900/30 dark:decoration-blue-300', confirmed: 'bg-blue-200 dark:bg-blue-700/60', swatch: 'bg-blue-500' },
  roleHistory: { proposed: 'bg-indigo-50 decoration-indigo-600 dark:bg-indigo-900/30 dark:decoration-indigo-300', confirmed: 'bg-indigo-200 dark:bg-indigo-700/60', swatch: 'bg-indigo-500' },
  membership: { proposed: 'bg-purple-50 decoration-purple-600 dark:bg-purple-900/30 dark:decoration-purple-300', confirmed: 'bg-purple-200 dark:bg-purple-700/60', swatch: 'bg-purple-500' },
  alias: { proposed: 'bg-teal-50 decoration-teal-600 dark:bg-teal-900/30 dark:decoration-teal-300', confirmed: 'bg-teal-200 dark:bg-teal-700/60', swatch: 'bg-teal-500' },
  property: { proposed: 'bg-amber-50 decoration-amber-600 dark:bg-amber-900/30 dark:decoration-amber-300', confirmed: 'bg-amber-200 dark:bg-amber-700/60', swatch: 'bg-amber-500' },
  description: { proposed: 'bg-emerald-50 decoration-emerald-600 dark:bg-emerald-900/30 dark:decoration-emerald-300', confirmed: 'bg-emerald-200 dark:bg-emerald-700/60', swatch: 'bg-emerald-500' },
};

/** A rejected claim's mark: no kind colour left, struck through. */
export const REJECTED_MARK = 'bg-surface-raised text-text-muted line-through';

/** The text colour a mark sets over its fill, in both themes. */
export const MARK_TEXT = 'text-gray-900 dark:text-gray-50';
