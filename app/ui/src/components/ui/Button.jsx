// The one button of the app: every clickable action is a `<Button variant=…>`.
//
// Six variants and three sizes, all drawn from the design tokens in index.css
// (#1893) — no component repeats a colour, and flipping the theme needs no
// `dark:` counterpart here. The variants reproduce the recipes this replaces
// (the former PrimaryButton / SecondaryButton / DangerButton), with one
// deliberate unification: all three now carry `font-medium`, which only the
// danger button had. The recipe itself lives in buttonStyles.js.
//
// `className` is for LAYOUT ONLY — margin, width, alignment. A colour passed
// through it reopens exactly the sprawl this component exists to close (593
// hand-styled `<button>` elements across 229 files); the lint rule that makes
// that mechanical landed in slice 3 (#1895).

import { buttonClass } from './buttonStyles';

/**
 * Props:
 *   variant    'primary' (default) | 'secondary' | 'subtle' | 'warning' | 'danger'
 *              | 'link'
 *   size       'md' (default) | 'sm' | 'lg'
 *   type       the button's type attribute, 'button' by default — never submit
 *              a form by accident
 *   onClick, disabled, children
 *   ariaLabel  the accessible name when the text alone is too generic
 *              ("Delete" in a row), title the hover hint
 *   ariaExpanded  for a button that opens something in place (a panel, a
 *              menu): whether it is open. Left out, the attribute is absent —
 *              a plain action button must not claim to be a disclosure.
 *   className  LAYOUT only (see above)
 *
 * An unknown variant or size falls back to the default rather than rendering an
 * unstyled button.
 */
export default function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  onClick,
  disabled,
  children,
  ariaLabel,
  ariaExpanded,
  title,
  className = '',
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-expanded={ariaExpanded}
      title={title}
      className={buttonClass(variant, size, className)}
    >
      {children}
    </button>
  );
}
