// A status pill: one small, soft-tinted label per state, built on the status
// tokens so both themes follow index.css (#1893). It replaces the five badge
// recipes that were copied by hand (`bg-green-50 text-green-700
// dark:bg-green-900/20 dark:text-green-300` and its siblings).
//
// A pill whose colour comes from DATA — a tag or category hex — is not this
// component: use `tagPillStyle(hex, useIsDark())` from utils/colors.js, which
// tints an arbitrary colour to clear contrast in the active theme.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

const VARIANTS = {
  neutral: 'bg-surface-raised text-text-muted',
  info: 'bg-info/10 text-info',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
};

const BASE = 'inline-flex items-center rounded px-1.5 py-0.5 text-2xs font-medium';

/**
 * Props:
 *   variant    'neutral' (default) | 'info' | 'success' | 'warning' | 'danger'
 *   children   the label — nothing to say, nothing rendered (no empty pills)
 *   title      optional hover hint
 *   className  LAYOUT only
 *
 * A zero is a value, not an empty label: `<Badge>{0}</Badge>` renders a 0 pill.
 * Only an absent or empty label renders nothing.
 */
export default function Badge({ variant = 'neutral', children, title, className = '' }) {
  if (children === null || children === undefined || children === false || children === '') return null;
  return (
    <span title={title} className={`${BASE} ${VARIANTS[variant] || VARIANTS.neutral} ${className}`}>
      {children}
    </span>
  );
}
