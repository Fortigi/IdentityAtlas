import { useState, useEffect, lazy, Suspense } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { MetaBadge, JsonViewer, Section, NotConfigured } from './adminUi';
import { RiskProfileIcon, ClassifiersIcon } from './adminIcons';
import { fmt } from './adminFormat';
const RiskProfileWizard = lazy(() => import('../RiskProfileWizard'));
function RiskProfileSection() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const { authFetch } = useAuth();

  useEffect(() => {
    authFetch('/api/admin/risk-profile')
      .then(r => r.json())
      .then(setData)
      .catch(() => setData({ available: false }))
      .finally(() => setLoading(false));
  }, [authFetch]);

  const content = () => {
    if (loading) return <p className="mt-4 text-sm text-text-muted">Loading...</p>;
    if (!data?.available) {
      return (
        <div className="mt-4">
          <NotConfigured message="No risk profile saved yet. Open Admin → Risk Scoring → New profile to generate one via the wizard." />
        </div>
      );
    }

    const cp = data.profile || {};
    const regulations = cp.regulations || [];
    const criticalRoles = cp.critical_roles || [];
    const knownSystems = cp.known_systems || [];
    const criticalProcesses = cp.critical_business_processes || [];
    const riskDomains = cp.risk_domains || [];

    return (
      <div className="mt-4 space-y-4">
        <div className="flex flex-wrap gap-2">
          {!data.isActive && (
            <span className="px-2 py-0.5 bg-warning/10 text-warning text-xs rounded-full border border-warning/30">
              Not active — showing most recent
            </span>
          )}
          <MetaBadge label="Name" value={data.displayName || cp.name} />
          <MetaBadge label="Domain" value={data.domain} />
          <MetaBadge label="Industry" value={data.industry} />
          <MetaBadge label="Country" value={data.country} />
          <MetaBadge label="LLM" value={`${data.llmProvider || '—'} ${data.llmModel || ''}`.trim()} />
          <MetaBadge label="Version" value={`v${data.version}`} />
          <MetaBadge label="Generated" value={fmt(data.generatedAt)} />
        </div>

        {cp.description && (
          <div>
            <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-1">Organization Description</p>
            <p className="text-sm text-text leading-relaxed">{cp.description}</p>
          </div>
        )}

        {regulations.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-1">Applicable Regulations ({regulations.length})</p>
            <div className="flex flex-wrap gap-1.5">
              {regulations.map((r, i) => (
                <span
                  key={i}
                  title={r.relevance || ''}
                  className="px-2 py-0.5 bg-info/10 text-info text-xs rounded-full border border-info/30"
                >
                  {r.name || r.id || String(r)}
                </span>
              ))}
            </div>
          </div>
        )}

        {criticalRoles.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-1">Critical Roles ({criticalRoles.length})</p>
            <div className="space-y-1">
              {criticalRoles.map((r, i) => {
                const titles = Array.isArray(r.title_patterns) ? r.title_patterns.join(', ') : (r.title || String(r));
                return (
                  <div key={i} className="text-xs text-text flex gap-2">
                    <span className="font-mono text-text-muted shrink-0">{titles}</span>
                    {r.rationale && <span className="text-text-muted">— {r.rationale}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {knownSystems.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-1">Known Systems ({knownSystems.length})</p>
            <div className="flex flex-wrap gap-1.5">
              {knownSystems.map((s, i) => (
                <span
                  key={i}
                  title={s.description || s.type || ''}
                  className={`px-2 py-0.5 text-xs rounded-full border ${
                    s.criticality === 'critical' ? 'bg-danger/10 text-danger border-danger/30' :
                    s.criticality === 'high' ? 'bg-warning/10 text-warning border-warning/30' :
                    'bg-surface-raised text-text border-border'
                  }`}
                >
                  {s.name || String(s)}
                </span>
              ))}
            </div>
          </div>
        )}

        {criticalProcesses.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-1">Critical Business Processes ({criticalProcesses.length})</p>
            <ul className="text-xs text-text space-y-0.5 list-disc list-inside">
              {criticalProcesses.map((p, i) => <li key={i}>{typeof p === 'string' ? p : (p.name || JSON.stringify(p))}</li>)}
            </ul>
          </div>
        )}

        {riskDomains.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-1">Risk Domains ({riskDomains.length})</p>
            <div className="flex flex-wrap gap-1.5">
              {riskDomains.map((d, i) => (
                <span
                  key={i}
                  title={d.description || ''}
                  className="px-2 py-0.5 bg-info/10 text-info text-xs rounded-full border border-info/30"
                >
                  {d.domain || d.name || String(d)}
                  {d.weight != null && <span className="ml-1 text-3xs text-info">{d.weight}</span>}
                </span>
              ))}
            </div>
          </div>
        )}

        <JsonViewer data={data.profile} />
      </div>
    );
  };

  return <Section title="Risk Profile" icon={<RiskProfileIcon />} defaultOpen>{content()}</Section>;
}

// ── Classifiers section ───────────────────────────────────────────
//
// v5 classifier shape (matches riskPrompts.js classifierGenerationPrompt):
//   { version, groupClassifiers:[], userClassifiers:[], agentClassifiers:[] }
// each classifier: { id, label, description, patterns:[], score, tier, domain }

const TIER_STYLES_SMALL = {
  critical: 'bg-danger/10 text-danger',
  high:     'bg-warning/10 text-warning',
  medium:   'bg-warning/10 text-warning',
  low:      'bg-info/10 text-info',
};

function ClassifierTable({ rules, emptyMsg }) {
  if (!rules?.length) return <p className="text-xs text-text-muted mt-2">{emptyMsg}</p>;
  return (
    <div className="mt-2 overflow-x-auto rounded border border-border">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-surface-raised text-left text-text-muted uppercase tracking-wide">
            <th className="px-3 py-2 font-semibold">Label</th>
            <th className="px-3 py-2 font-semibold">Patterns</th>
            <th className="px-3 py-2 font-semibold w-16 text-center">Score</th>
            <th className="px-3 py-2 font-semibold w-20 text-center">Tier</th>
            <th className="px-3 py-2 font-semibold">Domain</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rules.map((rule, i) => {
            const patterns = Array.isArray(rule.patterns) ? rule.patterns : (rule.patterns ? [rule.patterns] : []);
            const tier = (rule.tier || '').toLowerCase();
            return (
              <tr key={rule.id || i} className="hover:bg-surface-raised align-top">
                <td className="px-3 py-2 font-medium text-text">
                  {rule.label || rule.id || '—'}
                  {rule.description && (
                    <p className="text-text-muted font-normal mt-0.5 leading-relaxed">{rule.description}</p>
                  )}
                </td>
                <td className="px-3 py-2 text-text-muted font-mono">
                  {patterns.length === 0 ? '—' : (
                    <div className="space-y-0.5">
                      {patterns.map((p, pi) => <div key={pi}>{p}</div>)}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-center">
                  <span className={`px-1.5 py-0.5 rounded text-xs font-semibold ${
                    (rule.score || 0) >= 70 ? 'bg-danger/10 text-danger' :
                    (rule.score || 0) >= 40 ? 'bg-warning/10 text-warning' :
                    'bg-surface-raised text-text-muted'
                  }`}>{rule.score ?? '—'}</span>
                </td>
                <td className="px-3 py-2 text-center">
                  {tier ? (
                    <span className={`px-1.5 py-0.5 rounded text-3xs font-semibold uppercase ${TIER_STYLES_SMALL[tier] || 'bg-surface-raised text-text-muted'}`}>
                      {tier}
                    </span>
                  ) : '—'}
                </td>
                <td className="px-3 py-2 text-text-muted">{rule.domain || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ClassifiersSection() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('groups');
  const { authFetch } = useAuth();

  useEffect(() => {
    authFetch('/api/admin/classifiers')
      .then(r => r.json())
      .then(d => { setData(d); })
      .catch(() => setData({ available: false }))
      .finally(() => setLoading(false));
  }, [authFetch]);

  const content = () => {
    if (loading) return <p className="mt-4 text-sm text-text-muted">Loading...</p>;
    if (!data?.available) {
      return (
        <div className="mt-4">
          <NotConfigured message="No classifiers saved yet. Open Admin → Risk Scoring → New profile to generate a profile and classifier set via the wizard." />
        </div>
      );
    }

    const cls = data.classifiers || {};
    const groupRules = cls.groupClassifiers || [];
    const userRules  = cls.userClassifiers  || [];
    const agentRules = cls.agentClassifiers || [];

    return (
      <div className="mt-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {!data.isActive && (
            <span className="px-2 py-0.5 bg-warning/10 text-warning text-xs rounded-full border border-warning/30">
              Not active — showing most recent
            </span>
          )}
          <MetaBadge label="Name" value={data.displayName} />
          <MetaBadge label="Version" value={`v${data.version}`} />
          <MetaBadge label="LLM" value={`${data.llmProvider || '—'} ${data.llmModel || ''}`.trim()} />
          <MetaBadge label="Generated" value={fmt(data.generatedAt)} />
          <MetaBadge label="Groups" value={groupRules.length} />
          <MetaBadge label="Users"  value={userRules.length} />
          <MetaBadge label="Agents" value={agentRules.length} />
        </div>

        {/* Sub-tabs */}
        <div className="flex gap-2 border-b border-border mt-2">
          {[
            ['groups', `Groups (${groupRules.length})`],
            ['users',  `Users (${userRules.length})`],
            ['agents', `Agents (${agentRules.length})`],
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`pb-2 px-1 text-sm font-medium border-b-2 transition-colors ${
                activeTab === key
                  ? 'border-info/40 text-info'
                  : 'border-transparent text-text-muted hover:text-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {activeTab === 'groups' && <ClassifierTable rules={groupRules} emptyMsg="No group classifiers." />}
        {activeTab === 'users'  && <ClassifierTable rules={userRules}  emptyMsg="No user classifiers." />}
        {activeTab === 'agents' && <ClassifierTable rules={agentRules} emptyMsg="No agent classifiers." />}

        {data.isActive && (
          <div className="mt-6 pt-4 border-t border-border">
            <p className="text-xs text-text-muted">
              While active, risk scoring runs automatically after every crawl. Use Run now above for an ad-hoc run.
            </p>
          </div>
        )}

        <JsonViewer data={data.classifiers} />
      </div>
    );
  };

  return <Section title="Risk Classifiers" icon={<ClassifiersIcon />}>{content()}</Section>;
}

function NewRiskProfileLauncher({ onRiskScoresRefresh }) {
  const [open, setOpen] = useState(false);
  const [bumpKey, setBumpKey] = useState(0);
  return (
    <div className="bg-info/10 border border-info/30 rounded-lg p-4 flex items-center justify-between">
      <div>
        <div className="text-sm font-medium text-info">Create a new risk profile</div>
        <div className="text-xs text-info mt-0.5">
          Walks you through generating an organisational profile and classifier set with the LLM, then optionally runs a scoring pass.
        </div>
      </div>
      <button onClick={() => setOpen(true)} className="px-4 py-1.5 text-sm bg-primary text-on-accent rounded hover:bg-primary-hover">
        New profile
      </button>
      {open && (
        <Suspense fallback={null}>
          <RiskProfileWizard
            key={bumpKey}
            onClose={() => setOpen(false)}
            onSaved={() => { setBumpKey(k => k + 1); onRiskScoresRefresh?.(); }}
          />
        </Suspense>
      )}
    </div>
  );
}

// ─── Risk Scoring sub-tab — profile + classifiers + on-demand run ────────────
// The on/off switch lives on Admin → Experimental; this tab only exists while
// risk scoring is on (adminTabs.js: feature 'riskScoring').
export default function RiskScoringSection({ onRiskScoresRefresh }) {
  const { authFetch } = useAuth();
  const [running, setRunning] = useState(false);
  const [runMsg, setRunMsg] = useState(null);
  const [runErr, setRunErr] = useState(null);

  const runNow = async () => {
    setRunning(true); setRunMsg(null); setRunErr(null);
    try {
      const r = await authFetch('/api/risk-scoring/runs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      setRunMsg('Risk scoring started — follow progress in the Logs tab.');
      if (onRiskScoresRefresh) setTimeout(onRiskScoresRefresh, 4000);
    } catch (e) {
      setRunErr(e.message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
        Risk scoring is an <span className="font-medium">experimental</span> feature: it is kept, but not certified
        per release. Switch it on or off under <span className="font-medium">Admin → Experimental</span>.
      </div>

      <NewRiskProfileLauncher onRiskScoresRefresh={onRiskScoresRefresh} />

      {/* Run now */}
      <div className="rounded-lg border border-border bg-surface p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-text">Run risk scoring</h3>
            <p className="text-sm text-text-muted mt-1">
              Scoring runs automatically after every crawl. Use this to re-score the active classifier on demand.
            </p>
            {runMsg && <div className="mt-2 text-sm text-success">{runMsg}</div>}
            {runErr && <div className="mt-2 text-sm text-danger">{runErr}</div>}
          </div>
          <button
            onClick={runNow}
            disabled={running}
            className="flex-shrink-0 px-3 py-1.5 text-sm rounded bg-primary text-on-accent hover:bg-primary-hover disabled:opacity-50"
          >
            {running ? 'Starting…' : 'Run now'}
          </button>
        </div>
      </div>

      <RiskProfileSection />
      <ClassifiersSection />
    </div>
  );
}
