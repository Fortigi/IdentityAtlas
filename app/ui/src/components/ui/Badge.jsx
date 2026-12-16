// The one status pill. Five meanings (`variant`), each painted from the status
// tokens, so "warning" looks the same wherever it is said and both themes
// follow from index.css.
//
// For a pill whose colour comes from DATA (a tag or category hex), this is the
// wrong component — use `tagPillStyle(hex, useIsDark())` from utils/colors.js,
// which tints an arbitrary colour to clear contrast.

const VARIANTS = {
  neutral: 'bg-surface-raised text-text-muted',
  info: 'bg-info/10 text-info',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
};

/**
 * Props:
 *   variant    'neutral' (default) | 'info' | 'success' | 'warning' | 'danger'
 *   title      hover tooltip
 *   className  layout classes only — never colour
 */
export default function Badge({ variant = 'neutral', title, className = '', children }) {
  // Nothing to say, no pill: an empty badge is a coloured smudge with no
  // meaning, and lists reach for one whenever a value is missing.
  if (!children) return null;
  const look = VARIANTS[variant] || VARIANTS.neutral;
  return (
    <span title={title} className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${look} ${className}`.trim()}>
      {children}
    </span>
  );
}
