// Identity Atlas — dashboard feature-status row.
//
// The three "how are the higher-level features doing" cards (Risk Scoring,
// Certifications, Crawlers) shown below the main grid once data is loaded.
// Extracted from DashboardPage so the per-feature status/detail branches don't
// inflate that component. Risk Scoring — the only card with a three-way
// status — gets its own small component to keep each unit trivial.

import { formatCompactNumber as formatNumber } from '@ui/utils/formatters';
import { useFeatureFlags } from '@ui/contexts/FeaturesContext';

// The Risk Scoring card shows only while that experimental flag is on (the
// dashboard-stats API drops the risk counts while it is off, too).
export default function FeatureStatusRow({ stats, onNavigate }) {
  const riskOn = useFeatureFlags().riskScoring === true;
  return (
    <div className={`grid grid-cols-1 ${riskOn ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-4 mb-8`}>
      {riskOn && <RiskScoringCard stats={stats} onNavigate={onNavigate} />}
      <FeatureCard
        label="Certifications"
        status={stats.certifications > 0 ? `${formatNumber(stats.certifications)} decisions` : 'None'}
        detail={stats.certifications > 0 ? 'Access reviews imported' : 'No access review data'}
        ok={stats.certifications > 0}
      />
      <FeatureCard
        label="Crawlers"
        status={stats.enabledCrawlers > 0 ? `${stats.enabledCrawlers} configured` : 'None'}
        detail={stats.runningJobs > 0 ? `${stats.runningJobs} job(s) running now` : 'Configure in Admin → Crawlers'}
        ok={stats.enabledCrawlers > 0}
        onClick={() => onNavigate?.('admin')}
      />
    </div>
  );
}

function RiskScoringCard({ stats, onNavigate }) {
  const status = stats.activeClassifiers > 0 ? 'Active' : stats.llmConfigured ? 'Ready' : 'Not configured';
  const detail = stats.riskScores > 0
    ? `${formatNumber(stats.riskScores)} entities scored`
    : stats.llmConfigured ? 'LLM configured, no profile yet' : 'Configure in Admin → Risk Scoring LLM';
  return (
    <FeatureCard
      label="Risk Scoring"
      status={status}
      detail={detail}
      ok={stats.activeClassifiers > 0}
      warn={stats.llmConfigured && stats.activeClassifiers === 0}
      onClick={() => onNavigate?.('admin?sub=risk-scoring')}
    />
  );
}

// ─── FeatureCard ──────────────────────────────────────────────────────
function FeatureCard({ label, status, detail, ok, warn, onClick }) {
  const clickable = typeof onClick === 'function';
  const color = ok ? 'text-brand-text'
              : warn ? 'text-warning'
              : 'text-text-muted';
  // The dot's halo takes its hue from the dot's own text colour (shadow-glow).
  const dot = ok ? 'bg-brand text-brand shadow-glow'
            : warn ? 'bg-warning text-warning shadow-glow'
            : 'bg-border';
  return (
    <div
      onClick={clickable ? onClick : undefined}
      className={`bg-surface rounded-2xl p-5 shadow-sm ring-1 transition-all ${
        ok ? 'ring-brand/30' : 'ring-border'
      } ${clickable ? 'cursor-pointer hover:ring-brand hover:shadow-md hover:-translate-y-0.5' : ''}`}
    >
      <div className="flex items-start gap-3">
        <span className={`inline-block w-2.5 h-2.5 rounded-full mt-1.5 ${dot}`} />
        <div className="flex-1 min-w-0">
          <div className="text-xs uppercase tracking-widest text-text-muted font-semibold">{label}</div>
          <div className={`text-base font-bold mt-1 ${color}`}>{status}</div>
          <div className="text-xs text-text-muted mt-1.5 truncate">{detail}</div>
        </div>
      </div>
    </div>
  );
}
