// @ts-check
//
// The screens the design-token proof covers, and — per criterion — the element
// it measures on each one or the reason that screen is exempt (#1906).
//
// Why a committed registry rather than a list inside the spec: #1882's goal is
// that a style change is one file, and a one-off proof of that expires the
// moment someone adds a screen. `src/__tests__/tokenProof.screens.guard.test.js`
// asserts this file classifies EVERY key of `src/pageRegistry.jsx` (plus the two
// D9 members App.jsx owns), so a new page fails CI until it is either covered
// here or exempted with a reason a reviewer can read. That is what turns the
// proof into a standing guarantee.
//
// The covered set is **D9**, pinned by the requestor: Dashboard (Overview),
// Matrix, Users list, one entity detail page, Contexts, Reports and
// Admin → Crawlers, each in light and dark, on the demo dataset. Every other
// `PAGE_ROUTES` key is exempt with its reason.
//
// Not a `*.spec.js`, so Playwright's testMatch never collects it as a suite.

/**
 * @typedef {string | { exempt: string }} Measured
 *   A CSS/Playwright selector for the element to measure, or the reason this
 *   screen has no such element. An exemption is REPORTED by the spec (and
 *   printed in its output), never silently skipped.
 *
 * @typedef {object} Screen
 * @property {string} label        what a reader calls this screen
 * @property {boolean} d9          whether it is in the pinned D9 set
 * @property {string} [hash]       the hash route that opens it (D9 only)
 * @property {string} [ready]      a selector that is present once it has rendered
 * @property {'firstRow'} [openBy] how a D9 member that has no hash of its own is
 *                                 reached — `firstRow` clicks the first row of
 *                                 the screen named by `from`, so no dataset id
 *                                 is ever hard-coded
 * @property {string} [from]       the screen key `openBy` starts from
 * @property {Measured} [primary]  the primary button (AC1)
 * @property {Measured} [surface]  the page surface (AC2)
 * @property {Measured} [body]     body text, set at the base type step (AC3)
 * @property {Measured} [table]    a table whose header TableHeader renders (AC4)
 * @property {string} [exempt]     set INSTEAD of the four, for a screen outside D9
 */

/**
 * The primary button of the app is `components/ui/Button.jsx`'s default
 * variant, which paints `bg-primary`; selecting on that class rather than on a
 * label keeps the proof from breaking every time a button is renamed.
 */
const PRIMARY = '#main-content button.bg-primary';
/** A panel painted with the `surface` token (never `surface-raised`, a different token). */
const SURFACE = '#main-content .bg-surface';
/** Text set at the base step of the type scale — what `--type-base` moves. */
const BODY = '#main-content .text-base';
/** A sortable header rendered by components/ui/TableHeader.jsx. */
const TABLE_HEADER = '#main-content th[data-ui="table-header"]';

/** @type {Record<string, Screen>} */
export const SCREENS = {
  // ── The D9 set ────────────────────────────────────────────────────────────
  dashboard: {
    label: 'Dashboard (Overview)',
    d9: true,
    hash: 'dashboard',
    ready: 'role=tablist[name="Dashboard sections"]',
    // The dashboard's only default-variant Button is the "Configure a crawler"
    // onboarding call to action, which is shown exactly when the database is
    // EMPTY — so on the demo dataset the screen genuinely has none.
    primary: { exempt: 'no primary button on a populated dashboard (its only one is the empty-state CTA)' },
    surface: SURFACE,
    body: BODY,
    table: { exempt: 'the dashboard shows stat cards and charts, no table' },
  },
  matrix: {
    label: 'Matrix',
    d9: true,
    hash: 'matrix',
    primary: PRIMARY,
    surface: SURFACE,
    body: { exempt: 'the grid is drawn at the dense type steps (3xs–6xs) and its chrome at sm; nothing sits at the base step' },
    table: { exempt: 'the matrix grid draws its own rotated headers, not sortable TableHeader columns' },
  },
  principals: {
    label: 'Users list',
    d9: true,
    hash: 'principals',
    ready: 'table',
    // Its default-variant Buttons are the error Retry and the selection bar's
    // Compare, neither of which is on screen for a loaded, unselected list.
    primary: { exempt: 'the list page has no primary action of its own (its toolbar is filter and action variants)' },
    surface: { exempt: 'the list sits directly on the page canvas; it draws no surface panel' },
    body: { exempt: 'the list is set at the sm and xs steps throughout' },
    table: TABLE_HEADER,
  },
  'user-detail': {
    label: 'User detail',
    d9: true,
    // D4: opened by clicking the first row of the Users list, so the proof
    // never depends on a demo-data id.
    openBy: 'firstRow',
    from: 'principals',
    primary: { exempt: 'the detail page offers no primary action on its Attributes tab' },
    surface: SURFACE,
    body: { exempt: 'the attributes table and its sections are set at the sm and xs steps' },
    table: { exempt: 'the attributes table is a static two-column list, not a sortable one' },
  },
  contexts: {
    label: 'Contexts',
    d9: true,
    hash: 'contexts',
    primary: { exempt: 'the contexts tree offers its actions as ghost and dashed variants; its primary buttons live in modals' },
    surface: SURFACE,
    body: { exempt: 'the tree and its panels are set at the sm and xs steps' },
    table: { exempt: 'the tree is a list, not a table' },
  },
  reports: {
    label: 'Reports',
    d9: true,
    hash: 'reports',
    primary: PRIMARY,
    surface: SURFACE,
    body: BODY,
    table: { exempt: 'a report renders its own result table, which is not a sortable TableHeader one' },
  },
  crawlers: {
    label: 'Admin → Crawlers',
    d9: true,
    hash: 'crawlers',
    primary: PRIMARY,
    surface: SURFACE,
    body: { exempt: 'the crawler cards and the job table are set at the sm, xs and lg steps' },
    table: { exempt: 'the Recent Jobs table is not sortable, so it draws plain header cells' },
  },

  // ── Everything else PAGE_ROUTES holds ─────────────────────────────────────
  // Classified, not covered: the guard below only requires a reason.
  'sync-log': { label: 'Sync log', d9: false, exempt: 'not in the pinned D9 set' },
  resources: { label: 'Resources list', d9: false, exempt: 'not in the pinned D9 set; same EntityListPage scaffold the Users list covers' },
  groups: { label: 'Groups list', d9: false, exempt: 'alias of resources' },
  systems: { label: 'Systems', d9: false, exempt: 'not in the pinned D9 set' },
  'access-packages': { label: 'Role portfolios', d9: false, exempt: 'not in the pinned D9 set' },
  identities: { label: 'Identities', d9: false, exempt: 'not in the pinned D9 set; same EntityListPage scaffold the Users list covers' },
  'risk-scores': { label: 'Risk scores', d9: false, exempt: 'flag-gated (riskScoring); outside the pinned D9 set, and the flag stays off in CI' },
  reviews: { label: 'Reviews', d9: false, exempt: 'flag-gated (compositionReview); outside the pinned D9 set, and the flag stays off in CI' },
  'shared-matrices': { label: 'Shared matrices', d9: false, exempt: 'alias of admin' },
  performance: { label: 'Performance', d9: false, exempt: 'alias of admin' },
  admin: { label: 'Admin', d9: false, exempt: 'alias of admin; the crawlers key carries the D9 locators' },
};

/** The keys App.jsx owns rather than pageRegistry.jsx, which D9 still names. */
export const DYNAMIC_KEYS = ['matrix', 'user-detail'];

/** The four criteria a screen is classified for, and the AC each one answers. */
export const CRITERIA = /** @type {const} */ ([
  { key: 'primary', label: 'primary button', ac: 'AC1' },
  { key: 'surface', label: 'page surface', ac: 'AC2' },
  { key: 'body', label: 'body text', ac: 'AC3' },
  { key: 'table', label: 'table header', ac: 'AC4' },
]);

/** The D9 screens, in the order the proof walks them. */
export const d9Screens = () => Object.entries(SCREENS).filter(([, s]) => s.d9);

/** Whether a screen's entry for one criterion is an exemption. */
export const isExempt = (measured) => typeof measured === 'object' && measured !== null;

/** The selector for one criterion, or null when the screen is exempt from it. */
export const selectorFor = (screen, criterion) => {
  const measured = screen[criterion];
  return isExempt(measured) ? null : /** @type {string} */ (measured);
};
