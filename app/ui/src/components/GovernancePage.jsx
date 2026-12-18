import { useState, useCallback } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import { useAuth } from '@ui/auth/AuthGate';
import { formatDate } from '@ui/utils/formatters';

function formatNum(n) {
  if (n == null) return '0';
  return Number(n).toLocaleString();
}

// ─── Stat card ─────────────────────────────────────────────
function StatCard({ label, value, sub, color = 'gray', onClick }) {
  const colorMap = {
    gray:   'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700',
    blue:   'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-700',
    green:  'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-700',
    red:    'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-700',
    yellow: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-700',
    orange: 'bg-orange-50 dark:bg-orange-900/20 border-orange-200 dark:border-orange-700',
  };
  const textMap = {
    gray:   'text-gray-900 dark:text-white',
    blue:   'text-blue-900 dark:text-blue-200',
    green:  'text-green-900 dark:text-green-200',
    red:    'text-red-900 dark:text-red-200',
    yellow: 'text-yellow-900 dark:text-yellow-200',
    orange: 'text-orange-900 dark:text-orange-200',
  };
  const clickable = !!onClick;
  return (
    <div
      className={`rounded-lg border p-4 ${colorMap[color] || colorMap.gray} ${clickable ? 'cursor-pointer hover:ring-2 hover:ring-offset-1 hover:ring-blue-300 transition-shadow' : ''}`}
      onClick={onClick}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${textMap[color] || textMap.gray}`}>{value}</div>
      {sub && <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{sub}</div>}
      {clickable && <div className="text-[10px] text-gray-600 dark:text-gray-500 mt-1">Click to view details</div>}
    </div>
  );
}

// ─── Collapsible section ───────────────────────────────────
function CollapsibleSection({ title, count, children, open: controlledOpen, onToggle }) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const handleToggle = onToggle || (() => setInternalOpen(o => !o));
  return (
    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg mt-6">
      <button
        onClick={handleToggle}
        className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-300 p-5 pb-4 w-full text-left hover:text-gray-900 dark:hover:text-white"
      >
        <span className="text-xs">{isOpen ? '▼' : '▶'}</span>
        {title}
        {count != null && <span className="text-xs font-normal text-gray-600 dark:text-gray-500">({count})</span>}
      </button>
      {isOpen && <div className="px-5 pb-5">{children}</div>}
    </div>
  );
}

// ─── Compliance status badge ───────────────────────────────
const STATUS_STYLES = {
  Overdue:        'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300',
  'Reviewed Late':'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-300',
  'In Progress':  'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300',
  Compliant:      'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300',
};

// Drill-down section titles keyed by the compliance-bucket filter.
const FILTER_LABELS = {
  overdue: 'Overdue Business Roles',
  'reviewed-late': 'Reviewed Late',
  compliant: 'Compliant Business Roles',
  'in-progress': 'Reviews In Progress',
};

// A stat tile that becomes a drill-down button once its bucket is non-empty; an
// empty bucket stays green and inert (matching the "0 = nothing to review" look).
function ClickableStatCard({ label, count, sub, activeColor, filter, onTileClick }) {
  const clickable = count > 0;
  return (
    <StatCard
      label={label}
      value={formatNum(count)}
      sub={sub}
      color={clickable ? activeColor : 'green'}
      onClick={clickable ? () => onTileClick(filter) : undefined}
    />
  );
}

// ─── Stat card row ─────────────────────────────────────────
function StatCards({ summary, compliantPct, onTileClick }) {
  const { totalAPs, compliant, overdue, reviewedLate, inProgress } = summary;
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-4">
      <StatCard label="Business Roles" value={formatNum(totalAPs)} sub="with periodic reviews" color="gray" />
      <ClickableStatCard label="Compliant" count={compliant} sub={`${compliantPct}% on time`}
        activeColor="green" filter="compliant" onTileClick={onTileClick} />
      <ClickableStatCard label="Overdue" count={overdue} sub="deadline passed, not reviewed"
        activeColor="red" filter="overdue" onTileClick={onTileClick} />
      <ClickableStatCard label="Reviewed Late" count={reviewedLate} sub="completed after deadline"
        activeColor="orange" filter="reviewed-late" onTileClick={onTileClick} />
      <ClickableStatCard label="In Progress" count={inProgress} sub="deadline not yet passed"
        activeColor="blue" filter="in-progress" onTileClick={onTileClick} />
    </div>
  );
}

// ─── Stacked compliance bar ────────────────────────────────
function ComplianceBar({ summary }) {
  const { totalAPs, compliant, overdue, reviewedLate, inProgress } = summary;
  if (totalAPs <= 0) return null;
  return (
    <div>
      <div className="flex rounded-full h-4 overflow-hidden bg-gray-100 dark:bg-gray-700">
        <div className="bg-green-300" style={{ width: `${(compliant / totalAPs * 100)}%` }} title={`${compliant} compliant`} />
        <div className="bg-red-300" style={{ width: `${(overdue / totalAPs * 100)}%` }} title={`${overdue} overdue`} />
        <div className="bg-orange-300" style={{ width: `${(reviewedLate / totalAPs * 100)}%` }} title={`${reviewedLate} reviewed late`} />
        <div className="bg-blue-300" style={{ width: `${(inProgress / totalAPs * 100)}%` }} title={`${inProgress} in progress`} />
      </div>
      <div className="flex gap-4 text-xs text-gray-500 dark:text-gray-400 mt-1">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-300 inline-block" />Compliant</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-300 inline-block" />Overdue</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-300 inline-block" />Reviewed Late</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-300 inline-block" />In Progress</span>
      </div>
    </div>
  );
}

// ─── Drill-down section wrapper ────────────────────────────
function DrilldownSection({ drilldown, open, onToggle }) {
  if (!drilldown) return null;
  return (
    <CollapsibleSection
      title={FILTER_LABELS[drilldown.filter] || 'Business Roles'}
      count={drilldown.data?.length}
      open={open}
      onToggle={onToggle}
    >
      <DrilldownTable data={drilldown} />
    </CollapsibleSection>
  );
}

// ═══════════════════════════════════════════════════════════
// Main component
// ═══════════════════════════════════════════════════════════
export default function GovernancePage() {
  const { authFetch } = useAuth();
  const { data: summary, loading, error } = useFetch('/api/governance/summary', { authFetch });

  const [drilldown, setDrilldown] = useState(null);
  const [drilldownOpen, setDrilldownOpen] = useState(false);

  const handleTileClick = useCallback((filter) => {
    setDrilldown({ filter, data: null, loading: true });
    setDrilldownOpen(true);
    authFetch(`/api/governance/review-compliance?filter=${encodeURIComponent(filter)}`)
      .then(r => r.json())
      .then(data => setDrilldown(prev => ({ ...prev, data, loading: false })))
      .catch(() => setDrilldown(prev => ({ ...prev, data: [], loading: false })));
  }, [authFetch]);

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-gray-500 dark:text-gray-400">Loading certification data...</div>;
  }
  if (error) {
    return (
      <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-700 rounded-lg p-6">
        <h2 className="text-red-800 dark:text-red-300 font-semibold">Error loading certification data</h2>
        <p className="text-red-600 dark:text-red-400 mt-1 text-sm">{error.message}</p>
      </div>
    );
  }
  if (!summary) return null;

  const { totalAPs, compliant } = summary;
  const compliantPct = totalAPs > 0 ? Math.round((compliant / totalAPs) * 1000) / 10 : 0;

  return (
    <div>
      <div className="mb-6">
        <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Certification Compliance</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          Per business role: is the latest periodic review completed on time?
        </p>
      </div>

      <StatCards summary={summary} compliantPct={compliantPct} onTileClick={handleTileClick} />

      <ComplianceBar summary={summary} />

      <DrilldownSection
        drilldown={drilldown}
        open={drilldownOpen}
        onToggle={() => setDrilldownOpen(o => !o)}
      />
    </div>
  );
}

// ─── Drill-down table ────────────────────────────────────────

function DrilldownTable({ data: drilldown }) {
  if (drilldown.loading) return <div className="text-sm text-gray-600 dark:text-gray-500 animate-pulse">Loading...</div>;
  if (!drilldown.data || drilldown.data.length === 0) return <p className="text-sm text-gray-600 dark:text-gray-500 italic">No business roles found</p>;

  const rows = drilldown.data;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700 border-b border-gray-200 dark:border-gray-600">
            <th className="px-3 py-2 font-medium">Business Role</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Review Deadline</th>
            <th className="px-3 py-2 font-medium text-right">Days Overdue</th>
            <th className="px-3 py-2 font-medium text-right">Decisions</th>
            <th className="px-3 py-2 font-medium text-right">Not Reviewed</th>
            <th className="px-3 py-2 font-medium">Last Reviewed By</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.accessPackageId} className={`border-b border-gray-50 dark:border-gray-700 ${
              r.complianceStatus === 'Overdue' ? 'hover:bg-red-50 dark:hover:bg-red-900/20' :
              r.complianceStatus === 'Reviewed Late' ? 'hover:bg-orange-50 dark:hover:bg-orange-900/20' :
              'hover:bg-gray-50 dark:hover:bg-gray-700/50'
            }`}>
              <td className="px-3 py-2">
                <div className="text-gray-900 dark:text-white font-medium">{r.accessPackageName}</div>
                {r.catalogName && <div className="text-xs text-gray-600 dark:text-gray-500">{r.catalogName}</div>}
              </td>
              <td className="px-3 py-2">
                <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${STATUS_STYLES[r.complianceStatus] || 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'}`}>
                  {r.complianceStatus}
                </span>
              </td>
              <td className="px-3 py-2 text-gray-500 dark:text-gray-400 text-xs whitespace-nowrap">{formatDate(r.deadline)}</td>
              <td className="px-3 py-2 text-right">
                {r.daysOverdue > 0 ? (
                  <span className="text-red-600 dark:text-red-400 font-semibold">{r.daysOverdue}d</span>
                ) : (
                  <span className="text-gray-600 dark:text-gray-500">{'—'}</span>
                )}
              </td>
              <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300">{r.totalDecisions}</td>
              <td className="px-3 py-2 text-right">
                {r.notReviewed > 0
                  ? <span className="text-red-600 dark:text-red-400 font-medium">{r.notReviewed}</span>
                  : <span className="text-gray-600 dark:text-gray-500">0</span>
                }
              </td>
              <td className="px-3 py-2 text-gray-600 dark:text-gray-400 text-xs">{r.lastReviewedBy || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
