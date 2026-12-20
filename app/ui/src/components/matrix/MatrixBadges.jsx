import { TYPE_COLORS } from '@ui/utils/colors';

// The matrix's badges, in one place for every screen that shows access the
// matrix way (docs/architecture/matrix.md "Badge collapse"): the D / I / E swatch
// for how access is held (TYPE_COLORS), and the "BR" chip for a business role.
// The matrix cell, the matrix legend and the Authorization workbench render
// these, so the signs can never drift apart.

// The BR chip's look; a clickable chip (the matrix row's) adds its hover on top.
// Painted from the `info` token, the same `bg-info/10 text-info` recipe `Badge`
// gives a status pill — the chip is a label, not an action, so it must not reach
// for a palette tier of its own. Exported because the workbench's candidate
// panel renders the same chip (#1897 D2): it is retokenised here, and nothing
// changes at the call sites.
export const BUSINESS_ROLE_CHIP_CLASS =
  'inline-flex px-1 items-center justify-center rounded bg-info/10 text-info border border-info/30 font-medium shrink-0';

/**
 * One membership-type swatch (D / I / E). `single`: the full 16px badge; else the
 * half-width one two types share in a cell. `decorative`: hidden from assistive
 * tech (a legend, or a cell whose button already says it). Indirect becomes
 * clickable when `onExplainInherited` is given, so the analyst can trace it.
 */
export function MembershipBadge({ type, single = true, decorative = false, cellKey, onExplainInherited }) {
  const ind = TYPE_COLORS[type];
  if (!ind) return <span className="text-6xs font-bold text-success">?</span>;

  const clickable = type === 'Indirect' && !!onExplainInherited;
  // An Indirect badge names its cell so the matrix can explain it on hover
  // (components/matrix/useAccessRoutes.js); the hover card replaces a tooltip.
  const explainKey = type === 'Indirect' && cellKey ? cellKey : undefined;
  const sizeClass = single ? 'w-4 h-4 text-4xs leading-4' : 'w-[9px] h-[14px] text-6xs leading-[14px]';
  // The halo that says "this badge answers a click". It is the `surface` token,
  // not a colour of its own: the swatch underneath is a saturated TYPE_COLORS
  // fill and the cell around it may be tinted by a business role, so the ring
  // has to be the page's own surface to read as a gap around the swatch.
  const clickClass = clickable ? 'cursor-pointer ring-1 ring-surface/50 hover:ring-2 hover:ring-surface' : '';

  return (
    <span
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? (e) => { e.stopPropagation(); onExplainInherited(cellKey, e.currentTarget); } : undefined}
      onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onExplainInherited(cellKey, e.currentTarget); } } : undefined}
      aria-label={clickable ? 'Show how this person has this access' : undefined}
      data-explain-key={explainKey}
      aria-hidden={decorative ? 'true' : undefined}
      className={`inline-block rounded-sm text-center font-bold shrink-0 ${sizeClass} ${clickClass}`}
      style={{ backgroundColor: ind.bg, color: ind.text }}
    >
      {ind.letter}
    </span>
  );
}

/** The "BR" chip of a business role ("BR+2" for more than one). Decorative: its context says what it is. */
export function BusinessRoleBadge({ label = 'BR', className = 'text-4xs' }) {
  return <span className={`${BUSINESS_ROLE_CHIP_CLASS} ${className}`} aria-hidden="true">{label}</span>;
}
