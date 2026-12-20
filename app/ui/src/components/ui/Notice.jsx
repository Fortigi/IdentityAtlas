// An inline note: one short message in a soft tint of the status token that
// matches what it is saying. The pattern every dialog was reproducing by hand —
// "this matrix is shared with 4 people, so saving reaches them", "too large to
// load", "could not load shared matrices" — each with its own border/background
// pair and its own `dark:` counterpart (#1898).
//
// `ErrorBox` is this component in the danger token, kept as its own name
// because "the failure under a form" is a role, not a colour.
//
// Nothing to say, nothing rendered — so a caller can pass its state straight in
// without guarding the empty case itself.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

const VARIANTS = {
  info: 'text-info bg-info/10 border-info/30',
  success: 'text-success bg-success/10 border-success/30',
  warning: 'text-warning bg-warning/10 border-warning/30',
  danger: 'text-danger bg-danger/10 border-danger/30',
};

// Both sizes carry their own text step, padding and corner, so a caller never
// overrides one through `className` (two competing `text-…` utilities on one
// element resolve by stylesheet order, not by the order they are written).
const SIZES = {
  sm: 'text-xs px-2 py-1 rounded',
  md: 'text-sm px-3 py-2 rounded-lg',
};

const BASE = 'border';

/**
 * Props:
 *   variant    'info' (default) | 'success' | 'warning' | 'danger'
 *   size       'sm' (default) — a note inside a dialog | 'md' — a note above a
 *              page's content
 *   role       'status' / 'alert' when the note appears in reaction to
 *              something the user just did, so it is announced
 *   children   the message — nothing to say, nothing rendered
 *   className  LAYOUT only
 */
export default function Notice({ variant = 'info', size = 'sm', role, children, className = '' }) {
  if (children === null || children === undefined || children === false || children === '') return null;
  return (
    <p role={role} className={`${BASE} ${SIZES[size] || SIZES.sm} ${VARIANTS[variant] || VARIANTS.info}${className ? ` ${className}` : ''}`}>
      {children}
    </p>
  );
}
