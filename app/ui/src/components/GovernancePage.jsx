import { useState, useCallback } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import { useAuth } from '@ui/auth/AuthGate';
import { formatDate } from '@ui/utils/formatters';
import { CollapsibleSection } from './DetailSection';
import { TH_CLS } from './ui/tableStyles';

function formatNum(n) {
  if (n == null) return '0';
  return Number(n).toLocaleString();
}

// ─── Stat card ─────────────────────────────────────────────
// One tone per compliance bucket: the tile's tint and the colour its number is
// drawn in. The tones are the status tokens, so "overdue" here is the same red
// as every other danger state in the app.
const TILE_TONES = {
  neutral: { box: 'bg-surface-raised border-border', value: 'text-text' },
  info:    { box: 'bg-info/10 border-info/30',       value: 'text-info' },
  success: { box: 'bg-success/10 border-success/30', value: 'text-success' },
  warning: { box: 'bg-warning/10 border-warning/30', value: 'text-warning' },
  danger:  { box: 'bg-danger/10 border-danger/30',   value: 'text-danger' },
};

function StatCard({ label, value, sub, tone = 'neutral', onClick }) {
  const { box, value: valueClass } = TILE_TONES[tone] || TILE_TONES.neutral;
  const clickable = !!onClick;
  return (
    <div
      className={`rounded-lg border p-4 ${box} ${clickable ? 'cursor-pointer hover:ring-2 hover:ring-offset-1 hover:ring-focus-ring transition-shadow' : ''}`}
      onClick={onClick}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      <div className="text-xs font-medium text-text-muted uppercase tracking-wide">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${valueClass}`}>{value}</div>
      {sub && <div className="text-xs text-text-muted mt-1">{sub}</div>}
      {clickable && <div className="text-3xs text-text-muted mt-1">Click to view details</div>}
    </div>
  );
}

// ─── Compliance status badge ───────────────────────────────
const STATUS_STYLES = {
  Overdue:        'bg-danger/10 text-danger',
  'Reviewed Late':'bg-warning/10 text-warning',
  'In Progress':  'bg-info/10 text-info',
  Compliant:      'bg-success/10 text-success',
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
function ClickableStatCard({ label, count, sub, activeTone, filter, onTileClick }) {
  const clickable = count > 0;
  return (
    <StatCard
      label={label}
      value={formatNum(count)}
      sub={sub}
      tone={clickable ? activeTone : 'success'}
      onClick={clickable ? () => onTileClick(filter) : undefined}
    />
  );
}

// ─── Stat card row ─────────────────────────────────────────
function StatCards({ summary, compliantPct, onTileClick }) {
  const { totalAPs, compliant, overdue, reviewedLate, inProgress } = summary;
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-4">
      <StatCard label="Business Roles" value={formatNum(totalAPs)} sub="with periodic reviews" tone="neutral" />
      <ClickableStatCard label="Compliant" count={compliant} sub={`${compliantPct}% on time`}
        activeTone="success" filter="compliant" onTileClick={onTileClick} />
      <ClickableStatCard label="Overdue" count={overdue} sub="deadline passed, not reviewed"
        activeTone="danger" filter="overdue" onTileClick={onTileClick} />
      <ClickableStatCard label="Reviewed Late" count={reviewedLate} sub="completed after deadline"
        activeTone="warning" filter="reviewed-late" onTileClick={onTileClick} />
      <ClickableStatCard label="In Progress" count={inProgress} sub="deadline not yet passed"
        activeTone="info" filter="in-progress" onTileClick={onTileClick} />
    </div>
  );
}

// ─── Stacked compliance bar ────────────────────────────────
// One bucket of the stacked bar: its fill and the label under it. The fill is a
// soft tint of the bucket's status token (a block of colour, per the Style
// Guide's saturation rule), and the legend dot reads from the same entry — a bar
// segment and its legend swatch cannot drift apart.
const COMPLIANCE_BUCKETS = [
  { key: 'compliant',    label: 'Compliant',     fill: 'bg-success/40' },
  { key: 'overdue',      label: 'Overdue',       fill: 'bg-danger/40' },
  { key: 'reviewedLate', label: 'Reviewed Late', fill: 'bg-warning/40' },
  { key: 'inProgress',   label: 'In Progress',   fill: 'bg-info/40' },
];

function ComplianceBar({ summary }) {
  const { totalAPs } = summary;
  if (totalAPs <= 0) return null;
  return (
    <div>
      <div className="flex rounded-full h-4 overflow-hidden bg-surface-raised">
        {COMPLIANCE_BUCKETS.map(b => (
          <div
            key={b.key}
            className={b.fill}
            style={{ width: `${((summary[b.key] || 0) / totalAPs * 100)}%` }}
            title={`${summary[b.key] || 0} ${b.label.toLowerCase()}`}
          />
        ))}
      </div>
      <div className="flex gap-4 text-xs text-text-muted mt-1">
        {COMPLIANCE_BUCKETS.map(b => (
          <span key={b.key} className="flex items-center gap-1">
            <span className={`w-2 h-2 rounded-full inline-block ${b.fill}`} />{b.label}
          </span>
        ))}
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
    return <div className="flex items-center justify-center h-64 text-text-muted">Loading certification data...</div>;
  }
  if (error) {
    return (
      <div className="bg-danger/10 border border-danger/30 rounded-lg p-6">
        <h2 className="text-danger font-semibold">Error loading certification data</h2>
        <p className="text-danger mt-1 text-sm">{error.message}</p>
      </div>
    );
  }
  if (!summary) return null;

  const { totalAPs, compliant } = summary;
  const compliantPct = totalAPs > 0 ? Math.round((compliant / totalAPs) * 1000) / 10 : 0;

  return (
    <div>
      <div className="mb-6">
        <h2 className="text-xl font-semibold text-text">Certification Compliance</h2>
        <p className="text-sm text-text-muted mt-1">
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
  if (drilldown.loading) return <div className="text-sm text-text-muted animate-pulse">Loading...</div>;
  if (!drilldown.data || drilldown.data.length === 0) return <p className="text-sm text-text-muted italic">No business roles found</p>;

  const rows = drilldown.data;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-surface-raised border-b border-border">
            <th scope="col" className={TH_CLS}>Business Role</th>
            <th scope="col" className={TH_CLS}>Status</th>
            <th scope="col" className={TH_CLS}>Review Deadline</th>
            <th scope="col" className={`${TH_CLS} text-right`}>Days Overdue</th>
            <th scope="col" className={`${TH_CLS} text-right`}>Decisions</th>
            <th scope="col" className={`${TH_CLS} text-right`}>Not Reviewed</th>
            <th scope="col" className={TH_CLS}>Last Reviewed By</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.accessPackageId} className={`border-b border-border ${
              r.complianceStatus === 'Overdue' ? 'hover:bg-danger/10' :
              r.complianceStatus === 'Reviewed Late' ? 'hover:bg-warning/10' :
              'hover:bg-surface-raised'
            }`}>
              <td className="px-3 py-2">
                <div className="text-text font-medium">{r.accessPackageName}</div>
                {r.catalogName && <div className="text-xs text-text-muted">{r.catalogName}</div>}
              </td>
              <td className="px-3 py-2">
                <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${STATUS_STYLES[r.complianceStatus] || 'bg-surface-raised text-text-muted'}`}>
                  {r.complianceStatus}
                </span>
              </td>
              <td className="px-3 py-2 text-text-muted text-xs whitespace-nowrap">{formatDate(r.deadline)}</td>
              <td className="px-3 py-2 text-right">
                {r.daysOverdue > 0 ? (
                  <span className="text-danger font-semibold">{r.daysOverdue}d</span>
                ) : (
                  <span className="text-text-muted">{'—'}</span>
                )}
              </td>
              <td className="px-3 py-2 text-right text-text">{r.totalDecisions}</td>
              <td className="px-3 py-2 text-right">
                {r.notReviewed > 0
                  ? <span className="text-danger font-medium">{r.notReviewed}</span>
                  : <span className="text-text-muted">0</span>
                }
              </td>
              <td className="px-3 py-2 text-text-muted text-xs">{r.lastReviewedBy || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
