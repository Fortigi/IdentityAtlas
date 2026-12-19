// The container card every panel sits in: the surface, its border and the
// rounded corner, from the slice-1 tokens (#1893) — the recipe that was
// `bg-white border border-gray-200 dark:bg-gray-800 dark:border-gray-700` in
// every file that drew a panel.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

const BASE = 'bg-surface border border-border rounded-lg';

// The card's own padding is a step rather than a `className` extra, for the
// same reason a button's is (buttonStyles.js): two competing `p-…` utilities on
// one element resolve by stylesheet order, not by the order they are written.
// `lg` is the wide card the contexts and context-owner pages draw (#1901) —
// their panels sit directly on the page rather than inside a section, so they
// carry more air than a card in a column; `none` is a card whose children own
// the padding, because the card clips a table or a list to its corners.
const PADDINGS = {
  none: '',
  md: 'p-4',
  lg: 'p-6',
};

/**
 * Props:
 *   title      optional heading — given, it renders an <h3>; left out, the card
 *              has no heading element at all (a card inside a titled section
 *              must not add a second one)
 *   padding    'md' (default) | 'lg' | 'none'. An unknown value falls back to
 *              'md' rather than leaving the card without padding.
 *   ariaLabel  the accessible name when the card is a landmark of its own and
 *              carries no visible heading
 *   id         an anchor target, for a card a link scrolls to
 *   testId     a `data-testid`, for a card a test has to find as a whole
 *   children   the card's content
 *   className  LAYOUT only
 */
export default function Card({ title, padding = 'md', ariaLabel, id, testId, children, className = '' }) {
  const padded = PADDINGS[padding] ?? PADDINGS.md;
  return (
    <section id={id} aria-label={ariaLabel} data-testid={testId} className={`${BASE} ${padded} ${className}`}>
      {title && <h3 className="text-sm font-semibold text-text mb-2">{title}</h3>}
      {children}
    </section>
  );
}
