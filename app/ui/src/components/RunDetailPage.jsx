import { useEffect, useState, useCallback, useRef } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { formatDurationMs } from '@ui/utils/formatters';
import AdjustTreePage from '@ui/components/adjustTree/AdjustTreePage';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';

// ─── Plugin Run Detail Page ───────────────────────────────────────────────────
// Opens in a detail tab via hash #run:<uuid>. Polls
// GET /api/context-plugins/runs/:id every 1s while status is queued/running
// and stops once it reaches a terminal state (succeeded/failed). A run that
// succeeded and names the tree it built (`treeKey`) turns into the Adjust tree
// screen on that tree, under one line about the run.

const TERMINAL = new Set(['succeeded', 'failed']);

export default function RunDetailPage({ runId, onClose }) {
  const { authFetch } = useAuth();
  const [run, setRun] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const timerRef = useRef(null);

  const fetchRun = useCallback(async () => {
    try {
      const r = await authFetch(`/api/context-plugins/runs/${runId}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = await r.json();
      setRun(body);
      setError(null);
      return body;
    } catch (err) {
      setError(err.message || 'Failed to load run');
      return null;
    } finally {
      setLoading(false);
    }
  }, [authFetch, runId]);

  useEffect(() => {
    let cancelled = false;
    async function loop() {
      const body = await fetchRun();
      if (cancelled) return;
      if (body && !TERMINAL.has(body.status)) {
        timerRef.current = setTimeout(loop, 1000);
      }
    }
    loop();
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [fetchRun]);

  if (loading && !run) {
    return <div className="p-8 text-sm text-text-muted">Loading run…</div>;
  }
  if (error && !run) {
    return (
      <div className="bg-danger/10 border border-danger/30 rounded-lg p-6 max-w-md mx-auto mt-12">
        <h2 className="text-danger font-semibold text-lg">Failed to load run</h2>
        <p className="text-danger mt-2 text-sm">{error}</p>
        <Button variant="link" size="sm" onClick={onClose} className="mt-3">Close</Button>
      </div>
    );
  }
  if (!run) return null;

  const statusMeta = STATUS_META[run.status] || STATUS_META.queued;
  const isDone = TERMINAL.has(run.status);
  const durationMs = runDurationMs(run, isDone);

  if (run.status === 'succeeded' && run.treeKey) {
    return (
      <div className="space-y-3">
        <RunSummaryLine run={run} durationMs={durationMs} onClose={onClose} />
        <AdjustTreePage treeKey={run.treeKey} embedded />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-surface border border-border rounded-lg p-6">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-semibold text-text">{run.algorithmDisplayName || run.algorithmName}</h2>
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            </div>
            <p className="text-xs text-text-muted mt-2">
              Triggered by {run.triggeredBy || 'unknown'} · started {fmt(run.startedAt)}
              {isDone && durationMs != null && <> · took {formatDurationMs(durationMs)}</>}
            </p>
          </div>
          <Button variant="quiet" size="icon" onClick={onClose} ariaLabel="Close">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </Button>
        </div>
      </div>

      {/* Status / progress */}
      {run.status === 'running' && (
        <div className="bg-info/10 border border-info/30 rounded-lg px-4 py-3 text-sm text-info">
          <span className="inline-block w-3 h-3 mr-2 rounded-full bg-info animate-pulse" />
          Running… counts below update when the run completes.
        </div>
      )}
      {run.status === 'queued' && (
        <div className="bg-surface-raised border border-border rounded-lg px-4 py-3 text-sm text-text">
          Queued. Waiting to start.
        </div>
      )}

      {/* Error (if failed) */}
      {run.status === 'failed' && run.errorMessage && (
        <div className="bg-danger/10 border border-danger/30 rounded-lg p-6">
          <h3 className="text-sm font-semibold text-danger mb-2">Run failed</h3>
          <pre className="text-xs text-danger whitespace-pre-wrap break-words">{run.errorMessage}</pre>
        </div>
      )}

      {/* Counts */}
      <div className="bg-surface border border-border rounded-lg p-6">
        <h3 className="text-sm font-semibold text-text mb-3">Reconciliation</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
          <Stat label="Contexts created"  value={run.contextsCreated} />
          <Stat label="Contexts updated"  value={run.contextsUpdated} />
          <Stat label="Contexts removed"  value={run.contextsRemoved} />
          <Stat label="Members added"     value={run.membersAdded} />
          <Stat label="Members removed"   value={run.membersRemoved} />
        </div>
      </div>

      {/* Parameters */}
      <div className="bg-surface border border-border rounded-lg p-6">
        <h3 className="text-sm font-semibold text-text mb-3">Parameters</h3>
        {run.parameters && Object.keys(run.parameters).length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2">
            {Object.entries(run.parameters).map(([k, v]) => (
              <div key={k} className="flex items-baseline gap-2 py-1">
                <span className="text-xs text-text-muted font-medium min-w-[140px]">{k}</span>
                <span className="text-sm text-text break-all">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-text-muted">No parameters were supplied.</p>
        )}
      </div>

      {run.status === 'succeeded' && (
        <p className="text-center text-xs text-text-muted">
          Generated contexts are visible in the Contexts tab.{' '}
          <Button variant="link" size="sm" onClick={() => { window.location.hash = 'contexts'; }}>
            Go there now →
          </Button>
        </p>
      )}
    </div>
  );
}

// A run's state, as one of the shared Badge's status variants — the four pills
// were four hand-written tint/border recipes, two of which had no dark
// counterpart for their border at all.
const STATUS_META = {
  queued:    { label: 'Queued',    variant: 'neutral' },
  running:   { label: 'Running',   variant: 'info' },
  succeeded: { label: 'Succeeded', variant: 'success' },
  failed:    { label: 'Failed',    variant: 'danger' },
};

// How long a finished run took, in ms; null while it runs or without an end.
function runDurationMs(run, isDone) {
  if (!isDone || !run.finishedAt) return null;
  return new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
}

// One line about a finished run, above the tree it built.
function RunSummaryLine({ run, durationMs, onClose }) {
  const counts = [
    `${run.contextsCreated ?? 0} units created`,
    `${run.contextsUpdated ?? 0} updated`,
    `${run.contextsRemoved ?? 0} removed`,
    `${run.membersAdded ?? 0} members added`,
    `${run.membersRemoved ?? 0} removed`,
  ].join(' · ');
  return (
    <div data-testid="run-summary" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-surface px-4 py-2 text-sm text-text">
      <span className="font-medium text-text">{run.algorithmDisplayName || run.algorithmName}</span>
      <Badge variant={STATUS_META.succeeded.variant}>{STATUS_META.succeeded.label}</Badge>
      <span>{durationMs != null ? `took ${formatDurationMs(durationMs)} · ` : ''}{counts}</span>
      <span className="flex-1" />
      <Button variant="link" size="sm" onClick={onClose}>Close</Button>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <div className="text-2xs uppercase tracking-wide text-text-muted">{label}</div>
      <div className="text-lg font-semibold text-text">{value ?? 0}</div>
    </div>
  );
}

function fmt(ts) {
  if (!ts) return '—';
  try { return new Date(ts).toLocaleString(); } catch { return String(ts); }
}

