// Pure helpers for the "how does this person have it" card on an Indirect
// matrix cell (AccessRoutesCard + useAccessRoutes). Kept out of the components
// so the parsing, wording and placement are testable on their own.

const NESTED = '__nested__';

/**
 * The resource and principal a cell is about. A cell key is
 * `${rowId}|${subjectId}`; a nested group row's id is synthetic
 * (`${parent}__nested__${child}`, components/matrix/nestedRows.js) and the
 * resource it shows is the last link.
 * @returns {{resourceId: string, principalId: string} | null}
 */
export function routeTargetOf(cellKey) {
  if (typeof cellKey !== 'string') return null;
  const bar = cellKey.lastIndexOf('|');
  if (bar <= 0 || bar === cellKey.length - 1) return null;
  const rowId = cellKey.slice(0, bar);
  const resourceId = rowId.split(NESTED).pop();
  if (!resourceId) return null;
  return { resourceId, principalId: cellKey.slice(bar + 1) };
}

/**
 * The explain handler one matrix cell gets: the handler itself when activating
 * its Indirect badge does something, else nothing — so the badge is a plain
 * swatch instead of a keyboard stop that does nothing (a matrix of identities
 * has no group routes to show, only scope-inherited cells there explain).
 * Without a `canExplain` every cell gets the handler.
 */
export function explainerForCell(cellKey, onExplainInherited, canExplain) {
  if (!onExplainInherited) return undefined;
  if (canExplain && !canExplain(cellKey)) return undefined;
  return onExplainInherited;
}

/** The path the card fetches for a cell's target. */
export function routesUrl({ resourceId, principalId }) {
  return `/api/resources/${encodeURIComponent(resourceId)}/access-routes?principalId=${encodeURIComponent(principalId)}`;
}

/** One line of the card's heading: how many routes there are. */
export function routesHeading(routes) {
  const n = routes?.length || 0;
  if (n === 0) return 'No route found';
  return n === 1 ? 'Via 1 route' : `Via ${n} routes`;
}

/** The short tags a route carries ("governed", "eligible"). */
export function routeTags(route) {
  const tags = [];
  if (route.governed) tags.push('governed');
  if (route.eligible) tags.push('eligible');
  return tags;
}

/**
 * Where to put a card of `size` next to an anchor `rect` inside `viewport`:
 * below-right of the badge, flipped above / to the left when it would run off
 * the screen, and never off the top-left edge.
 */
export function cardPosition(rect, size, viewport, gap = 6) {
  let left = rect.left;
  let top = rect.bottom + gap;
  if (left + size.width > viewport.width) left = Math.max(gap, rect.right - size.width);
  if (top + size.height > viewport.height) top = Math.max(gap, rect.top - gap - size.height);
  return { left: Math.max(gap, left), top: Math.max(gap, top) };
}
