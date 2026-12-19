// A chip: one selected thing, boxed, with its own controls inside it.
//
// Not a `Badge`. A badge STATES something — a status, a count — and holds text
// only; a chip stands for a thing the user picked and can still act on, so it
// carries a border (it reads as an object, not as a tint) and lays its children
// out in a row with a gap, because a ✕, a checkbox or a small select sits next
// to the label inside it. The matrix's context-filter chips (#1898) are the
// pattern: context name, a "+sub" checkbox, an "as role" select and a remove ×,
// all inside one box.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

const SIZES = {
  sm: 'gap-1 px-1.5 py-0.5 text-2xs',
  md: 'gap-1 px-2 py-1 text-xs',
};

const BASE = 'inline-flex items-center rounded border border-border bg-surface-raised text-text';

/**
 * Props:
 *   size       'sm' (default) — a chip in a dense bar | 'md' — a chip that is a
 *              row of its own. An unknown size falls back to 'sm'.
 *   title      optional hover hint (usually the full, untruncated value)
 *   children   the chip's content
 *   className  LAYOUT only
 */
export default function Chip({ size = 'sm', title, children, className = '' }) {
  return (
    <span title={title} className={`${BASE} ${SIZES[size] || SIZES.sm}${className ? ` ${className}` : ''}`}>
      {children}
    </span>
  );
}
