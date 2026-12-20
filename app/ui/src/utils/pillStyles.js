// The small toggle pill used for in-tab options on the detail pages (Diff's
// "compare with", Timeline's range, the access graph's toolbar): blue when on,
// light grey when off. One definition so those rows look the same everywhere.
//
// The colours are the `pill-*` entries of the categorical palette in
// `src/index.css` (#1904) — recolour the pill THERE, not here. `text-on-accent`
// is the shared ink of any filled accent, so the label of an active pill is the
// same white as a primary button's.
export function pillClass(active) {
  return `px-2 py-0.5 rounded text-xs font-medium transition-colors ${
    active
      ? 'bg-pill-on text-on-accent dark:bg-pill-on-dark'
      : 'bg-pill-off text-pill-off-ink hover:bg-pill-off-hover dark:bg-pill-off-dark dark:text-pill-off-ink-dark dark:hover:bg-pill-off-hover-dark'
  }`;
}
