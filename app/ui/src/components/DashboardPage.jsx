// Identity Atlas — Home (the Dashboard).
//
// Get straight into it:
//   - a "!" marker next to the title, only when background work failed, is late
//     or waits — it opens what needs attention (dashboard/AttentionMarker);
//   - one search box over everything (dashboard/HomeSearch);
//   - what is loaded: totals, per system, by kind (dashboard/LoadedData);
//   - where to find out more: docs, website, GitHub, version (dashboard/FindOutMore).
// The Trends tab keeps the growth charts.

import { useState, useCallback, lazy, Suspense } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { useHasPermission } from '@ui/auth/usePermissions';
import AttentionMarker from '@ui/components/dashboard/AttentionMarker';
import HomeSearch from '@ui/components/dashboard/HomeSearch';
import LoadedData from '@ui/components/dashboard/LoadedData';
import FindOutMore from '@ui/components/dashboard/FindOutMore';

// Lazy-load Trends — keeps the dashboard's first paint cheap (chart code +
// data hook are only needed when the user clicks the tab).
const DashboardTrendsTab = lazy(() => import('./DashboardTrendsTab'));

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'trends', label: 'Trends' },
];

function TabStrip({ tab, setTab }) {
  // role="tablist" not <nav> — tabs are an internal control, not site
  // navigation, and a second <nav> trips selectors that scope by `nav`.
  return (
    <div role="tablist" aria-label="Dashboard sections" className="flex gap-1 rounded-full bg-gray-100 p-1 dark:bg-gray-800">
      {TABS.map(t => (
        <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
          className={`rounded-full px-4 py-1.5 text-sm font-medium ${tab === t.key
            ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white'
            : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export default function DashboardPage({ onNavigate, onOpenDetail, onOpenMatrix }) {
  const { authFetch } = useAuth();
  const [tab, setTab] = useState('overview');
  const canSearch = useHasPermission('data.read');

  // A failed stats fetch leaves `error` set and `stats` null — LoadedData tells
  // that apart from a genuinely empty database (no onboarding CTA on an error).
  const { data: stats, loading, error, reload: reloadStats } = useFetch('/api/admin/dashboard-stats', { authFetch });
  // Version is best-effort — its absence never blocks the dashboard.
  const { data: version, reload: reloadVersion } = useFetch('/api/version', { authFetch });
  const reload = useCallback(() => { reloadStats(); reloadVersion(); }, [reloadStats, reloadVersion]);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="flex flex-col gap-6 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Home</h1>
            <TabStrip tab={tab} setTab={setTab} />
          </div>
          <AttentionMarker version={version} onNavigate={onNavigate} />
        </div>

        {tab === 'trends' && (
          <Suspense fallback={<div className="py-12 text-center text-sm text-gray-600 dark:text-gray-400">Loading…</div>}>
            <DashboardTrendsTab />
          </Suspense>
        )}

        {tab === 'overview' && (
          <>
            {canSearch && <HomeSearch onNavigate={onNavigate} onOpenDetail={onOpenDetail} onOpenMatrix={onOpenMatrix} />}
            <LoadedData stats={stats} loading={loading} error={error} reload={reload}
              onNavigate={onNavigate} onShowTrends={() => setTab('trends')} />
            <FindOutMore version={version} />
          </>
        )}
      </div>
    </div>
  );
}
