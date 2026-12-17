// The design-token proof's contract — declared once, read by both halves of it.
//
// Two things live here because the proof and its guard must agree on them exactly:
//
//   1. TOKEN_SOURCE_VARS — the CSS custom properties the token layer defines per
//      theme (`:root` / `.dark`) in src/index.css. The proof flips THESE, not the
//      Tailwind `@theme inline` names: with `inline`, a utility carries the value
//      rather than a `var()` reference, so overriding `--color-primary` would
//      change nothing. Overriding the source variable the theme entry points at
//      changes every utility built from it.
//   2. TOKEN_PROOF_SCREENS — per screen, which token-bearing element each
//      criterion reads, or why that screen is exempt from it.
//
// Nothing here may be duplicated into the spec: design-token-proof.spec.js reads
// it, and src/__tests__/tokenProof.screens.guard.test.js asserts that every page
// the app can route to is classified and that index.css's token names still match
// TOKEN_SOURCE_VARS. Adding a page therefore fails CI until it is covered or
// exempted with a reason — that is what keeps the proof from decaying into a
// one-off check.
//
// See docs/architecture/design-tokens.md → "The proof".

/**
 * The per-theme source variables src/index.css must declare. The `@theme inline`
 * entries (`--color-primary`, …) are built FROM these.
 */
export const TOKEN_SOURCE_VARS = {
  primary: '--ia-color-primary',
  surface: '--ia-color-surface',
  fontSizeBase: '--ia-font-size-base',
};

/**
 * Values that cannot occur in the real palette, so a passing assertion can't be a
 * coincidence: no shipped colour is `#010203`, and no shipped base size is 17.5px.
 */
export const SENTINELS = {
  primaryInput: '#010203',
  primaryComputed: 'rgb(1, 2, 3)',
  surfaceInput: '#030201',
  surfaceComputed: 'rgb(3, 2, 1)',
  fontSizeInput: '17.5px',
  fontSizePx: 17.5,
};

/**
 * The marker `components/ui/TableHeader.jsx` puts on every header cell it renders.
 * A table header without it is not going through the shared component, so editing
 * that one file would NOT change it — which is the failure AC4 exists to catch.
 */
export const TABLE_HEADER_MARKER = 'data-ia-table-header';

/** The style properties a single table-header renderer must give every header. */
export const TABLE_HEADER_STYLE_PROPS = [
  'backgroundColor', 'color', 'fontSize', 'fontWeight', 'textTransform', 'letterSpacing',
];

/**
 * The app-shell element that paints the page surface: the one wrapping <main>.
 * Addressed structurally rather than by class so a token rename can't break it.
 */
export const SURFACE_SELECTOR = '#main-content';

/**
 * D9 surfaces that live in App.jsx rather than in PAGE_ROUTES (pageRegistry.jsx
 * is static pages only — the matrix view and the dynamic detail tabs stay there).
 */
export const DYNAMIC_SCREEN_KEYS = ['matrix', 'user-detail'];

/**
 * Every screen the app can route to, classified per criterion.
 *
 * Entry shape — either a screen-level `exempt` reason, or:
 *   hash          hash route to open it (omit when `open` navigates instead)
 *   open          named navigation step for a screen with no direct hash route
 *   label         what to call it in test titles
 *   bodyText      selector for text that must follow the base-font-size token
 *   primaryButton { name } accessible name of the primary action button,
 *                 optionally { reveal } to make it appear — or { exempt }
 *   table         { selector } of a table whose header must come from
 *                 TableHeader — or { exempt }
 *
 * The pinned D9 set (issue #1906): Dashboard, Matrix, Users list, one entity
 * detail page, Contexts, Reports, Admin → Crawlers — each in light and dark.
 */
export const TOKEN_PROOF_SCREENS = {
  // ── The pinned D9 set ───────────────────────────────────────────────────────
  'dashboard': {
    label: 'Dashboard',
    hash: 'dashboard',
    bodyText: '#main-content :is(h3, p):visible',
    primaryButton: { exempt: 'Overview is read-only tiles — it has no primary action button' },
    table: { exempt: 'the Overview tiles are cards and counts, not a table' },
  },
  'matrix': {
    label: 'Matrix',
    hash: 'matrix',
    bodyText: '#main-content :is(h2, p, span):visible',
    // With a matrix on screen the primary action is "Adjust"; with none it is
    // "New matrix" on the Open-a-matrix list. Either proves the same token.
    primaryButton: { name: /^(New matrix|Adjust matrix)$/ },
    table: { selector: '#main-content table', optional: true },
  },
  'principals': {
    label: 'Principals (Users)',
    hash: 'principals',
    bodyText: '#main-content :is(td, p, h2):visible',
    primaryButton: { name: 'Assign Tag', reveal: 'select-first-row' },
    table: { selector: '#main-content table' },
  },
  'user-detail': {
    label: 'User detail',
    // No hard-coded demo id: open the first row of the Users list (#1906 D4).
    open: 'first-user-from-principals',
    bodyText: '#main-content :is(td, dd, p, h2):visible',
    primaryButton: { exempt: 'a detail page presents data — its actions are tabs and links, not a primary button' },
    table: { selector: '#main-content table', optional: true },
  },
  'contexts': {
    label: 'Contexts',
    hash: 'contexts',
    bodyText: '#main-content :is(h2, h3, p, span, button):visible',
    primaryButton: { exempt: 'context actions live in per-tree menus and modals, not in an always-visible primary button' },
    table: { selector: '#main-content table', optional: true },
  },
  'reports': {
    label: 'Reports',
    hash: 'reports',
    bodyText: '#main-content :is(p, h3):visible',
    primaryButton: { exempt: 'its only primary action, "New report", sits behind the opt-in customReports feature, which the e2e deployment leaves off' },
    table: { selector: '#main-content table', optional: true },
  },
  'crawlers': {
    label: 'Admin → Crawlers',
    hash: 'crawlers',
    bodyText: '#main-content :is(p, h2, h3):visible',
    primaryButton: { name: 'Add Crawler' },
    table: { selector: '#main-content table', optional: true },
  },

  // ── Classified, not checked ────────────────────────────────────────────────
  // Every remaining PAGE_ROUTES key carries a reason, so a new page is a CI
  // failure until someone decides which of these two lists it belongs in.
  'sync-log': { exempt: 'outside the pinned D9 set' },
  'resources': { exempt: 'outside the pinned D9 set — the Users list covers the shared list-page scaffold' },
  'groups': { exempt: 'alias of resources, which is outside the pinned D9 set' },
  'systems': { exempt: 'outside the pinned D9 set' },
  'access-packages': { exempt: 'outside the pinned D9 set' },
  'identities': { exempt: 'outside the pinned D9 set' },
  'risk-scores': { exempt: 'flag-gated (riskScoring); outside the pinned D9 set' },
  'reviews': { exempt: 'flag-gated (compositionReview); outside the pinned D9 set' },
  'admin': { exempt: 'alias of admin — the crawlers entry carries the D9 locators for this screen' },
  'performance': { exempt: 'alias of admin — the crawlers entry carries the D9 locators for this screen' },
  'shared-matrices': { exempt: 'alias of admin — the crawlers entry carries the D9 locators for this screen' },
};

/** The screens the proof actually asserts on (everything not screen-level exempt). */
export const D9_SCREEN_KEYS = Object.keys(TOKEN_PROOF_SCREENS)
  .filter(key => !TOKEN_PROOF_SCREENS[key].exempt);

/** Registry keys the guard expects: every routable page plus the dynamic D9 surfaces. */
export function expectedScreenKeys(routeKeys) {
  return [...new Set([...routeKeys, ...DYNAMIC_SCREEN_KEYS])].sort();
}

const isReason = (value) => typeof value === 'string' && value.trim().length > 0;

/** Problems with one criterion: it names a locator, or says why it doesn't. */
function criterionProblems(key, name, criterion, locatorField) {
  if (criterion === undefined) {
    return [`${key}.${name}: missing — give it a ${locatorField} or an exempt reason`];
  }
  if (isReason(criterion.exempt)) return [];
  if (criterion[locatorField]) return [];
  return [`${key}.${name}: neither a ${locatorField} nor a non-empty exempt reason`];
}

/** Problems with one covered (non-exempt) screen. */
function coveredScreenProblems(key, entry) {
  const problems = [];
  if (!entry.hash && !entry.open) problems.push(`${key}: needs a hash route or a named open step`);
  if (!isReason(entry.bodyText)) problems.push(`${key}: needs a bodyText locator for the base-font-size check`);
  problems.push(...criterionProblems(key, 'primaryButton', entry.primaryButton, 'name'));
  problems.push(...criterionProblems(key, 'table', entry.table, 'selector'));
  return problems;
}

/**
 * Every way the registry can disagree with the app, as human-readable problems.
 * Empty array = the registry classifies exactly the pages that exist, and every
 * entry either names what to assert on or says why it is exempt.
 */
export function validateScreenRegistry(registry, routeKeys) {
  const expected = new Set(expectedScreenKeys(routeKeys));
  const actual = new Set(Object.keys(registry));
  const problems = [];
  for (const key of expected) {
    if (!actual.has(key)) problems.push(`${key}: routable but missing from the registry — add locators or an exempt reason`);
  }
  for (const key of actual) {
    if (!expected.has(key)) problems.push(`${key}: in the registry but not a routable page — remove it`);
  }
  for (const [key, entry] of Object.entries(registry)) {
    if (entry.exempt !== undefined) {
      if (!isReason(entry.exempt)) problems.push(`${key}: exempt without a reason`);
      continue;
    }
    problems.push(...coveredScreenProblems(key, entry));
  }
  return problems.sort();
}
