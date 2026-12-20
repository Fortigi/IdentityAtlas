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
//
// The matrix dialogs (#1898) added two more:
//   `heading` — a NAME that is also its own menu: the matrix strip's title
//               button. It is the only 14px step with small padding, so the
//               document's name reads as a heading and not as a toolbar button.
//   `segment` — one segment of a segmented control. The only size with NO
//               corner of its own: the group draws the rounded box and clips
//               its children, so a segment that rounded itself would leave a
//               notch at every join.
//
// The entity list and detail pages (#1899) brought the last two, both for the
// two bars every list page draws above its table:
//   `filter`  — a control of the FILTER bar ("+ Add filter", "Clear all",
//               "Columns", "Manage tags"). `sm`'s width at the row height of
//               the search input beside it, so the bar reads as one row of
//               controls rather than as buttons floating in it.
//   `action`  — an action of the SELECTION bar ("Assign Tag", "Set Category")
//               or of a pager (Prev / Next). `md`'s box at the 14px step,
//               because both bars set their text at 14px and a 12px button in
//               them reads as a different control.
//
// Reports and Ask (#1900) brought the two the rest of the app had been writing
// by hand all along:
//   `toolbar` — the action that sits in a page's or a panel's own action row:
//               New report / Edit / Delete, Refresh, Download, Save, the "did
//               you mean …?" choices. `px-3 py-1.5 text-sm`, the single most
//               copied button geometry in the tree (118 occurrences before this
//               slice) and a step taller than `action`, which belongs to the
//               bars that sit INSIDE a panel.
//   `pill`    — a suggestion offered as a rounded chip: the assistant's example
//               questions. The only size with a full round, because that shape
//               is what says "one of several things you could try" rather than
//               "the action of this panel".
//
// The access graph (#1903) brought the last one:
//   `control` — a control of a pane's own corner overlay: the graph's − / % / +
//               / Fit cluster. A 32px-tall box that takes its width from its
//               content (one 16px mark, or the zoom readout), and the only size
//               besides `segment` with NO corner of its own — the overlay draws
//               the rounded box and each end button rounds its own side, which
//               a corner here would fight.
export const BUTTON_SIZES = {
  glyph: 'inline-flex h-4 w-4 shrink-0 items-center justify-center text-3xs leading-none rounded',
  icon: 'inline-flex h-6 w-6 shrink-0 items-center justify-center text-xs rounded',
  pill: 'px-2.5 py-0.5 text-xs rounded-full',
  sm: 'px-2 py-0.5 text-xs rounded',
  filter: 'px-2 py-1 text-xs rounded',
  md: 'px-3 py-1 text-xs rounded',
  segment: 'px-2.5 py-1 text-xs',
  control: 'inline-flex h-8 shrink-0 items-center justify-center px-2 text-sm font-semibold',
  heading: 'px-1.5 py-1 text-sm rounded',
  action: 'px-3 py-1 text-sm rounded',
  toolbar: 'px-3 py-1.5 text-sm rounded',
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
//
// Four more came with the matrix dialogs and the saved-matrix pages (#1898),
// each replacing a recipe those files were keeping privately:
//
//   `dashed` — the opener of something that is not there yet: "+ Context",
//     "+ Attribute". The dashed outline is what says "this adds a row", as
//     opposed to `secondary`, which acts on what is already on screen.
//   `ghost` — no box until the pointer is on it: a row of a dropdown menu, and
//     the matrix strip's name button. `subtle` carries its fill at rest, which
//     would draw a box around every item of a menu.
//   `ghostDanger` — `ghost` for the one destructive row of a menu (Delete…).
//     The Style Guide names "a red item in a ⋯ menu" as one of the two places a
//     delete is not the outlined `danger` button.
//   `quietDanger` — `quiet` for a mark that REMOVES something: the × on a
//     filter chip or a sort row. Muted at rest like `quiet`, it turns danger
//     rather than info on hover, because pressing it throws the row away.
//
// The list pages (#1899) completed the outlined-status set. `warning` and
// `danger` were already "an outline in the status token, filled only on hover";
// `info` is that same recipe in the interactive colour — the blue-outlined
// button the list pages drew by hand for "Tags by others", "Manage tags",
// "Convert" and "Tag all N matching". `dashedInfo` is `dashed` in it: the
// opener of something that is not there yet ("+ Add filter", "+ New Tag",
// "+ New Category"), where `dashed` is the grey one the matrix wizard uses.
//
// Contexts and admin (#1901) brought one more, the recipe their row-level
// actions had been writing by hand (the Adjust-tree log's Undo / Redo /
// Follow, the interview panels' Edit / Why?):
//   `ghostInfo` — `ghost` in the interactive colour: a text action that sits
//     INSIDE a row or a list item and tints on hover rather than carrying a box
//     at rest. `info` is the same colour with an outline, which would draw a
//     button into every row of a log; `link` underlines instead of tinting,
//     which reads as navigation rather than as an action on this row.
//
// The remainder slice (#1903) closed the outlined-status set with the one step
// it was missing:
//   `success` — the AFFIRMING counterpart of `danger`: Confirm on a correlation
//     the analyst accepts, which sits next to the Remove that rejects it. Both
//     are an outline in their status token, so the pair reads as two answers to
//     one question rather than as an action and a warning.
export const BUTTON_VARIANTS = {
  primary: 'bg-primary text-on-accent hover:bg-primary-hover',
  secondary: 'border border-border bg-surface text-text hover:bg-surface-raised',
  selected: 'border border-info/40 bg-info/10 text-info hover:bg-info/20',
  subtle: 'bg-surface-raised text-text hover:bg-border',
  dashed: 'border border-dashed border-border text-text-muted hover:border-text-muted hover:text-text',
  dashedInfo: 'border border-dashed border-info/40 text-info hover:bg-info/10',
  info: 'border border-info/40 text-info hover:bg-info/10',
  ghost: 'text-text hover:bg-surface-raised',
  ghostInfo: 'text-info hover:bg-info/10',
  ghostDanger: 'text-danger hover:bg-surface-raised',
  quiet: 'text-text-muted hover:text-info',
  quietDanger: 'text-text-muted hover:text-danger',
  success: 'border border-success/40 text-success hover:bg-success/10',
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
 *                           | 'dashed' | 'dashedInfo' | 'info' | 'ghost'
 *                           | 'ghostInfo' | 'ghostDanger' | 'quiet'
 *                           | 'quietDanger' | 'success' | 'warning' | 'danger'
 *                           | 'link'
 * @param {string} [size]    'glyph' | 'icon' | 'pill' | 'sm' | 'filter' | 'md'
 *                           | 'segment' | 'control' | 'heading' | 'action'
 *                           | 'toolbar' | 'lg'
 * @param {string} [className] layout-only extras (margin, width, alignment)
 */
export function buttonClass(variant = 'primary', size = 'md', className = '') {
  const sized = BUTTON_SIZES[size] || BUTTON_SIZES.md;
  const painted = BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary;
  return `${BASE} ${sized} ${painted}${className ? ` ${className}` : ''}`;
}
