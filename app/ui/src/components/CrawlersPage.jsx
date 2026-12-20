import { useState, useEffect, useCallback, useRef, useTransition, Suspense, lazy, createElement } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { formatDurationSeconds as formatDurationHMS } from '@ui/utils/formatters';
import Modal from '@ui/components/ui/Modal';
import { JobPhasesModal } from './JobPhasesModal';
import { JOB_PROGRESS_TERMINAL, deriveJobProgressDisplay } from './CrawlersPage.helpers.js';
import { crawlerMetaFor } from '@ui/utils/crawlerMetaRegistry';
import { formatSchedule } from '@ui/utils/schedules';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import SelectType, { ExperimentalBadge } from './CrawlersPage.SelectType.jsx';

// Crawler wizard components and their display metadata are auto-discovered by naming convention:
//   tools/crawlers/{type}/ConfigWizard.jsx  — the wizard form (lazy-loaded)
//   tools/crawlers/{type}/CrawlerMeta.js    — { id, name, description } for the type picker
//                                             (discovered in utils/crawlerMetaRegistry.js)
// Adding a new crawler type never requires editing this file.
const _wizardModules = import.meta.glob('../../../../tools/crawlers/*/ConfigWizard.jsx');
function getCrawlerWizard(crawlerType) {
  const loader = _wizardModules[`../../../../tools/crawlers/${crawlerType}/ConfigWizard.jsx`];
  return loader ? lazy(loader) : null;
}


// Optional per-crawler summary panel shown on the configured-crawlers card.
// Eager (not lazy like the wizard) — every visible card needs it immediately,
// not on demand. Crawlers without a Summary.jsx just show the generic
// schedule/last-run footer with no extra panel.
const _summaryModules = import.meta.glob('../../../../tools/crawlers/*/Summary.jsx', { eager: true });
function getCrawlerSummary(crawlerType) {
  return _summaryModules[`../../../../tools/crawlers/${crawlerType}/Summary.jsx`]?.default || null;
}

// Width of the popup that holds the type picker and the crawler wizards: room
// for the two-column type grid and the wizards' tables; narrower screens get
// the full width (Modal caps it).
const CRAWLER_POPUP_WIDTH = 920;

// ─── Configured Crawler Card (display-only — Configure opens wizard in edit mode) ──
function CrawlerConfigCard({ config, onRunNow, onEdit, onRemove, onExport, onForceStop, runningJob, authFetch }) {
  const cfg = config.config || {};

  // Sync mode is now chosen per-run: two buttons (Run Delta / Run Full)
  // on this card, or per-schedule via the Mode dropdown on each schedule
  // entry. The `nextRunMode` column on CrawlerConfigs has no UI surface
  // anymore; set server-side it still forces the next scheduled run to be
  // a full one, overriding that run's own schedule mode (#1628).

  const isRunning = runningJob && ['queued', 'running'].includes(runningJob.status);

  // Push-mode types (e.g. Custom Connector — data arrives via the Ingest API,
  // there's no scheduled job, no editable config, nothing meaningful to
  // export) opt out of these generic actions via CrawlerMeta.js. Defaults to
  // true so existing types need no changes.
  const meta = crawlerMetaFor(config.crawlerType);
  const supportsRun = meta?.supportsRun !== false;
  const supportsConfigure = meta?.supportsConfigure !== false;
  const supportsExport = meta?.supportsExport !== false;

  // Build schedule list (supports both `schedules` array and legacy `schedule` single)
  const scheduleList = cfg.schedules?.length ? cfg.schedules : (cfg.schedule ? [cfg.schedule] : []);

  return (
    <div className="p-4 bg-surface border border-border rounded-lg">
      <div className="mb-3">
        <div className="mb-2">
          <h4 className="font-semibold text-text">{config.displayName}</h4>
          <span className="text-xs text-text-muted">{config.crawlerType}</span>
          {/* An experimental crawler that is already configured keeps running when
              the flag is turned off — the badge stays so its status is visible. */}
          {meta?.experimental && <span className="ml-2 align-middle"><ExperimentalBadge /></span>}
        </div>
        <div className="flex flex-wrap gap-1">
          {supportsRun && (isRunning ? (
            <Button variant="danger" onClick={() => onForceStop(runningJob.id)} className="whitespace-nowrap">
              Force Stop
            </Button>
          ) : (
            <>
              <Button
                onClick={() => onRunNow(config.id, 'delta')}
                title="Queue a delta run — fetches only what changed since the last successful sync."
                className="whitespace-nowrap"
              >
                Run Delta
              </Button>
              <Button
                variant="warning"
                onClick={() => onRunNow(config.id, 'full')}
                title="Queue a full run — re-fetches everything, resets delta tokens."
                className="whitespace-nowrap"
              >
                Run Full
              </Button>
            </>
          ))}
          {supportsConfigure && (
            <Button variant="subtle" onClick={() => onEdit(config)} className="whitespace-nowrap">
              Configure
            </Button>
          )}
          {supportsExport && (
            <Button
              variant="subtle"
              onClick={() => onExport(config)}
              title="Download this crawler's configuration as JSON (client secret is stripped)"
              className="whitespace-nowrap"
            >
              Export
            </Button>
          )}
          <Button variant="danger" onClick={() => onRemove(config.id)} className="whitespace-nowrap">
            Remove
          </Button>
        </div>
      </div>

      {(() => {
        const Summary = getCrawlerSummary(config.crawlerType);
        return Summary ? createElement(Summary, { cfg, config, authFetch }) : null;
      })()}

      {/* Schedules */}
      {scheduleList.length > 0 && (
        <div className="text-xs text-text-muted mt-2 space-y-1">
          {scheduleList.map((s, i) => (
            <div key={i}>
              <Badge variant="info">Schedule: {formatSchedule(s)}</Badge>
            </div>
          ))}
        </div>
      )}

      {config.lastRunAt && (
        <div className="text-xs text-text-muted mt-2">
          Last run: {new Date(config.lastRunAt).toLocaleString()}
          {config.lastRunStatus && (
            <Badge
              variant={config.lastRunStatus === 'completed' ? 'success' : 'danger'}
              className="ml-2"
            >
              {config.lastRunStatus}
            </Badge>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Job Progress Card ────────────────────────────────────────────────────────

// The "stop showing me this card" link, the same on every status card and on
// the page's error banner. It used to be written out per card in that card's
// own status colour; one link, in the `info` token, is what the shared Button
// offers and what the five copies collapse to.
function DismissButton({ onClick }) {
  return <Button variant="link" size="lg" onClick={onClick}>Dismiss</Button>;
}

// Terminal-state cards: completed (green), failed (red), queued (amber). Each is
// a small presentational shell fed the derived `view` object.
function JobProgressCompletedCard({ view, onNavigateToMatrix, onDismiss }) {
  return (
    <div className="mb-6 p-4 bg-success/10 border border-success/30 rounded-lg">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-medium text-success uppercase tracking-wide mb-0.5">{view.header}</div>
          <span className="font-semibold text-success">Data loaded successfully!</span>
          <p className="text-sm text-success mt-1">Your identity data is ready to explore.</p>
        </div>
        <div className="flex gap-2">
          {onNavigateToMatrix && (
            <Button size="lg" onClick={onNavigateToMatrix}>Open Matrix</Button>
          )}
          {onDismiss && <DismissButton onClick={onDismiss} />}
        </div>
      </div>
    </div>
  );
}

function JobProgressFailedCard({ view, onDismiss }) {
  return (
    <div className="mb-6 p-4 bg-danger/10 border border-danger/30 rounded-lg">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-medium text-danger uppercase tracking-wide mb-0.5">{view.header}</div>
          <span className="font-semibold text-danger">Job failed</span>
          <p className="text-sm text-danger mt-1">{view.errorMessage}</p>
        </div>
        {onDismiss && <DismissButton onClick={onDismiss} />}
      </div>
    </div>
  );
}

// Queued jobs get a softer treatment: amber card, no percent, no progress bar —
// the worker still has to pick this one up, and showing 0% with a flatlined bar
// implies "stuck" when it's just "waiting in line".
function JobProgressQueuedCard({ view, onDismiss }) {
  return (
    <div className="mb-6 p-4 bg-warning/10 border border-warning/30 rounded-lg">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-medium text-warning uppercase tracking-wide mb-0.5">{view.header}</div>
          <span className="font-semibold text-warning">Queued</span>
          <p className="text-sm text-warning mt-1">Waiting for the worker — will start when the current run finishes.</p>
        </div>
        {onDismiss && <DismissButton onClick={onDismiss} />}
      </div>
    </div>
  );
}

// Live progress bar for running (and any not-yet-terminal) job.
function JobProgressRunningCard({ view, onDismiss }) {
  const { header, pct, step, detail, secondsSince, staleness, stalenessColor, updatedAt } = view;
  return (
    <div className="mb-6 p-4 bg-info/10 border border-info/30 rounded-lg">
      <div className="flex items-center justify-between mb-1">
        <div className="text-xs font-medium text-info uppercase tracking-wide">{header}</div>
        {onDismiss && <DismissButton onClick={onDismiss} />}
      </div>
      <div className="flex items-center justify-between mb-2">
        <span className="font-semibold text-info">{step}</span>
        <span className="text-sm text-info">{pct}%</span>
      </div>
      <div className="w-full bg-info/20 rounded-full h-2.5">
        <div className="bg-primary h-2.5 rounded-full transition-all duration-500" style={{ width: `${Math.max(pct, 2)}%` }} />
      </div>
      {(detail || secondsSince != null) && (
        <div className="flex items-center justify-between mt-2 text-xs">
          <span className="text-info truncate font-mono">{detail || ''}</span>
          {secondsSince != null && (
            <span className={`ml-2 flex-shrink-0 ${stalenessColor}`} title={updatedAt?.toLocaleString()}>
              {secondsSince === 0 ? 'just now' : `${secondsSince}s ago`}
              {staleness === 'stale' && ' · no updates'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// Terminal/queued cards keyed by status; anything else renders the running card.
const JOB_PROGRESS_CARDS = {
  completed: JobProgressCompletedCard,
  failed: JobProgressFailedCard,
  queued: JobProgressQueuedCard,
};

function JobProgress({ job, configLabel, onNavigateToMatrix, onDismiss }) {
  // Store current time in state so the "last update Xs ago" line stays accurate
  // without calling impure Date.now() during render.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!job || JOB_PROGRESS_TERMINAL.includes(job.status)) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [job]);

  const view = deriveJobProgressDisplay(job, configLabel, now);
  if (!view) return null;
  const Card = JOB_PROGRESS_CARDS[view.status] || JobProgressRunningCard;
  return <Card view={view} onNavigateToMatrix={onNavigateToMatrix} onDismiss={onDismiss} />;
}

// ─── Recent Jobs Table ────────────────────────────────────────────────────────
function RecentJobs({ jobs, onForceStop }) {
  const [detailsJob, setDetailsJob] = useState(null);
  if (!jobs || jobs.length === 0) return null;
  // The status pill's tint, from the status tokens. Not <Badge>: this table's
  // pills are a size up from it (text-xs, fully rounded), which the visual
  // baseline for Admin → Crawlers holds in place.
  const statusColors = {
    queued: 'bg-warning/10 text-warning',
    running: 'bg-info/10 text-info',
    completed: 'bg-success/10 text-success',
    failed: 'bg-danger/10 text-danger',
    cancelled: 'bg-surface-raised text-text',
  };
  return (
    <div className="mb-6">
      <h3 className="text-lg font-semibold mb-3 text-text">Recent Jobs</h3>
      <div className="bg-surface rounded-lg border border-border overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-surface-raised">
            <tr>
              <th className="text-left p-3 font-medium text-text">Type</th>
              <th className="text-left p-3 font-medium text-text">Mode</th>
              <th className="text-left p-3 font-medium text-text">Status</th>
              <th className="text-left p-3 font-medium text-text">Created</th>
              <th className="text-left p-3 font-medium text-text">Duration</th>
              <th className="text-left p-3 font-medium text-text">Error</th>
              <th className="text-left p-3 font-medium w-16 text-text"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {jobs.map(j => {
              const duration = j.startedAt && j.completedAt
                ? formatDurationHMS(Math.round((new Date(j.completedAt) - new Date(j.startedAt)) / 1000))
                : j.startedAt ? 'running...' : '—';
              const isTerminal = j.status !== 'running' && j.status !== 'queued';
              // Always show Details — the modal's Trace tab is useful even
              // for queued/running jobs (live tail), and for completed jobs
              // with neither phases nor errorMessage the modal still shows
              // a sensible empty state.
              const hasDetails = true;
              // Effective syncMode: set by the scheduler on scheduled runs
              // (`config._syncMode`) and by the manual Run-Now path. Older
              // jobs won't have it — show '—'.
              const jobSyncMode = j.config?._syncMode;
              const modeBadge = jobSyncMode === 'full'
                ? <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-warning/10 text-warning" title="Full: re-fetches everything from the source, ignores any stored delta tokens.">full</span>
                : jobSyncMode === 'delta'
                  ? <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-surface-raised text-text-muted" title="Delta: fetches only what changed since the last successful run.">delta</span>
                  : <span className="text-text-muted text-xs">—</span>;
              return (
                <tr key={j.id}>
                  <td className="p-3 font-medium text-text">{j.jobType}</td>
                  <td className="p-3">{modeBadge}</td>
                  <td className="p-3"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusColors[j.status] || ''}`}>{j.status}</span></td>
                  <td className="p-3 text-text-muted">{new Date(j.createdAt).toLocaleString()}</td>
                  <td className="p-3 text-text-muted">{duration}</td>
                  <td className="p-3 text-danger text-xs truncate max-w-64">
                    {isTerminal ? (j.errorMessage || '—') : (
                      <Button variant="danger" size="sm" onClick={() => onForceStop?.(j.id)}>Force Stop</Button>
                    )}
                  </td>
                  <td className="p-3">
                    {hasDetails && (
                      <Button variant="subtle" size="sm" onClick={() => setDetailsJob(j)}>Details</Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {detailsJob && <JobPhasesModal job={detailsJob} onClose={() => setDetailsJob(null)} />}
    </div>
  );
}

// ─── Getting Started Card ─────────────────────────────────────────────────────
function GettingStarted({ onAddCrawler }) {
  return (
    <div className="mb-8 p-6 bg-success/10 border border-success/30 rounded-xl text-center">
      <h2 className="text-xl font-bold text-success mb-2">Welcome to Identity Atlas</h2>
      <p className="text-success mb-4">No identity data loaded yet. Add a crawler to get started.</p>
      <Button size="lg" onClick={onAddCrawler}>Add Crawler</Button>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Main CrawlersPage
// ═══════════════════════════════════════════════════════════════════════════════

export default function CrawlersPage({ onNavigate, features }) {
  const { authFetch } = useAuth();
  // Experimental crawler types are offered only while the flag is on. `features`
  // comes from App.jsx (fetched once, re-fetched on navigation) — deliberately NOT
  // fetched here: /api/features is behind the public rate limiter, and a 429 on
  // this page's own fetch would read as "flag off" and hide the type from an admin.
  const experimentalCrawlers = features?.experimentalCrawlers;
  const [, startTransition] = useTransition();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);

  // Data
  const [configs, setConfigs] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [status, setStatus] = useState(null);
  // We track MULTIPLE concurrent jobs now. Each rendering a progress card.
  // A job lands here when:
  //   - submitJob returns an entry (immediate UI feedback for the user's click)
  //   - fetchJobs discovers a queued/running job we weren't tracking yet
  // A job stays here after transitioning to completed/failed (so the user
  // sees the final state) until they click Dismiss. The poll updates the
  // status of tracked jobs in place.
  const [activeJobs, setActiveJobs] = useState([]);
  const prevActiveJobsRef = useRef([]);
  const pollRef = useRef(null);

  // Wizard state — 'select' (type picker), 'crawler-wizard' (generic)
  const [wizardStep, setWizardStep] = useState(null);
  // For 'crawler-wizard': which crawler type's wizard to render
  const [wizardCrawlerType, setWizardCrawlerType] = useState(null);
  // When editing an existing config, holds its full data + id; null otherwise
  const [editingConfig, setEditingConfig] = useState(null);

  // ── Fetchers ──────────────────────────────────────────────────

  const fetchStatus = useCallback(async () => {
    try { const r = await authFetch('/api/admin/status'); if (r.ok) setStatus(await r.json()); } catch { /* polled again shortly; keep the last status */ }
  }, [authFetch]);

  const fetchConfigs = useCallback(async () => {
    try { const r = await authFetch('/api/admin/crawler-configs'); if (r.ok) setConfigs(await r.json()); } catch { /* polled again shortly; keep the last list */ }
  }, [authFetch]);

  const fetchJobs = useCallback(async () => {
    try {
      // latestPerMode: also each crawler's last full and last delta run, so a
      // crawler with frequent deltas still shows when its last full ran.
      const r = await authFetch('/api/admin/crawler-jobs?limit=10&latestPerMode=true');
      if (!r.ok) return;
      const data = await r.json();
      if (!Array.isArray(data)) return;
      setJobs(data);
      // Rebuild activeJobs:
      //   - keep each currently-tracked job, but refresh its status from
      //     the server response (so running → completed transitions show)
      //   - add any queued/running job we aren't tracking yet
      //   - completed/failed jobs we AREN'T tracking don't get re-added
      //     (users dismiss them; we respect that by not re-discovering)
      setActiveJobs(prev => {
        const byId = Object.fromEntries(data.map(j => [j.id, j]));
        const carried = prev.map(pj => byId[pj.id] ?? pj);
        for (const j of data) {
          if (['queued', 'running'].includes(j.status) && !carried.find(k => k.id === j.id)) {
            carried.push(j);
          }
        }
        return carried;
      });
    } catch { /* polled again shortly; keep the last jobs */ }
  }, [authFetch]);

  // When any tracked job transitions from active → terminal, refresh the
  // dashboard stats (config counts, last-run timestamps).
  useEffect(() => {
    const prev = prevActiveJobsRef.current;
    const justFinished = prev.some(pj =>
      ['queued', 'running'].includes(pj.status) &&
      activeJobs.find(aj => aj.id === pj.id && ['completed', 'failed', 'cancelled'].includes(aj.status))
    );
    if (justFinished) {
      fetchStatus();
      fetchConfigs();
    }
    prevActiveJobsRef.current = activeJobs;
  }, [activeJobs, fetchStatus, fetchConfigs]);

  useEffect(() => {
    startTransition(() => {
      Promise.all([fetchConfigs(), fetchStatus(), fetchJobs()])
        .finally(() => setLoading(false));
    });
  }, [fetchConfigs, fetchStatus, fetchJobs, startTransition]);

  useEffect(() => {
    // Keep polling as long as ANY tracked job is still active. As soon as
    // they all hit a terminal state (or the user dismisses them), we stop.
    const anyActive = activeJobs.some(j => ['queued', 'running'].includes(j.status));
    if (anyActive) {
      pollRef.current = setInterval(fetchJobs, 3000);
      return () => clearInterval(pollRef.current);
    } else if (pollRef.current) {
      clearInterval(pollRef.current);
    }
  }, [activeJobs, fetchJobs]);

  // ── Wizard actions ────────────────────────────────────────────

  const handleSelectType = (type) => {
    if (getCrawlerWizard(type)) {
      setEditingConfig(null);
      setWizardCrawlerType(type); setWizardStep('crawler-wizard');
    }
  };

  // Open the wizard in edit mode for an existing config
  const handleEditConfig = (config) => {
    // The config from the API has secrets masked — wizard handles this
    setEditingConfig({
      id: config.id,
      displayName: config.displayName,
      ...(config.config || {}),
    });
    setWizardCrawlerType(config.crawlerType);
    setWizardStep('crawler-wizard');
  };

  // ── Job actions ───────────────────────────────────────────────

  const submitJob = async (jobType, config = null, configId = null, syncMode = null) => {
    try {
      const body = { jobType };
      if (config) body.config = config;
      if (configId) body.configId = configId;
      if (syncMode) body.syncMode = syncMode;
      const r = await authFetch('/api/admin/crawler-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.error || `HTTP ${r.status}`); }
      const job = await r.json();
      // Add to the tracked set (replacing if the same id somehow re-appears).
      // The poll will overwrite with the canonical server copy on the next
      // tick; this just gives the user an immediate card to watch.
      setActiveJobs(prev => [...prev.filter(j => j.id !== job.id), job]);
      fetchJobs();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRunNow = (configId, syncMode = null) => {
    const cfg = configs.find(c => c.id === configId);
    if (cfg) submitJob(cfg.crawlerType, null, configId, syncMode);
  };

  const handleForceStop = (jobId) => {
    setConfirmDialog({
      message: 'Force-stop this running job? Any partially imported data will remain.',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          await authFetch(`/api/admin/crawler-jobs/${jobId}/force-stop`, { method: 'POST' });
          fetchJobs();
        } catch (err) {
          setError(err.message);
        }
      },
    });
  };

  const handleRemoveConfig = (configId) => {
    setConfirmDialog({
      message: 'Remove this crawler configuration?',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          await authFetch(`/api/admin/crawler-configs/${configId}`, { method: 'DELETE' });
          fetchConfigs();
        } catch (err) {
          setError(err.message);
        }
      },
    });
  };

  // ── Export / Import ───────────────────────────────────────────

  // The server already masks clientSecret on the config payload, but we also
  // empty it here and drop the tenant-specific validation blob so the
  // exported file is obviously safe to commit to a repo / share in Slack.
  const handleExportConfig = (config) => {
    const cfg = { ...(config.config || {}) };
    cfg.clientSecret = '';
    delete cfg.validation;
    const payload = {
      _schemaVersion: 1,
      _exportedAt: new Date().toISOString(),
      displayName: config.displayName,
      crawlerType: config.crawlerType,
      config: cfg,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const slug = (config.displayName || 'crawler').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `crawler-${slug || 'export'}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const importFileRef = useRef(null);
  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = JSON.parse(text);
      if (!imported.crawlerType || !imported.config) {
        throw new Error('Invalid export file (missing crawlerType or config)');
      }
      if (!getCrawlerWizard(imported.crawlerType)) {
        throw new Error(`Unsupported crawlerType: ${imported.crawlerType}`);
      }
      // No id on editingConfig → wizard treats this as a new crawler;
      // the user must re-enter secrets on step 2.
      setEditingConfig({
        displayName: imported.displayName || '',
        ...(imported.config || {}),
      });
      setWizardCrawlerType(imported.crawlerType);
      setWizardStep('crawler-wizard');
    } catch (err) {
      setError(`Import failed: ${err.message}`);
    } finally {
      // Reset so re-selecting the same file still fires onChange.
      e.target.value = '';
    }
  };

  // ── Render ────────────────────────────────────────────────────

  if (loading) return <div className="p-6 text-text-muted">Loading...</div>;

  const showGettingStarted = status && !status.hasData && configs.length === 0;
  const closeWizard = () => { setWizardStep(null); setEditingConfig(null); };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-text">Crawlers</h1>
        <div className="flex gap-2">
          <input
            ref={importFileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleImportFile}
          />
          <Button
            variant="secondary"
            size="lg"
            onClick={() => importFileRef.current?.click()}
            title="Import a crawler configuration from a previously exported JSON file"
          >
            Import
          </Button>
          <Button size="lg" onClick={() => setWizardStep('select')}>Add Crawler</Button>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-danger/10 border border-danger/30 rounded-lg flex items-center justify-between">
          <span className="text-danger text-sm">{error}</span>
          <DismissButton onClick={() => setError(null)} />
        </div>
      )}

      {/* Getting started */}
      {showGettingStarted && <GettingStarted onAddCrawler={() => setWizardStep('select')} />}

      {/* Active job progress — one card per tracked job. Queued jobs render
          a card too (JobProgress shows "Waiting for worker..." internally),
          so a user who fires off two crawlers sees both: the running one
          with its live step/pct, and the queued one waiting its turn. */}
      {activeJobs.map(j => {
        const sourceCfg = configs.find(c =>
          String(c.id) === String(j.config?._scheduledByConfigId ?? '')
        );
        return (
          <JobProgress
            key={j.id}
            job={j}
            configLabel={sourceCfg?.displayName}
            onNavigateToMatrix={() => onNavigate?.('matrix')}
            onDismiss={() => setActiveJobs(prev => prev.filter(aj => aj.id !== j.id))}
          />
        );
      })}

      {/* Wizard steps — in a popup in the middle of the screen, so the page
          behind stays where it was. The type picker and each wizard are cards
          with their own heading and Cancel, hence the bare Modal. Keyed per
          step so focus moves into the new step when the picker hands over. */}
      {wizardStep === 'select' && (
        <Modal key="select" bare title="Add crawler" width={CRAWLER_POPUP_WIDTH} onClose={closeWizard} dismissOnBackdrop={false}>
          <SelectType onSelect={handleSelectType} onCancel={closeWizard} experimentalEnabled={!!experimentalCrawlers} />
        </Modal>
      )}
      {wizardStep === 'crawler-wizard' && (() => {
        const CrawlerWizard = getCrawlerWizard(wizardCrawlerType);
        return CrawlerWizard ? (
          <Modal
            key="crawler-wizard"
            bare
            title={editingConfig?.id ? `Configure ${editingConfig.displayName || 'crawler'}` : 'Add crawler'}
            width={CRAWLER_POPUP_WIDTH}
            onClose={closeWizard}
            dismissOnBackdrop={false}
          >
            <Suspense fallback={<div className="p-5 text-sm text-text-muted bg-surface border border-border rounded-lg">Loadingâ€¦</div>}>
              <CrawlerWizard
                onComplete={() => { closeWizard(); fetchConfigs(); fetchJobs(); }}
                onCancel={closeWizard}
                initialConfig={editingConfig}
                isEdit={!!editingConfig?.id}
                authFetch={authFetch}
              />
            </Suspense>
          </Modal>
        ) : null;
      })()}

      {/* Configured crawlers */}
      {configs.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-semibold mb-3 text-text">Configured Crawlers</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {configs.map(c => (
              <CrawlerConfigCard
                key={c.id}
                config={c}
                onRunNow={handleRunNow}
                onEdit={handleEditConfig}
                onExport={handleExportConfig}
                onRemove={handleRemoveConfig}
                onForceStop={handleForceStop}
                authFetch={authFetch}
                runningJob={
                  // Match THIS config's running job by _scheduledByConfigId
                  // (stamped by both the scheduler and the manual-run path).
                  // Matching by jobType alone wrongly lit up the "Force
                  // Stop" button on every config of the same type when any
                  // one of them was running.
                  jobs.find(j =>
                    ['queued', 'running'].includes(j.status) &&
                    String(j.config?._scheduledByConfigId ?? '') === String(c.id)
                  ) || null
                }
              />
            ))}
          </div>
        </div>
      )}

      {/* Recent jobs */}
      <RecentJobs jobs={jobs} onForceStop={handleForceStop} />

      {confirmDialog && (
        <Modal title="Confirm" onClose={() => setConfirmDialog(null)} width={360} dismissOnBackdrop={false}>
          <p className="text-sm text-text mb-4">{confirmDialog.message}</p>
          <div className="flex gap-2 justify-end">
            <Button variant="subtle" onClick={() => setConfirmDialog(null)}>Cancel</Button>
            <Button variant="danger" onClick={confirmDialog.onConfirm}>Confirm</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
