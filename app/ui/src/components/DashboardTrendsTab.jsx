// Dashboard → Trends tab. Plots daily snapshots written by the
// scheduler (see scheduler.js → captureDashboardSnapshotIfMissing).
//
// The chart series start as a single point on the day the snapshot
// table was introduced and grow over time. No historical backfill.

import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { inputClass } from '@ui/components/ui/inputStyles';
import Notice from '@ui/components/ui/Notice';
import TimeSeriesChart from './TimeSeriesChart';
import { useThemeTokens } from '@ui/contexts/ThemeContext';
import { SERIES_TOKENS } from '@ui/utils/colors';

const RANGE_OPTIONS = [
  { days: 30,  label: '30 days' },
  { days: 90,  label: '90 days' },
  { days: 365, label: '1 year' },
  { days: 730, label: '2 years' },
];

export default function DashboardTrendsTab() {
  const { authFetch } = useAuth();
  const tokens = useThemeTokens();
  const [days, setDays] = useState(90);
  const { data, loading, error } = useFetch(`/api/admin/dashboard-timeseries?days=${days}`, { authFetch });

  const rows = data?.data || [];

  // Derived series. Empty array if no data → the chart renders its empty state.
  const usersSeries        = rows.map(r => ({ date: r.date, value: Number(r.principals)         || 0 }));
  const resourcesSeries    = rows.map(r => ({ date: r.date, value: Number(r.resources)          || 0 }));
  const assignmentsSeries  = rows.map(r => ({ date: r.date, value: Number(r.assignments)        || 0 }));
  const governedSeries     = rows.map(r => ({ date: r.date, value: Number(r.governedAssignments) || 0 }));
  const pctGovernedSeries  = rows.map(r => {
    const total = Number(r.assignments) || 0;
    const gov   = Number(r.governedAssignments) || 0;
    return {
      date: r.date,
      value: total > 0 ? Math.round((gov / total) * 1000) / 10 : 0,  // 1 decimal
    };
  });

  const latest = rows.length ? rows[rows.length - 1] : null;
  const latestPct = latest && Number(latest.assignments) > 0
    ? (Number(latest.governedAssignments) / Number(latest.assignments)) * 100
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xs font-bold text-brand-text uppercase tracking-widest">Trends</h2>
          <p className="text-sm text-text-muted mt-1">
            Daily snapshots. Charts start the day the feature shipped and grow as new days are captured.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="trends-range" className="text-xs text-text-muted">Range</label>
          <select
            id="trends-range"
            value={days}
            onChange={e => setDays(parseInt(e.target.value, 10))}
            className={inputClass('md')}
          >
            {RANGE_OPTIONS.map(o => (
              <option key={o.days} value={o.days}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <Notice variant="danger" size="md">Failed to load: {error.message}</Notice>
      )}

      {/* % Governed — headline chart */}
      <ChartCard padding="p-6">
        <div className="flex items-start justify-between mb-2">
          <div>
            <div className="text-sm font-medium text-text">Governed assignments — % of total</div>
            <div className="text-xs text-text-muted">How much of your access is granted through a Business Role.</div>
          </div>
          {latest && (
            <div className="text-right">
              <div className="text-3xl font-bold text-success tabular-nums">
                {latestPct.toFixed(1)}<span className="text-base font-normal">%</span>
              </div>
              <div className="text-xs text-text-muted">today</div>
            </div>
          )}
        </div>
        {loading ? (
          <div className="text-sm text-text-muted py-12 text-center">Loading…</div>
        ) : (
          <TimeSeriesChart
            data={pctGovernedSeries}
            color={tokens[SERIES_TOKENS.governedShare]}
            yMin={0}
            yMax={100}
            yUnit="%"
            height={240}
          />
        )}
      </ChartCard>

      {/* Counts — 3 small charts side by side */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ChartCard>
          <TimeSeriesChart
            data={usersSeries}
            color={tokens[SERIES_TOKENS.principals]}
            yMin={0}
            height={180}
            title="Users (principals)"
            subtitle={latest ? `${(Number(latest.principals) || 0).toLocaleString()} today` : ''}
          />
        </ChartCard>
        <ChartCard>
          <TimeSeriesChart
            data={resourcesSeries}
            color={tokens[SERIES_TOKENS.resources]}
            yMin={0}
            height={180}
            title="Resources"
            subtitle={latest ? `${(Number(latest.resources) || 0).toLocaleString()} today` : ''}
          />
        </ChartCard>
        <ChartCard>
          <TimeSeriesChart
            data={assignmentsSeries}
            color={tokens[SERIES_TOKENS.assignments]}
            yMin={0}
            height={180}
            title="Assignments"
            subtitle={latest ? `${(Number(latest.assignments) || 0).toLocaleString()} today` : ''}
          />
        </ChartCard>
      </div>

      {/* Governed (raw count) — secondary chart */}
      <ChartCard>
        <TimeSeriesChart
          data={governedSeries}
          color={tokens[SERIES_TOKENS.governedCount]}
          yMin={0}
          height={180}
          title="Governed assignments (raw count)"
          subtitle={latest ? `${(Number(latest.governedAssignments) || 0).toLocaleString()} today` : ''}
        />
      </ChartCard>
    </div>
  );
}

// The panel one chart sits in. Not `Card`: these are the dashboard's wide,
// lifted panels (the rounded-2xl + shadow-lg of the stats panel beside them),
// not the rounded-lg cards of a detail page.
function ChartCard({ padding = 'p-4', children }) {
  return (
    <div className={`bg-surface rounded-2xl ${padding} shadow-lg ring-1 ring-border`}>
      {children}
    </div>
  );
}
