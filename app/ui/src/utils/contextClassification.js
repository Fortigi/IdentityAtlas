// What the UI knows about a context type, read from the SAME registry the API
// reads: tools/crawlers/shared/classifications/context-types.json (#1889).
// Teaching Identity Atlas a new context type — its template, its wording, its
// icon and with it its page — is one entry there, never an edit here.
//
// This module holds no list: it only reshapes the registry into the three
// lookups the Contexts screens need. What deliberately stays in code:
//   - the Tailwind class per template (utils/contextStyles.js) — Tailwind
//     cannot emit a class name built at run time, so the recipes are literal
//     maps keyed by the registry's categories, with a completeness test;
//   - the SVG path per icon name (components/contexts/ContextTemplateIcon.jsx),
//     likewise a literal map with a completeness test;
//   - "Other", the neutral default for a type the registry does not place.

import registry from '@crawlers/shared/classifications/context-types.json';

/** The templates, in the order a picker offers them in (declaration order). */
export const CLASSIFICATION_CATEGORIES = Object.freeze(registry.categories.map(c => Object.freeze({ ...c })));

/** The templates, in the order a tree groups their roots in. */
export const CLASSIFICATION_CATEGORY_ORDER = Object.freeze(
  [...registry.categories].sort((a, b) => a.order - b.order).map(c => c.key),
);

/** One template's registry entry, or undefined for anything else (including "Other"). */
export function classificationCategory(key) {
  return CLASSIFICATION_CATEGORIES.find(c => c.key === key);
}

/**
 * The lookup key for a stored contextType: case, spaces, dashes and underscores
 * ignored, so MANAGERHIERARCHY, cost_center and ManagerHierarchy all find their
 * entry. Built on a null-prototype map below, so a code that normalizes to an
 * inherited name ("Constructor", "toString") finds nothing instead of a
 * function — the bug `key in CONTEXT_TYPE_LABELS` used to have.
 */
export function normalizeContextTypeKey(contextType) {
  return String(contextType).toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** normalized contextType → the wording to show. '' is a real answer: say nothing. */
export const CONTEXT_TYPE_LABELS = Object.freeze(Object.entries(registry.types).reduce((acc, [value, entry]) => {
  if (entry.label !== undefined) acc[normalizeContextTypeKey(value)] = entry.label;
  return acc;
}, Object.create(null)));
