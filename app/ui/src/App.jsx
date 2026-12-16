import { useState, useEffect, useReducer, useCallback, useMemo, useRef } from 'react';

// useState-equivalent backed by useReducer (value + functional updates):
// dispatch isn't flagged by react-hooks/set-state-in-effect, so the detail-tab
// and matrix auto-open effects below can dispatch instead of setState.
const setStateReducer = (s, a) => (typeof a === 'function' ? a(s) : a);
import { useMatrix } from './hooks/useMatrix';
import { useRecordMatrixOpened } from '@ui/hooks/useRecordMatrixOpened';
import { useHashPage } from './hooks/useHashPage';
import { useDetailTabs } from './hooks/useDetailTabs';
import { useAuth } from './auth/AuthGate';
import { useCanSeeAdminTab, useHasPermission } from './auth/usePermissions';
import { useTheme } from './hooks/useTheme';
import { useAttributeLabels } from './hooks/useAttributeLabels';
import { ThemeContext } from './contexts/ThemeContext';
import { FeaturesContext } from './contexts/FeaturesContext';
import { computeNavTabs, availableOptionalTabs } from './utils/navTabs';
import ErrorBoundary from './components/ErrorBoundary';
import { resolvePageRoute } from './pageRegistry';
import { isDetailPage, shouldAutoOpenDefault, wizardOpening } from './App.helpers';
import AppHeader from './components/app/AppHeader';
import AppMain from './components/app/AppMain';
import AppFooter from './components/app/AppFooter';
import BackendErrorScreen from './components/app/BackendErrorScreen';
import { savedMatrixLoadArgs } from './components/matrix/shareState';

// The matrix + detail page components are lazy-loaded inside AppMain's regions
// (MatrixArea / DetailRoute); the static page components resolve through
// ./pageRegistry (resolvePageRoute below and the #669 note in that file).

// ─── URL helpers ──────────────────────────────────────────────────

function parseHash() {
  const raw = decodeURIComponent(window.location.hash.replace('#', '') || 'dashboard');
  const qIndex = raw.indexOf('?');
  const page = qIndex >= 0 ? raw.substring(0, qIndex) : raw;
  const params = new URLSearchParams(qIndex >= 0 ? raw.substring(qIndex + 1) : '');
  return { page, params };
}

// Matrix URL state: a single `filter` param holds the wizard filter as
// URL-encoded JSON, plus a `managed` param for the IST/SOLL/Gaps toggle.
// Old `f.*` / `cf` / `limit` params (pre-wizard) are silently ignored — the
// matrix shows its empty state until the user re-applies a filter.
function parseMatrixParams(params) {
  let filter = null;
  if (params.has('filter')) {
    try {
      const parsed = JSON.parse(params.get('filter'));
      if (parsed && typeof parsed === 'object') filter = parsed;
    } catch { /* ignore malformed filter */ }
  }
  const managed = params.get('managed') || 'all';
  return { filter, managed };
}

function buildMatrixHash(state) {
  const params = new URLSearchParams();
  if (state.filter) {
    params.set('filter', JSON.stringify(state.filter));
  }
  if (state.managed && state.managed !== 'all') params.set('managed', state.managed);
  const qs = params.toString();
  return `matrix${qs ? '?' + qs : ''}`;
}

function buildMatrixUrl(state) {
  const hash = buildMatrixHash(state);
  return `${window.location.origin}${window.location.pathname}#${hash}`;
}

export default function App() {
  // Parse initial state from URL (runs once — empty deps intentional)
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const initial = useMemo(() => {
    const { page, params } = parseHash();
    if (page === 'matrix') return parseMatrixParams(params);
    return { filter: null, managed: 'all' };
  }, []);

  // Wizard-driven matrix state: a single filter object + managed-state toggle
  const [matrixFilter, setMatrixFilter] = useReducer(setStateReducer, initial.filter);
  const [managedFilter, setManagedFilter] = useReducer(setStateReducer, initial.managed);
  const [wizardOpen, setWizardOpen] = useReducer(setStateReducer, false);
  // How it opens this time: on which step, and whether as a fresh matrix (#1202).
  const [wizardMode, setWizardMode] = useReducer(setStateReducer, wizardOpening());

  const { data, rollup, counts, accessPackageGroups, managedByPackages, resourceContexts, resourceParents, groupTagMap, loading, refreshing, error, forceRefresh, hasData, defaultFilter, refetchPreChecks } = useMatrix(matrixFilter);
  // "Last opened" on the saved-matrix list: stamped whenever a saved matrix
  // becomes the one on screen, whichever door it came through.
  useRecordMatrixOpened(matrixFilter?.savedFilterId);
  const { account, me, logout, authFetch } = useAuth();
  const [page, navigate] = useHashPage();
  const [moduleVersion, setModuleVersion] = useState(null);
  // Until /api/features answers, an off-by-default (experimental) flag is absent —
  // unknown, so its tabs stay hidden rather than flashing in. Account linking is on
  // by default, so it starts on.
  const [features, setFeatures] = useState({ accountLinking: true });
  const [visibleTabs, setVisibleTabs] = useState(null); // null = loading, [] = loaded
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef(null);
  const [riskScoresRefreshKey, setRiskScoresRefreshKey] = useState(0);
  const { isDark, mode, setTheme } = useTheme();

  // Warm the shared extendedAttributes display-name cache once for the whole app,
  // so every attribute name — detail tables, filter menus, matrix headers and
  // pickers, the xlsx export — reads the same server-resolved string (#872).
  useAttributeLabels();

  // Hide the Admin tab from users with no admin.* permission. Clicking it
  // would 403 on every sub-page anyway — better not to advertise the door
  // than to let them find a locked one. The Auth → Roles & Permissions
  // page inside Admin further self-gates by admin.auth.
  const canSeeAdmin = useCanSeeAdminTab();
  // Reviews (review campaigns) is for whoever may manage them.
  const canSeeReviews = useHasPermission('data.write.review-campaigns');

  const navTabs = useMemo(
    () => computeNavTabs({ features, visibleTabs, canSeeAdmin, canSeeReviews }),
    [features, visibleTabs, canSeeAdmin, canSeeReviews]
  );

  // Available optional tabs (respecting feature flags)
  const optionalTabs = useMemo(() => availableOptionalTabs(features), [features]);

  // The Dashboard page handles the no-data case with its own "Configure a
  // crawler" CTA. In v5 the default landing page is the Dashboard — the old
  // first-visit redirect that jumped to Admin → Crawlers is no longer needed
  // because the Dashboard IS the onboarding surface.

  useEffect(() => {
    fetch('/api/version').then(r => r.json()).then(d => setModuleVersion(d.version)).catch(() => {});
    fetch('/api/features').then(r => r.json()).then(d => setFeatures(d)).catch(() => {});
  }, []);

  // Re-fetch features whenever the user navigates — picks up runtime toggle changes
  // from Admin → Experimental so the feature-gated Risk Scores / Identities
  // tabs appear or disappear without a hard reload.
  useEffect(() => {
    fetch('/api/features').then(r => r.json()).then(d => setFeatures(d)).catch(() => {});
  }, [page]);

  // Load user preferences
  useEffect(() => {
    authFetch('/api/preferences')
      .then(r => r.json())
      .then(d => setVisibleTabs(d.visibleTabs || []))
      .catch(() => setVisibleTabs([]));
  }, [authFetch]);

  const toggleTab = useCallback((tabKey) => {
    setVisibleTabs(prev => {
      const next = prev.includes(tabKey)
        ? prev.filter(k => k !== tabKey)
        : [...prev, tabKey];
      // Save to backend
      authFetch('/api/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibleTabs: next }),
      }).catch(() => {});
      return next;
    });
  }, [authFetch]);

  // Close settings dropdown on outside click
  useEffect(() => {
    if (!settingsOpen) return;
    const handleClick = (e) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target)) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [settingsOpen]);

  // Dynamic detail tabs (#user:id, …) and the data cache their pages fill.
  const { detailTabs, detailCacheRef, onCacheData, openDetailTab, closeDetailTab, replaceDetailTab } = useDetailTabs(page, navigate);

  // When the user lands on the matrix tab without an applied filter:
  //  - If a default filter is seeded (e.g. demo data): auto-apply it, no wizard —
  //    unless it has grown too large to render; then the list shows, saying so (#1859).
  //  - If there IS data but no default filter: do nothing — the empty state is
  //    the "Open a matrix" list (saved matrices + New matrix), not a wizard
  //    thrown open on arrival (#1202).
  //  - If the DB is empty: do nothing (OpenMatrixList shows the "no data" message).
  // We wait until both hasData and defaultFilter have resolved (neither null/undefined
  // as "still loading") before acting. autoOpenFiredRef prevents re-firing after the
  // user closes the wizard or navigates away and back.
  const prevPageRef = useRef(null);
  const autoOpenFiredRef = useRef(false);
  useEffect(() => {
    const freshNav = page === 'matrix' && prevPageRef.current !== 'matrix';
    prevPageRef.current = page;
    if (freshNav) {
      autoOpenFiredRef.current = false;
      // Re-check DB state on every fresh nav — picks up data loaded since mount
      // (e.g. demo import or crawler run completed while on another tab).
      // Return immediately so the auto-open logic only runs once the fresh
      // values land; the version bump resets hasData/defaultFilter to their
      // loading states, which holds the gate until the fetch resolves.
      if (!matrixFilter) { refetchPreChecks(); return; }
    }
    if (page !== 'matrix' || autoOpenFiredRef.current || matrixFilter || wizardOpen) return;
    // Still waiting for hasData or defaultFilter to resolve
    if (hasData === null || defaultFilter === undefined) return;
    if (hasData === false) return; // don't lock out — DB may get data after import
    autoOpenFiredRef.current = true;
    if (shouldAutoOpenDefault(defaultFilter)) {
      // skip wizard, apply saved default — restore its managed-state toggle too
      const { managed: savedManaged, ...f } = defaultFilter.filter || {};
      // Tagged with its id so a twin with identical content (a share made off
      // the default) can't take over its name on the save bar.
      setMatrixFilter({ ...f, savedFilterId: defaultFilter.id });
      if (savedManaged) setManagedFilter(savedManaged);
    }
  }, [page, matrixFilter, wizardOpen, hasData, defaultFilter, refetchPreChecks]);

  // Sync URL when on matrix page (debounced replaceState — no history entry)
  useEffect(() => {
    if (page !== 'matrix') return;
    const timer = setTimeout(() => {
      const newHash = buildMatrixHash({
        filter: matrixFilter,
        managed: managedFilter,
      });
      if (window.location.hash !== '#' + newHash) {
        history.replaceState(null, '', '#' + newHash);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [page, matrixFilter, managedFilter]);

  // Build shareable URL (stable reference for children)
  const shareUrl = useMemo(() => buildMatrixUrl({
    filter: matrixFilter,
    managed: managedFilter,
  }), [matrixFilter, managedFilter]);

  if (error) {
    return <BackendErrorScreen error={error} />;
  }

  // Static (non-detail, non-matrix) page routes resolve through the instrumented
  // pageRegistry map (#669) — a routing edit is a one-line data change there, not
  // an un-line-instrumentable JSX ternary arm.
  const isDetail = isDetailPage(page);
  const staticRoute = isDetail ? null : resolvePageRoute(page);
  const pageCtx = {
    navigate,
    openDetailTab,
    // Open a saved matrix from outside the matrix page (the Home page search):
    // the same load the matrix's own "Open a matrix" list does.
    openSavedMatrix: (row) => {
      const [f, m] = savedMatrixLoadArgs(row);
      setMatrixFilter(f);
      setManagedFilter(m);
      navigate('matrix');
    },
    forceRefresh,
    riskScoresRefreshKey,
    onRiskScoresRefresh: () => setRiskScoresRefreshKey(k => k + 1),
    // Fetched once here (and re-fetched on every navigation, so a runtime toggle
    // is picked up) and handed down, rather than re-fetched per page. /api/features
    // and /api/version sit behind the 30-req/min public rate limiter, so a page
    // that fetched them on its own mount could get a 429 and silently render as
    // though a feature were off — which is exactly how the Add-Crawler picker
    // started dropping experimental types under load.
    features,
    version: moduleVersion,
  };

  const detailRouteProps = { page, detailCacheRef, onCacheData, openDetailTab, closeDetailTab, replaceDetailTab };
  const matrixProps = {
    rollup, data, matrixFilter, counts, managedFilter, setManagedFilter,
    shareUrl, refreshing, onOpenDetail: openDetailTab, setMatrixFilter,
    accessPackageGroups, managedByPackages, resourceContexts, resourceParents, groupTagMap, hasData,
    wizardOpen,
    wizardMode,
    onAdjustFilter: (options) => { setWizardMode(wizardOpening(options)); setWizardOpen(true); },
    onWizardApply: (f, m) => { setMatrixFilter(f); if (m) setManagedFilter(m); setWizardOpen(false); },
    onWizardClose: () => setWizardOpen(false),
  };

  return (
    <ThemeContext.Provider value={{ isDark, mode }}>
    <FeaturesContext.Provider value={features}>
    <ErrorBoundary>
    <div className="flex-1 min-h-0 flex flex-col bg-gray-50 dark:bg-gray-900">
      {/* Skip link — first focusable element, visible only when focused */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[100] focus:rounded focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <AppHeader
        isDark={isDark}
        settingsRef={settingsRef}
        account={account}
        me={me}
        settingsOpen={settingsOpen}
        onToggleSettings={() => setSettingsOpen(prev => !prev)}
        onCloseSettings={() => setSettingsOpen(false)}
        mode={mode}
        setTheme={setTheme}
        optionalTabs={optionalTabs}
        visibleTabs={visibleTabs}
        toggleTab={toggleTab}
        logout={logout}
        navTabs={navTabs}
        detailTabs={detailTabs}
        page={page}
        navigate={navigate}
        closeDetailTab={closeDetailTab}
      />

      <AppMain
        isDetail={isDetail}
        detailRouteProps={detailRouteProps}
        staticRoute={staticRoute}
        pageCtx={pageCtx}
        loading={loading}
        matrixProps={matrixProps}
      />

      <AppFooter moduleVersion={moduleVersion} navigate={navigate} />
    </div>
    </ErrorBoundary>
    </FeaturesContext.Provider>
    </ThemeContext.Provider>
  );
}
