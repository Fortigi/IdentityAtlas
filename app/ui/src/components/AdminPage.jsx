import { useState, useEffect, Suspense, createElement } from 'react';

import { useAuth } from '@ui/auth/AuthGate';

import { ADMIN_TABS, adminTabPage, visibleAdminTabs, shouldLeaveTab, leaveTarget } from './admin/adminTabs';

function AdminSubTabs({ activeTab, onTabChange, tabs }) {
  return (
    // One row that scrolls sideways when the tabs outgrow the page (15 of them
    // do at 1280px), rather than squeezing labels onto two or three lines. A
    // scroll container clips anything outside it, so the active underline is
    // drawn inside each button against the strip's own bottom border instead
    // of overlapping the border below it (-mb-px).
    <div className="mb-4">
      <nav className="flex gap-1 overflow-x-auto border-b border-border" data-testid="admin-subtabs">
        {tabs.map(tab => (
          <button
            key={tab.key}
            onClick={() => onTabChange(tab.key)}
            className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-primary text-info'
                : 'border-transparent text-text-muted hover:text-text hover:border-border'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export default function AdminPage({ onNavigate, onRefresh, onRiskScoresRefresh, features, version }) {
  // Persist active sub-tab in URL hash like #admin?sub=crawlers so deep links work.
  // Also handles the legacy #crawlers / #performance / #shared-matrices hashes by
  // mapping them to the corresponding sub-tab (Shared matrices moved in here from
  // the top navigation, #1166 — links that were already sent must keep working).
  const getInitialTab = () => {
    const hash = window.location.hash.replace('#', '');
    const page = hash.split('?')[0];
    if (page === 'crawlers') return 'crawlers';
    if (page === 'performance') return 'performance';
    if (page === 'shared-matrices') return 'shares';
    // Parse query parameters properly using URLSearchParams (consistent with App.jsx parseHash())
    const qIndex = hash.indexOf('?');
    const params = new URLSearchParams(qIndex >= 0 ? hash.substring(qIndex + 1) : '');
    const sub = params.get('sub');
    return sub && ADMIN_TABS.some(t => t.key === sub) ? sub : 'crawlers';
  };
  const [activeTab, setActiveTab] = useState(getInitialTab);

  // hasWildcard + permissions come from AuthContext (populated by AuthGateProvider
  // after sign-in via /api/auth-me). Sub-tab visibility is permission-driven only:
  // the Authentication tab hosts Roles & Permissions, so it must stay reachable
  // for admins on every platform. Platform-specific guidance (the Docker CLI
  // walkthrough) is hidden inside AuthSettingsPage, not by dropping the whole tab.
  const { hasWildcard, permissions } = useAuth();
  const visibleTabs = visibleAdminTabs(permissions, hasWildcard, ADMIN_TABS, features);

  // If the user was on a now-hidden tab, bounce them to the first visible one.
  // Done during render — setting to a guaranteed-visible tab converges on the
  // next render, so it doesn't trip react-hooks/set-state-in-effect. A tab whose
  // feature flag hasn't been reported yet is waited on, not bounced from.
  if (shouldLeaveTab(activeTab, visibleTabs, features)) {
    setActiveTab(leaveTarget(activeTab, visibleTabs));
  }

  useEffect(() => {
    // Update the hash when the user changes sub-tab so reloads land in the same place.
    // Also rewrite legacy #crawlers / #performance to #admin?sub=...
    const hash = window.location.hash.replace('#', '');
    const page = hash.split('?')[0];
    const isLegacy = page === 'crawlers' || page === 'performance' || page === 'shared-matrices';
    const newHash = `#admin?sub=${activeTab}`;
    if (isLegacy || !window.location.hash.includes(`sub=${activeTab}`)) {
      window.history.replaceState(null, '', newHash);
    }
  }, [activeTab]);

  // Listen for hash changes (e.g. clicking version link from footer) and update activeTab
  useEffect(() => {
    const handleHashChange = () => {
      setActiveTab(getInitialTab());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []); // Only register once on mount - React bails out if state value unchanged

  const currentTab = visibleTabs.find(t => t.key === activeTab) || visibleTabs[0];

  // Nothing renders for a tab the user cannot see — including one whose feature
  // flag has not been reported yet (it is waited on above, not shown meanwhile).
  const shown = visibleTabs.some(t => t.key === activeTab) ? activeTab : null;
  // One render path for every sub-tab: the page comes from the feature's own UI
  // half (components/admin/features/<key>.js), so this component carries no
  // per-tab component or prop map. A lazy() page suspends; an eager one mounts
  // straight through the same Suspense without a fallback flash.
  const TabPage = shown ? adminTabPage(shown) : null;
  // features/version come from App.jsx, which already fetches them once and
  // re-fetches on navigation. Sub-tabs must not fetch them again: both endpoints
  // are behind the public 30-req/min rate limiter, and a 429 would read as
  // "feature off" — silently hiding an experimental crawler type from an admin.
  // Every page gets the same context and ignores what it does not need.
  const pageContext = { onNavigate, onRefresh, onRiskScoresRefresh, features, version };

  return (
    <div>
      <div className="flex items-center justify-between mb-3 px-2">
        <div>
          <h2 className="text-lg font-semibold text-text">Admin</h2>
          <p className="text-sm text-text-muted mt-0.5">{currentTab.description}</p>
        </div>
      </div>

      <AdminSubTabs activeTab={activeTab} onTabChange={setActiveTab} tabs={visibleTabs} />

      <div className="space-y-4 px-2">
        {TabPage && (
          <Suspense fallback={<div className="text-sm text-text-muted p-6">Loading…</div>}>
            {createElement(TabPage, pageContext)}
          </Suspense>
        )}
      </div>
    </div>
  );
}
