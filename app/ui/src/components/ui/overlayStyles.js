// The dim behind anything that covers the page, declared once.
//
// Black at a fixed alpha is not a surface, a status or a tier — only a
// different strength per theme, because a dark UI needs more dim to separate
// the panel from the page behind it. A per-theme strength is exactly what
// `:root` / `.dark` declares, so it is the `overlay-dim` entry of the
// categorical palette in index.css, carrying its alpha in each theme's value
// (#1906). Change how hard the page dims THERE.
//
// It lived in Modal.jsx, which meant every other thing that covers the page —
// the review drawer and the transcript panel of the context interviews — wrote
// its own, and at its own strength (#1901). One declaration means a modal and a
// drawer dim the page by the same amount.
//
// The sheet's own layout (`z-…`, how its child is placed) belongs to the caller:
// a modal centres its panel, a drawer pins it to one edge.
export const OVERLAY_CLS = 'fixed inset-0 bg-overlay-dim';
