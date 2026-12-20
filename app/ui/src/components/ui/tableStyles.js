// What a data table's cells look like, declared once — the recipe half of
// TableHeader.jsx, which draws the sortable header but takes the table's own
// `<th>` classes as a prop and so cannot own them.
//
// Every list in the app had reinvented this pair: a small-caps muted header row
// over rows of 12px text, each with its own padding and its own `dark:`
// counterpart. The saved-matrix table and the shared-matrices table were two
// such copies that disagreed only by a pixel of padding (#1898).
//
// Layout extras — a column width, `whitespace-nowrap`, `text-right` — are
// appended by the call site, the way `TableHeader`'s `className` already works.

/** The header cell of a data table. Pass it to TableHeader as `className`. */
export const TH_CLS = 'px-3 py-2 text-left text-2xs font-semibold uppercase tracking-wide text-text-muted';

/** A body cell of a data table. */
export const TD_CLS = 'px-3 py-2 align-top text-xs text-text';
