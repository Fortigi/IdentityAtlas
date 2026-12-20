// Authorization workbench — the words for the candidate's impact, and the
// look of the marks only the workbench has. Pure.
//
// A cell itself is the matrix's (MatrixCell; workbench.roles.js maps the
// candidate onto it): covered is the role's colour, a potential gain the
// matrix's provisioning-gap marker, outside the candidate a plain cell. What
// has no matrix equivalent — the analyst's marks: other context, unrelated,
// needs investigation — sits on top as a small corner sign (mark).

import { MARKS } from './workbench.model';

// `mark` is a filled sign: the status token as the fill, with the SURFACE token
// as its text, which is what inverts it per theme (white on the dark light-mode
// token, the dark panel colour on the light dark-mode token). `ring` is the
// outline the cell itself wears. Each impact keeps its own glyph, so two that
// share a token are still told apart without colour (#1902).
export const IMPACT = {
  covered: { glyph: '✓', label: 'Covered — observed, and the candidate would explain it', mark: 'bg-success text-surface', ring: 'ring-2 ring-inset ring-success' },
  gain: { glyph: '+', label: 'Potential gain — not observed, the candidate would add it', mark: 'bg-warning text-surface', ring: 'border border-dashed border-warning bg-warning/10' },
  outside: { glyph: '○', label: 'Outside the candidate — observed, not covered; not a removal', mark: 'bg-text-muted text-surface', ring: 'ring-1 ring-inset ring-border' },
  other: { glyph: 'O', label: 'Other context (marked)', mark: 'bg-info text-surface', ring: 'ring-1 ring-inset ring-info' },
  unrelated: { glyph: 'U', label: 'Unrelated to this investigation (marked)', mark: 'bg-text-muted text-surface', ring: 'ring-1 ring-inset ring-text-muted' },
  investigate: { glyph: '?', label: 'Needs investigation (marked)', mark: 'bg-danger text-surface', ring: 'ring-1 ring-inset ring-danger' },
  held: { glyph: null, label: 'Held by someone who is not a member of the candidate', mark: null, ring: '' },
};

export const MARK_LEGEND = Object.keys(MARKS).map(k => ({ key: k, ...IMPACT[k] }));

