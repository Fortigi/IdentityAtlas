// ESLint rule: no-raw-palette
//
// Colours and sizes come from the design tokens in `src/index.css` (see
// docs/contributing/style-guide.md § Design tokens), not from a raw Tailwind
// palette tier written into a class string. This rule rejects both halves of
// that drift:
//
//   - a RAW PALETTE CLASS — a colour-bearing utility ending in a named Tailwind
//     hue + tier (`bg-blue-600`, `dark:text-gray-400`, `hover:bg-red-500/50`),
//     plus the literal `white` / `black` utilities (`bg-white`, `text-black`).
//     Surface drift is the main thing the tokens solve, so those count too;
//     `transparent` / `current` / `inherit` carry no theme and do not.
//   - an ARBITRARY VALUE for colour, font size or spacing (`bg-[#333]`,
//     `text-[11px]`, `p-[3px]`). Layout brackets (`grid-cols-[auto_1fr]`,
//     `w-[320px]`, `max-h-[40vh]`, `z-[60]`) are NOT counted — they mostly have
//     no token equivalent.
//
// Every string literal and template-literal part is checked, not only
// `className` attributes: class strings are routinely held in a constant or a
// style map (`utils/tierStyles.js` has no JSX at all), and checking only the
// attribute would leave "move the string into a constant" as a free dodge.
//
// Two exemptions, both applied in eslint.config.js rather than here:
//   - the ALLOWLIST — `components/ui/**`, `index.css`, the style maps and
//     `*.styles.js` / `*Styles.js` — the files whose job is to hold colour.
//   - EXISTING DEBT — every file listed in `.ci/ui-palette-baseline.json`.
//     That baseline is the one source of truth for what is grandfathered; the
//     shrink-only ratchet (`tools/palette/ratchet.py`) owns those files until
//     their count reaches 0, at which point they leave the baseline and this
//     rule takes over automatically.
//
// `tools/crawlers/**` is outside app/ui's ESLint base path. It is not linted by
// this rule at all — the ratchet covers both trees and is its enforcement.
//
// The ratchet re-implements the two matchers below in Python (it is a pinned
// Python gate, so it cannot import them). `tools/palette/matcher-cases.json`
// is the shared fixture both sides are tested against, so a divergence fails
// CI naming that file.

/** The 22 default Tailwind hue names. */
export const PALETTE_HUES = [
  'slate', 'gray', 'zinc', 'neutral', 'stone', 'red', 'orange', 'amber', 'yellow',
  'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet',
  'purple', 'fuchsia', 'pink', 'rose',
];

/** The tiers each hue is published in. */
export const PALETTE_SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];

/** Utility prefixes that carry a colour. */
export const COLOUR_PREFIXES = [
  'bg', 'text', 'border', 'ring', 'divide', 'placeholder', 'from', 'via', 'to',
  'fill', 'stroke', 'outline', 'decoration', 'shadow', 'accent', 'caret',
];

/** Utility prefixes that carry spacing (padding / margin / gap). */
export const SPACING_PREFIXES = [
  'p', 'px', 'py', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe',
  'm', 'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'ms', 'me',
  'gap', 'gap-x', 'gap-y', 'space-x', 'space-y',
];

// Side / position segments a colour utility may carry before the hue
// (`border-t-gray-200`, `ring-offset-gray-100`).
const SIDES = ['x', 'y', 't', 'r', 'b', 'l', 's', 'e', 'offset'];

// Longest-first so an alternation never stops at a shorter prefix that happens
// to be a prefix of the right one (`space-x` before `space`, `px` before `p`).
const alternation = (names) =>
  [...names].sort((a, b) => b.length - a.length || a.localeCompare(b)).join('|');

// An optional `/opacity` tail: `bg-blue-600/50`, `bg-gray-50/[0.06]`.
const OPACITY = '(?:\\/(?:\\d{1,3}|\\[[^\\]]*\\]))?';

const PALETTE_RE = new RegExp(
  `^(?:${alternation(COLOUR_PREFIXES)})(?:-(?:${alternation(SIDES)}))?`
  + `-(?:(?:${alternation(PALETTE_HUES)})-(?:${alternation(PALETTE_SHADES)})|white|black)`
  + `${OPACITY}$`,
);

const ARBITRARY_RE = new RegExp(
  `^(?:${alternation([...COLOUR_PREFIXES, ...SPACING_PREFIXES])})-\\[[^\\]]*\\]${OPACITY}$`,
);

/**
 * The bare utility a class token applies: variant prefixes (`dark:hover:`), the
 * `!` important marker and a leading `-` (a negative scale value) removed.
 */
export function baseUtility(token) {
  const bracket = token.indexOf('[');
  const head = bracket === -1 ? token : token.slice(0, bracket);
  const tail = bracket === -1 ? '' : token.slice(bracket);
  const colon = head.lastIndexOf(':');
  return ((colon === -1 ? head : head.slice(colon + 1)) + tail).replace(/^[!-]+/, '');
}

const classTokens = (str) => String(str).split(/\s+/).filter(Boolean);

/** The raw palette classes in a class string, as written (variants included). */
export function findRawPaletteClasses(str) {
  return classTokens(str).filter((token) => PALETTE_RE.test(baseUtility(token)));
}

/** The colour / font-size / spacing arbitrary values in a class string. */
export function findArbitraryValues(str) {
  return classTokens(str).filter((token) => ARBITRARY_RE.test(baseUtility(token)));
}

/** Both kinds at once — what the ratchet counts per file. */
export function findViolations(str) {
  return [...findRawPaletteClasses(str), ...findArbitraryValues(str)];
}

function check(node, value, context) {
  for (const cls of findRawPaletteClasses(value)) {
    context.report({ node, messageId: 'rawPalette', data: { cls } });
  }
  for (const cls of findArbitraryValues(value)) {
    context.report({ node, messageId: 'arbitraryValue', data: { cls } });
  }
}

export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Colours and sizes come from the design tokens in index.css, not from raw Tailwind '
        + 'palette tiers or one-off arbitrary values.',
      url: 'docs/contributing/style-guide.md',
    },
    schema: [],
    messages: {
      rawPalette:
        '"{{cls}}" is a raw Tailwind palette class. Paint from the design tokens in '
        + 'src/index.css (bg-surface, bg-surface-raised, border-border, text-text, '
        + 'text-text-muted, bg-primary, text-danger, ...) or build the screen from '
        + '@ui/components/ui/. See docs/contributing/style-guide.md.',
      arbitraryValue:
        '"{{cls}}" is a one-off arbitrary value for colour, font size or spacing. Use a named '
        + 'step from the scales in src/index.css (e.g. text-2xs instead of text-[11px]).',
    },
  },

  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value, context);
      },
      TemplateElement(node) {
        check(node, node.value.cooked || '', context);
      },
    };
  },
};
