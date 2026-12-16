// The container card every panel sits in: the surface, its border and the
// rounded corner, from the tokens. One optional heading, so a card with a title
// renders the same `<h3>` everywhere and a card without one renders no empty
// heading for a screen reader to announce.

/**
 * Props:
 *   title      optional heading; omitted → no heading element at all
 *   className  layout classes only (width, margin, grid placement)
 */
export default function Card({ title, className = '', children }) {
  return (
    <section className={`bg-surface border border-border rounded-lg p-4 ${className}`.trim()}>
      {title && <h3 className="text-sm font-semibold text-text mb-3">{title}</h3>}
      {children}
    </section>
  );
}
