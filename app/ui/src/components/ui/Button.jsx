// The one button of the app: every clickable action is a `<Button variant=…>`.
//
// Four variants and two sizes, all drawn from the design tokens in index.css
// (#1893) — no component repeats a colour, and flipping the theme needs no
// `dark:` counterpart here. The variants reproduce the recipes this replaces
// (the former PrimaryButton / SecondaryButton / DangerButton), with one
// deliberate unification: all three now carry `font-medium`, which only the
// danger button had. The size scale lives in buttonSizes.js.
//
// `className` is for LAYOUT ONLY — margin, width, alignment. A colour passed
// through it reopens exactly the sprawl this component exists to close (593
// hand-styled `<button>` elements across 229 files); the lint rule that makes
// that mechanical lands in slice 3 (#1895).

import { BUTTON_SIZES } from './buttonSizes';

// `link` is text only — no background, no border — and uses the `info` token
// rather than `primary`: the dark primary (blue-700) on the dark surface
// measures ~2.2:1, while info's blue-300 clears AA in both themes.
const VARIANTS = {
  primary: 'bg-primary text-white hover:bg-primary-hover',
  secondary: 'border border-border bg-surface text-text hover:bg-surface-raised',
  danger: 'border border-danger/40 text-danger hover:bg-danger/10',
  link: 'text-info hover:underline',
};

const BASE = 'rounded text-xs font-medium disabled:opacity-50';

/**
 * Props:
 *   variant    'primary' (default) | 'secondary' | 'danger' | 'link'
 *   size       'md' (default) | 'sm'
 *   type       the button's type attribute, 'button' by default — never submit
 *              a form by accident
 *   onClick, disabled, children
 *   ariaLabel  the accessible name when the text alone is too generic
 *              ("Delete" in a row), title the hover hint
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
  title,
  className = '',
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      className={`${BASE} ${BUTTON_SIZES[size] || BUTTON_SIZES.md} ${VARIANTS[variant] || VARIANTS.primary} ${className}`}
    >
      {children}
    </button>
  );
}
