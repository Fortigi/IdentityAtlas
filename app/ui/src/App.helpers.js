// Pure helpers extracted from App.jsx so the app shell stays a thin composition
// layer and the URL / detail-tab logic can be unit-tested in isolation.

// Hash prefixes that address a dynamic detail tab (#user:id, #group:id, …)
// rather than a static page route.
export const DETAIL_PREFIXES = [
  'user', 'group', 'resource', 'access-package',
  'department', 'context', 'identity', 'run', 'report', 'report-builder', 'context-builder',
  // The Adjust tree screen of one tree; its id is the tree's key.
  'adjust-tree',
  // The authorization workbench of one organizational unit; its id is the unit's id.
  'workbench',
  // Two or three users side by side; its id is their ids joined with commas.
  'compare',
];

// True when a hash page-key addresses a detail tab.
export function isDetailPage(page) {
  return DETAIL_PREFIXES.some(prefix => page.startsWith(prefix + ':'));
}

// Split a detail hash "type:id" into its parts (the first colon separates the
// two; ids may themselves contain colons). Returns null for non-detail pages.
export function parseDetailRoute(page) {
  if (!isDetailPage(page)) return null;
  const sepIdx = page.indexOf(':');
  return { type: page.substring(0, sepIdx), id: page.substring(sepIdx + 1) };
}

// Hash prefix that opens a shared matrix (#1166). The address rides in the URL
// FRAGMENT, which browsers never send to a server, so it can't land in a proxy
// or access log the way a query parameter would.
export const SHARED_PREFIX = 'shared:';

// The URL a share recipient opens. `address` is the share's id for links minted
// since #1202 — which is what makes a link copyable again later — or a legacy
// `fgs_…` token; the resolve endpoint accepts both, and neither is a credential
// on its own (the recipient signs in, and only named people are let through).
export function buildShareUrl(address) {
  return `${window.location.origin}${window.location.pathname}#${SHARED_PREFIX}${address}`;
}

// The share address in a "#shared:<address>" hash, or null for any other route.
// Whitespace-only or empty addresses are treated as "not a share route" so the
// normal app shell still renders rather than a broken shared view.
export function parseSharedRoute(page) {
  if (typeof page !== 'string' || !page.startsWith(SHARED_PREFIX)) return null;
  const token = page.slice(SHARED_PREFIX.length).trim();
  return token || null;
}

// The display name embedded in a detail page's cached payload, across the
// several shapes the detail pages emit. Used to relabel a tab that was opened
// by direct URL (which only had the UUID as a placeholder).
export function pickDisplayName(partialData) {
  return (
    partialData?.identity?.displayName ||          // identity detail
    partialData?.core?.attributes?.displayName ||  // group / resource
    partialData?.core?.displayName ||              // user detail
    partialData?.attributes?.displayName ||        // direct attributes
    partialData?.displayName ||                    // flat shape
    null
  );
}

// Fallback page to land on when the active detail tab is closed and it carried
// no explicit returnPage.
const CLOSE_FALLBACK = {
  run: 'contexts',
  report: 'reports',
  'report-builder': 'reports',
  department: 'contexts',
  context: 'contexts',
  'context-builder': 'contexts',
  'adjust-tree': 'contexts',
  workbench: 'contexts',
  identity: 'identities',
  resource: 'resources',
  compare: 'principals',
};
export function closeFallbackPage(type) {
  return CLOSE_FALLBACK[type] || 'matrix';
}

// Badge-background classes for a detail tab's type glyph, from the `tab-*`
// entries of the categorical palette in index.css (#1906). Each is one
// theme-aware token — the palette re-points it under `.dark` — so a tab needs
// no `dark:` twin here; recolour a tab glyph THERE, not in this map.
const DETAIL_TAB_ICON_BG = {
  user: 'bg-tab-account-soft text-tab-account-ink',
  resource: 'bg-tab-resource-soft text-tab-resource-ink',
  group: 'bg-tab-resource-soft text-tab-resource-ink',
  department: 'bg-tab-department-soft text-tab-department-ink',
  context: 'bg-tab-context-soft text-tab-context-ink',
  'context-builder': 'bg-tab-context-soft text-tab-context-ink',
  'adjust-tree': 'bg-tab-context-soft text-tab-context-ink',
  workbench: 'bg-tab-workbench-soft text-tab-workbench-ink',
  report: 'bg-tab-report-soft text-tab-report-ink',
  'report-builder': 'bg-tab-report-soft text-tab-report-ink',
  compare: 'bg-tab-account-soft text-tab-account-ink',
};
const DETAIL_TAB_ICON_BG_DEFAULT = 'bg-tab-other-soft text-tab-other-ink';
export function detailTabIconBg(type) {
  return DETAIL_TAB_ICON_BG[type] || DETAIL_TAB_ICON_BG_DEFAULT;
}

// How the matrix wizard opens (#1202): on which step, and whether as a fresh,
// empty matrix instead of the one on screen. Anything else passed in — such as
// the click event of an onClick wired straight to the opener — opens it the
// usual way: the matrix on screen, first step.
export function wizardOpening(options) {
  return {
    step: typeof options?.step === 'string' ? options.step : null,
    fresh: options?.fresh === true,
  };
}

// Whether the Matrix tab may open the org default on arrival. Not when its last
// check found it too large to render (the API decides that, #1859): the tab
// shows the "Open a matrix" list instead, which says why, so the user is never
// stuck behind a matrix the browser cannot draw.
export function shouldAutoOpenDefault(defaultFilter) {
  return Boolean(defaultFilter) && defaultFilter.health?.tooLargeToOpen !== true;
}

// Update the open detail tabs from a detail page's freshly loaded payload
// (onCacheData): a tab opened by URL gets its real name in place of the id it
// was labelled with, and a context tab learns its template (`category`), so
// the tab can show the template's icon. Matched by id only — some routes use
// different type keys (#group: opens ResourceDetailPage, which reports
// type 'resource'). Returns the same array when nothing changes.
export function relabelDetailTabs(tabs, id, partialData) {
  const displayName = pickDisplayName(partialData);
  const category = partialData?.attributes?.contextCategory;
  let changed = false;
  const next = tabs.map(t => {
    if (t.id !== id) return t;
    const patch = {};
    if (displayName && t.displayName === id) patch.displayName = displayName;
    if (t.type === 'context' && category && t.category !== category) patch.category = category;
    if (Object.keys(patch).length === 0) return t;
    changed = true;
    return { ...t, ...patch };
  });
  return changed ? next : tabs;
}

// Give an open detail tab a new id in place — the Compare tab, when a user is
// added or removed. The tab keeps its place and where it returns to; its label
// becomes the new id until the page reports a name (relabelDetailTabs). When a
// tab with the new id is already open, the old one is dropped instead.
export function replaceTabId(tabs, type, oldId, newId) {
  if (tabs.some(t => t.type === type && t.id === newId)) {
    return tabs.filter(t => !(t.type === type && t.id === oldId));
  }
  return tabs.map(t => (t.type === type && t.id === oldId ? { ...t, id: newId, displayName: newId } : t));
}

// The standalone page of a context, seen by someone who cannot edit contexts:
// the business view, which the app shows without its navigation (the page's
// breadcrumb is the way around). An analyst keeps the nav.
export function isScopedContextPage(page, canWriteContexts) {
  return !canWriteContexts && typeof page === 'string' && page.startsWith('context:');
}
