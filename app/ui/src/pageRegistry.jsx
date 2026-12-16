/* eslint-disable react-refresh/only-export-components --
   This is a route table, not a Fast-Refresh component module: it exports the
   PAGE_ROUTES map + resolvePageRoute helper, and the lazy() consts are internal
   route targets, never re-rendered in place by HMR. */
// Static page-route registry for the app shell.
//
// Maps a hash page-key to a render function that builds its page element from the
// shared render context. This is deliberately a DATA MAP, not the big JSX ternary
// it replaced in App.jsx: v8 does not line-instrument the arms of a JSX ternary,
// so every routing edit (add / rename / reorder a tab) tripped the diff-coverage
// gate on an un-coverable changed line (#669). As instrumented map entries +
// render-function statements, each route IS executed — and therefore covered — by
// a test that resolves its key, and a routing change is a one-line data edit here
// rather than an edit to an un-line-instrumentable JSX arm in App.jsx.
//
// Scope: STATIC pages only. The dynamic detail tabs (#user:, #group:, …) and the
// matrix view stay in App.jsx — they need surrounding app state (the detail-tab
// cache, the matrix filter/wizard wiring) and are the pure-JSX shells v8 can't
// line-instrument regardless of where they live (covered by e2e instead; the
// remaining shell blind spot is tracked separately).

import { lazy } from 'react';

const DashboardPage = lazy(() => import('./components/DashboardPage'));
const SyncLogPage = lazy(() => import('./components/SyncLogPage'));
const UsersPage = lazy(() => import('./components/UsersPage'));
const GroupsPage = lazy(() => import('./components/GroupsPage')); // renders ResourcesPage
const AccessPackagesPage = lazy(() => import('./components/AccessPackagesPage'));
const SystemsPage = lazy(() => import('./components/SystemsPage'));
const RiskScoringPage = lazy(() => import('./components/RiskScoringPage'));
const ContextsPage = lazy(() => import('./components/ContextsPage'));
const IdentitiesPage = lazy(() => import('./components/IdentitiesPage'));
const AdminPage = lazy(() => import('./components/AdminPage'));
const ReportsPage = lazy(() => import('./components/ReportsPage'));
const ReviewsPage = lazy(() => import('./components/reviewCampaigns/ReviewsPage'));

// Each entry is a small component that takes the shared render context as PROPS
// and renders its page; multi-key routes (resources/groups; performance/crawlers/
// admin) share one component so the markup isn't duplicated.
const GroupsRoute = ({ openDetailTab }) => <GroupsPage onOpenDetail={openDetailTab} />;
// Crawlers, Performance and Shared matrices live under Admin as sub-tabs; the
// legacy #crawlers / #performance / #shared-matrices hashes render AdminPage,
// which routes to the matching sub-tab.
const AdminRoute = ({ navigate, forceRefresh, onRiskScoresRefresh, features, version }) => (
  <AdminPage onNavigate={navigate} onRefresh={forceRefresh} onRiskScoresRefresh={onRiskScoresRefresh}
             features={features} version={version} />
);

// Risk scoring is experimental: a #risk-scores link followed while it is off (or
// before /api/features has said it is on) shows a one-line notice, never the page
// — whose endpoints the API refuses while the flag is off anyway.
const RiskScoresRoute = ({ openDetailTab, riskScoresRefreshKey, features }) => (features?.riskScoring === true
  ? <RiskScoringPage key={riskScoresRefreshKey} onOpenDetail={openDetailTab} />
  : <p className="px-2 text-sm text-gray-600 dark:text-gray-400">Risk scoring is not switched on for this installation.</p>);

// Reviews is experimental too (Composition review): the same notice while it is off.
const ReviewsRoute = ({ features }) => (features?.compositionReview === true
  ? <ReviewsPage />
  : <p className="px-2 text-sm text-gray-600 dark:text-gray-400">Reviews are not switched on for this installation.</p>);

// pageKey → component. Two things make dispatch on the user-controlled hash key
// provably safe (CodeQL js/unvalidated-dynamic-method-call):
//   1. a Map lookup can only return an explicitly-added entry — never an
//      inherited Object.prototype member (`constructor`, `toString`, …); and
//   2. App.jsx builds the resolved entry as an element (`createElement(route, ctx)`)
//      rather than calling it (`route(ctx)`), so the user-controlled key never
//      lands in callee position of an invocation.
// The context props: { navigate, openDetailTab, openSavedMatrix, forceRefresh, riskScoresRefreshKey,
// onRiskScoresRefresh, features, version }.
export const PAGE_ROUTES = new Map([
  ['dashboard',       ({ navigate, openDetailTab, openSavedMatrix }) => (
    <DashboardPage onNavigate={navigate} onOpenDetail={openDetailTab} onOpenMatrix={openSavedMatrix} />
  )],
  ['sync-log',        ({ navigate }) => <SyncLogPage navigate={navigate} />],
  ['principals',      ({ openDetailTab }) => <UsersPage onOpenDetail={openDetailTab} />],
  ['resources',       GroupsRoute],
  ['groups',          GroupsRoute],
  ['systems',         () => <SystemsPage />],
  ['access-packages', ({ openDetailTab }) => <AccessPackagesPage onOpenDetail={openDetailTab} />],
  ['risk-scores',     RiskScoresRoute],
  ['identities',      ({ openDetailTab }) => <IdentitiesPage onOpenDetail={openDetailTab} />],
  ['contexts',        ({ navigate, openDetailTab }) => <ContextsPage onOpenDetail={openDetailTab} onNavigate={navigate} />],
  ['reports',         ({ openDetailTab }) => <ReportsPage onOpenDetail={openDetailTab} />],
  ['reviews',         ReviewsRoute],
  ['shared-matrices', AdminRoute],
  ['performance',     AdminRoute],
  ['crawlers',        AdminRoute],
  ['admin',           AdminRoute],
]);

// The route component for a static page key, or null when the key is a detail tab
// / matrix / unknown route (all handled by App.jsx).
export function resolvePageRoute(page) {
  return PAGE_ROUTES.get(page) ?? null;
}
