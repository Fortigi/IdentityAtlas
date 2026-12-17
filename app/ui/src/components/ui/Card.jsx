// The container card every panel sits in: the surface, its border and the
// rounded corner, from the slice-1 tokens (#1893) — the recipe that was
// `bg-white border border-gray-200 dark:bg-gray-800 dark:border-gray-700` in
// every file that drew a panel.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

const BASE = 'bg-surface border border-border rounded-lg p-4';

/**
 * Props:
 *   title      optional heading — given, it renders an <h3>; left out, the card
 *              has no heading element at all (a card inside a titled section
 *              must not add a second one)
 *   children   the card's content
 *   className  LAYOUT only
 */
export default function Card({ title, children, className = '' }) {
  return (
    <section className={`${BASE} ${className}`}>
      {title && <h3 className="text-sm font-semibold text-text mb-2">{title}</h3>}
      {children}
    </section>
  );
}
