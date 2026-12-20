import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import Button from '@ui/components/ui/Button';

function formatMs(ms) {
  if (ms == null) return '—';
  if (ms >= 1000) return (ms / 1000).toFixed(2) + 's';
  return ms.toFixed(1) + 'ms';
}

// How slow is slow: four buckets painted from the status tokens, which carry
// their own contrast guarantee on their own tint in both themes (#1903) — it
// was a green/yellow/orange/red palette ramp with a `dark:` counterpart per
// step. The token set has three status hues, so the two middle buckets share
// `warning` and are told apart by the strength of the row's tint (10% vs 20%)
// rather than by a fourth hue.
function durationColor(ms) {
  if (ms < 200) return 'text-success';
  if (ms < 5000) return 'text-warning';
  return 'text-danger';
}

// Every data row carries one of these tints, so the row's secondary text is
// `text-text`, not `text-text-muted`: muted ink only clears 4.5:1 on the plain
// surfaces, and on a 10% status tint it drops to ~4:1.
function durationBg(ms) {
  if (ms < 200) return 'bg-success/10';
  if (ms < 1000) return 'bg-warning/10';
  if (ms < 5000) return 'bg-warning/20';
  return 'bg-danger/10';
}

export default function PerfPage() {
  const { authFetch } = useAuth();
  const [summary, setSummary] = useState(null);
  const [recentData, setRecentData] = useState(null);
  const [slowData, setSlowData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('summary'); // 'summary' | 'recent' | 'slow'
  const [autoRefresh, setAutoRefresh] = useState(false);

  // .then() chain (not await) so the setStates run inside the callbacks rather
  // than synchronously after an await — keeping the mount effect that calls
  // fetchData() clear of react-hooks/set-state-in-effect.
  const fetchData = useCallback(() => {
    return Promise.all([
      authFetch('/api/perf').then(r => r.json()),
      authFetch('/api/perf/recent?n=100').then(r => r.json()),
      authFetch('/api/perf/slow?n=20').then(r => r.json()),
    ])
      .then(([summaryRes, recentRes, slowRes]) => {
        setSummary(summaryRes);
        setRecentData(recentRes);
        setSlowData(slowRes);
      })
      .catch((err) => {
        console.error('Failed to fetch performance metrics:', err);
        setSummary({ enabled: false });
      })
      .finally(() => setLoading(false));
  }, [authFetch]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchData]);

  const handleExport = useCallback(async () => {
    try {
      const res = await authFetch('/api/perf/export');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `identity-atlas-perf-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) { console.error('Failed to export performance data:', err); }
  }, [authFetch]);

  const handleClear = useCallback(async () => {
    await authFetch('/api/perf/clear', { method: 'POST' });
    fetchData();
  }, [authFetch, fetchData]);

  const handleToggle = useCallback(async (target) => {
    await authFetch('/api/perf/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: target }),
    });
    fetchData();
  }, [authFetch, fetchData]);

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-text-muted">Loading performance metrics...</div>;
  }

  if (!summary?.enabled) {
    return (
      <div className="max-w-3xl mx-auto mt-8">
        <div className="bg-warning/10 border border-warning/30 rounded-lg p-6">
          <h2 className="text-warning font-semibold text-lg">Performance Monitoring Disabled</h2>
          <p className="text-warning mt-2 text-sm">
            Performance monitoring captures high-resolution timing on each API request and SQL query,
            stored in a 1000-entry ring buffer. Server-Timing headers appear in browser DevTools.
            Adds minimal overhead — safe to enable in production.
          </p>
          <Button variant="warning" size="lg" onClick={() => handleToggle(true)} className="mt-4">
            Enable Performance Monitoring
          </Button>
          <p className="text-warning mt-3 text-xs">
            Toggling here is runtime-only and resets when the backend restarts.
            Set <code className="px-1 bg-warning/20 rounded">PERF_METRICS_ENABLED=true</code> in your environment for permanent activation.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold text-text">Performance Metrics</h2>
          <p className="text-sm text-text-muted">
            {summary.totalRecorded} requests recorded ({summary.bufferSize} in buffer)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-text-muted">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={e => setAutoRefresh(e.target.checked)}
              className="rounded accent-primary"
            />
            Auto-refresh (5s)
          </label>
          <Button variant="subtle" size="md" onClick={fetchData} className="border border-border">Refresh</Button>
          <Button variant="info" size="md" onClick={handleExport}>Export JSON</Button>
          <Button variant="danger" size="md" onClick={handleClear}>Clear</Button>
          <Button variant="subtle" size="md" onClick={() => handleToggle(false)} className="border border-border"
            title="Disable performance monitoring">Disable</Button>
        </div>
      </div>

      {/* View tabs */}
      <div className="flex gap-1 mb-4 border-b border-border">
        {[
          { key: 'summary', label: 'Endpoint Summary' },
          { key: 'recent', label: 'Recent Requests' },
          { key: 'slow', label: 'Slowest Requests' },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setView(tab.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              view === tab.key
                ? 'border-primary text-info'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      {view === 'summary' && <EndpointSummary endpoints={summary.endpoints} />}
      {view === 'recent' && <RequestList entries={recentData?.data || []} />}
      {view === 'slow' && <RequestList entries={slowData?.data || []} />}

      {/* Tip */}
      <div className="mt-6 bg-canvas border border-border rounded-lg p-4 text-xs text-text-muted">
        <p className="font-medium text-text mb-1">Tips for analysis</p>
        <ul className="list-disc list-inside space-y-1">
          <li>Check browser DevTools &rarr; Network tab &rarr; Timing section for <code className="bg-surface-raised text-text px-1 rounded">Server-Timing</code> breakdown per request</li>
          <li>Use <strong>Export JSON</strong> to download all captured metrics and share them for detailed analysis</li>
          <li>SQL breakdown shows time per individual query &mdash; look for queries taking &gt; 1s</li>
          <li>The P95 column shows the duration that 95% of requests are faster than &mdash; useful for identifying intermittent slowness</li>
        </ul>
      </div>
    </div>
  );
}

function EndpointSummary({ endpoints }) {
  const [expanded, setExpanded] = useState(new Set());

  const toggle = (route) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(route)) next.delete(route);
      else next.add(route);
      return next;
    });
  };

  if (!endpoints?.length) {
    return <p className="text-sm text-text-muted italic">No requests recorded yet. Use the application to generate metrics.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-text-muted bg-canvas border-b border-border">
            <th className="px-3 py-2 font-medium"></th>
            <th className="px-3 py-2 font-medium">Endpoint</th>
            <th className="px-3 py-2 font-medium text-right">Count</th>
            <th className="px-3 py-2 font-medium text-right">Avg</th>
            <th className="px-3 py-2 font-medium text-right">P50</th>
            <th className="px-3 py-2 font-medium text-right">P95</th>
            <th className="px-3 py-2 font-medium text-right">P99</th>
            <th className="px-3 py-2 font-medium text-right">Min</th>
            <th className="px-3 py-2 font-medium text-right">Max</th>
          </tr>
        </thead>
        <tbody>
          {endpoints.map((ep) => {
            const key = `${ep.method} ${ep.route}`;
            const isOpen = expanded.has(key);
            const hasSql = ep.sqlBreakdown?.length > 0;
            return [
              <tr
                key={key}
                className={`border-b border-border cursor-pointer hover:bg-surface-raised ${durationBg(ep.p95)}`}
                onClick={() => hasSql && toggle(key)}
              >
                <td className="px-3 py-2 w-6 text-text text-xs">
                  {hasSql ? (isOpen ? '▼' : '▶') : ''}
                </td>
                <td className="px-3 py-2 font-mono text-xs">
                  <span className="text-text mr-1">{ep.method}</span>
                  <span className="text-text">{ep.route}</span>
                </td>
                <td className="px-3 py-2 text-right text-text">{ep.count}</td>
                <td className={`px-3 py-2 text-right font-medium ${durationColor(ep.avg)}`}>{formatMs(ep.avg)}</td>
                <td className={`px-3 py-2 text-right ${durationColor(ep.p50)}`}>{formatMs(ep.p50)}</td>
                <td className={`px-3 py-2 text-right font-medium ${durationColor(ep.p95)}`}>{formatMs(ep.p95)}</td>
                <td className={`px-3 py-2 text-right ${durationColor(ep.p99)}`}>{formatMs(ep.p99)}</td>
                <td className="px-3 py-2 text-right text-text">{formatMs(ep.min)}</td>
                <td className={`px-3 py-2 text-right ${durationColor(ep.max)}`}>{formatMs(ep.max)}</td>
              </tr>,
              isOpen && ep.sqlBreakdown?.map((sq) => (
                <tr key={`${key}-${sq.label}`} className="border-b border-border bg-info/10">
                  <td className="px-3 py-1.5"></td>
                  <td className="px-3 py-1.5 font-mono text-xs text-info pl-8">
                    SQL: {sq.label}
                  </td>
                  <td className="px-3 py-1.5 text-right text-text text-xs">{sq.count}x</td>
                  <td className={`px-3 py-1.5 text-right text-xs ${durationColor(sq.avg)}`}>{formatMs(sq.avg)}</td>
                  <td className={`px-3 py-1.5 text-right text-xs ${durationColor(sq.p50)}`}>{formatMs(sq.p50)}</td>
                  <td className={`px-3 py-1.5 text-right text-xs font-medium ${durationColor(sq.p95)}`}>{formatMs(sq.p95)}</td>
                  <td className="px-3 py-1.5"></td>
                  <td className="px-3 py-1.5"></td>
                  <td className={`px-3 py-1.5 text-right text-xs ${durationColor(sq.max)}`}>{formatMs(sq.max)}</td>
                </tr>
              )),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

function RequestList({ entries }) {
  const [expanded, setExpanded] = useState(new Set());

  const toggle = (idx) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  if (!entries?.length) {
    return <p className="text-sm text-text italic">No requests recorded yet.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-text bg-canvas border-b border-border">
            <th className="px-3 py-2 font-medium"></th>
            <th className="px-3 py-2 font-medium">Time</th>
            <th className="px-3 py-2 font-medium">Endpoint</th>
            <th className="px-3 py-2 font-medium text-right">Status</th>
            <th className="px-3 py-2 font-medium text-right">Total</th>
            <th className="px-3 py-2 font-medium text-right">SQL</th>
            <th className="px-3 py-2 font-medium text-right">Queries</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, idx) => {
            const isOpen = expanded.has(idx);
            const hasSql = entry.sqlQueries?.length > 0;
            return [
              <tr
                key={idx}
                className={`border-b border-border cursor-pointer hover:bg-surface-raised ${durationBg(entry.totalMs)}`}
                onClick={() => hasSql && toggle(idx)}
              >
                <td className="px-3 py-2 w-6 text-text text-xs">
                  {hasSql ? (isOpen ? '▼' : '▶') : ''}
                </td>
                <td className="px-3 py-2 text-xs text-text whitespace-nowrap">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </td>
                <td className="px-3 py-2 font-mono text-xs">
                  <span className="text-text mr-1">{entry.method}</span>
                  <span className="text-text break-all">{entry.url || entry.route}</span>
                </td>
                <td className="px-3 py-2 text-right">
                  <span className={`text-xs font-medium ${entry.statusCode < 400 ? 'text-success' : 'text-danger'}`}>
                    {entry.statusCode}
                  </span>
                </td>
                <td className={`px-3 py-2 text-right font-medium ${durationColor(entry.totalMs)}`}>
                  {formatMs(entry.totalMs)}
                </td>
                <td className={`px-3 py-2 text-right ${durationColor(entry.sqlTotalMs)}`}>
                  {entry.sqlTotalMs ? formatMs(entry.sqlTotalMs) : '—'}
                </td>
                <td className="px-3 py-2 text-right text-text">
                  {entry.sqlQueryCount || 0}
                </td>
              </tr>,
              isOpen && entry.sqlQueries?.map((sq, sqIdx) => (
                <tr key={`${idx}-${sqIdx}`} className="border-b border-border bg-info/10">
                  <td className="px-3 py-1"></td>
                  <td className="px-3 py-1"></td>
                  <td className="px-3 py-1 font-mono text-xs text-info pl-8">
                    {sq.label}
                    {sq.rows != null && <span className="text-text ml-2">({sq.rows} rows)</span>}
                    {sq.error && <span className="text-danger ml-2">{sq.error}</span>}
                  </td>
                  <td className="px-3 py-1"></td>
                  <td className={`px-3 py-1 text-right text-xs font-medium ${durationColor(sq.ms)}`}>
                    {formatMs(sq.ms)}
                  </td>
                  <td className="px-3 py-1"></td>
                  <td className="px-3 py-1"></td>
                </tr>
              )),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}
