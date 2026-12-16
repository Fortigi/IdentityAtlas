// The one button of the UI. Four jobs (`variant`) and two densities (`size`),
// all painted from the design tokens in index.css — a screen never writes a
// colour class for a button again, and recolouring the primary moves every
// primary button with it.
//
// `className` is for LAYOUT only (margin, width, alignment). Colour belongs to
// the variant; passing a palette class here is what this component exists to
// stop.

// Variant recipes. Each one is the recipe the app already used, restated in
// tokens: primary = the blue action, secondary = the outlined one beside it,
// danger = the red-outlined delete (it only asks — the caller still confirms
// through `dialog.confirm({ danger: true })`), link = text that acts.
const VARIANTS = {
  primary: 'rounded bg-primary text-white hover:bg-primary-hover',
  secondary: 'rounded border border-border bg-surface text-text hover:bg-surface-raised',
  danger: 'rounded border border-danger/30 text-danger font-medium hover:bg-danger/10',
  link: 'text-primary hover:underline',
};

// `md` beside other toolbar buttons, `sm` for a button inside a table row.
// `link` takes neither: it is text that acts, and padding would push it out of
// line with the sentence it sits in.
const SIZES = { sm: 'px-2 py-0.5', md: 'px-3 py-1' };

/**
 * Props:
 *   variant    'primary' (default) | 'secondary' | 'danger' | 'link'
 *   size       'md' (default) | 'sm'
 *   type       'button' (default) — a button in a form says 'submit' itself
 *   onClick()  called when pressed
 *   disabled   greys it out and stops the click
 *   ariaLabel  the accessible name when the text alone is "Delete"
 *   title      hover tooltip
 *   className  layout classes only — never colour
 */
export default function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  onClick,
  disabled,
  ariaLabel,
  title,
  className = '',
  children,
}) {
  // An unknown variant or size falls back rather than rendering an unstyled
  // button, the same way the delete button has always fallen back on its size.
  const look = VARIANTS[variant] || VARIANTS.primary;
  const pad = variant === 'link' ? '' : (SIZES[size] || SIZES.md);
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      className={`${pad} text-xs disabled:opacity-50 ${look} ${className}`.trim()}
    >
      {children}
    </button>
  );
}
