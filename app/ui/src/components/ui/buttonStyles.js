// The button's class recipe, declared once. It sits beside Button.jsx rather
// than inside it so that file exports a component and nothing else (the
// react-refresh rule), and so a caller that cannot render a component at the
// point it needs the classes can still ask for them instead of writing a second
// copy: the crawler wizards' WIZARD_NEXT_CLS / WIZARD_BACK_CLS (#1896) are
// `buttonClass(...)` calls, not hand-kept strings.
//
// Renamed from buttonSizes.js when the variants moved here with it — one file
// holding the whole recipe beats a size scale here and a colour table there.

// Every size carries its own padding, text step and corner, so a caller never
// has to override one of them through `className` (two competing `text-…`
// utilities on one element resolve by stylesheet order, not by the order they
// are written — a silent coin flip). `lg` is the wizard / page-header button:
// the step buttons of every crawler wizard and the Add Crawler action.
//
// `icon` and `glyph` are the two SQUARE buttons — no padding of their own, a
// fixed box with one mark centred in it, so the centring travels with the size
// instead of being re-typed as a layout className at every call site. Both
// joined the scale with the matrix grid (#1897): `icon` is the 24px corner
// control that had its own BASE_BTN / IDLE_BTN / ACTIVE_BTN strings, `glyph` the
// 16px expand/collapse chevron the grid draws inside a 24px cell.
export const BUTTON_SIZES = {
  glyph: 'inline-flex h-4 w-4 shrink-0 items-center justify-center text-3xs leading-none rounded',
  icon: 'inline-flex h-6 w-6 shrink-0 items-center justify-center text-xs rounded',
  sm: 'px-2 py-0.5 text-xs rounded',
  md: 'px-3 py-1 text-xs rounded',
  lg: 'px-4 py-2 text-sm rounded-lg',
};

/** Whether `size` is one of the sizes Button accepts. */
export const isButtonSize = (size) => Object.hasOwn(BUTTON_SIZES, size);

// `link` is text only — no background, no border — and uses the `info` token
// rather than `primary`: the dark primary (blue-700) on the dark surface
// measures ~2.2:1, while info's blue-300 clears AA in both themes.
// Two variants joined the four in #1896, both for recipes the crawler wizards
// and the Crawlers page were writing by hand in every file that needed one:
//
//   `subtle` — the quiet filled button (the former `bg-gray-100 hover:bg-gray-200
//     dark:bg-gray-700` family: Back, Configure, Export, Details, + Add
//     Schedule). It is `secondary` without the outline, which is what makes it
//     recede next to the primary action beside it.
//   `warning` — the danger recipe in the warning token: an action that is heavy
//     rather than destructive ("Run Full", which re-fetches a whole source and
//     resets its delta tokens). It was an amber fill with white text, which has
//     no readable dark counterpart (the dark warning token is amber-300).
//   `selected` — `secondary` in the ON state: the tinted outline a toggle wears
//     while it is pressed (the matrix grid's corner controls, #1897). It is the
//     `bg-info/10 text-info` recipe `Badge` already paints a pill with, so a
//     pressed toggle and an info pill cannot drift apart.
//   `quiet` — a bare mark that only colours up on hover, with no box at all: the
//     grid's ▸/▾/↳ chevrons (#1897), which sit INSIDE a 24px data cell and would
//     redraw the grid if they carried a fill or a border.
export const BUTTON_VARIANTS = {
  primary: 'bg-primary text-white hover:bg-primary-hover',
  secondary: 'border border-border bg-surface text-text hover:bg-surface-raised',
  selected: 'border border-info/40 bg-info/10 text-info hover:bg-info/20',
  subtle: 'bg-surface-raised text-text hover:bg-border',
  quiet: 'text-text-muted hover:text-info',
  warning: 'border border-warning/40 text-warning hover:bg-warning/10',
  danger: 'border border-danger/40 text-danger hover:bg-danger/10',
  link: 'text-info hover:underline',
};

const BASE = 'font-medium disabled:opacity-50 disabled:cursor-not-allowed';

/**
 * The full class string for one button. An unknown variant or size falls back
 * to the default rather than returning an unstyled recipe.
 *
 * @param {string} [variant] 'primary' | 'secondary' | 'selected' | 'subtle'
 *                           | 'quiet' | 'warning' | 'danger' | 'link'
 * @param {string} [size]    'glyph' | 'icon' | 'sm' | 'md' | 'lg'
 * @param {string} [className] layout-only extras (margin, width, alignment)
 */
export function buttonClass(variant = 'primary', size = 'md', className = '') {
  const sized = BUTTON_SIZES[size] || BUTTON_SIZES.md;
  const painted = BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary;
  return `${BASE} ${sized} ${painted}${className ? ` ${className}` : ''}`;
}
