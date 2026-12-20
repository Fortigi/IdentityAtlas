import { useState, useCallback, useMemo } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { formatRelativeTime as formatTimeAgo } from '@ui/utils/formatters';
import SchemaConfigForm from '@ui/components/SchemaConfigForm';

const statusColors = {
  succeeded: 'bg-success/10 text-success',
  failed: 'bg-danger/10 text-danger',
  running: 'bg-info/10 text-info',
  queued: 'bg-surface-raised text-text',
};

// Keys we manage outside the parameter form (they aren't plugin config).
const META_KEYS = new Set(['rootName', 'instanceKey', 'autoRefresh']);

// Summarise the non-meta plugin parameters for the list row.
function paramsSummary(params) {
  if (!params) return '';
  return Object.entries(params)
    .filter(([k, v]) => !META_KEYS.has(k) && v !== '' && v != null && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
    .join('  ·  ');
}

const th = 'text-left px-3 py-2 font-medium text-text';

// Coloured run-status pill, shared by the list row and the detail stats line.
function StatusBadge({ status }) {
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${statusColors[status] || 'bg-surface-raised'}`}>{status}</span>
  );
}

// Save / re-run / remove controls for the detail view, with the two-step remove
// confirmation.
function DetailActions({ saving, removing, confirmRemove, setConfirmRemove, contextCount, onSaveRerun, onRunUnchanged, onRemove }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <button onClick={onSaveRerun} disabled={saving || removing}
        className="px-3 py-1.5 text-sm rounded text-on-accent bg-primary hover:bg-primary-hover disabled:opacity-50">
        {saving ? 'Saving…' : 'Save & re-run'}
      </button>
      <button onClick={onRunUnchanged} disabled={saving || removing}
        className="px-3 py-1.5 text-sm rounded border border-border text-text hover:bg-surface-raised disabled:opacity-50">
        Run now (unchanged)
      </button>
      <div className="flex-1" />
      {confirmRemove ? (
        <div className="flex items-center gap-2">
          <span className="text-sm text-text-muted">Remove this tree and its {contextCount} contexts?</span>
          <button onClick={onRemove} disabled={removing}
            className="px-3 py-1.5 text-sm rounded text-on-accent bg-danger hover:bg-danger/80 disabled:opacity-50">
            {removing ? 'Removing…' : 'Confirm remove'}
          </button>
          <button onClick={() => setConfirmRemove(false)} disabled={removing}
            className="px-3 py-1.5 text-sm rounded border border-border text-text hover:bg-surface-raised">
            Cancel
          </button>
        </div>
      ) : (
        <button onClick={() => setConfirmRemove(true)} disabled={saving}
          className="px-3 py-1.5 text-sm rounded border border-danger/30 text-danger hover:bg-danger/10">
          Remove
        </button>
      )}
    </div>
  );
}

// Full-page detail for one configured tree: header, description, stats,
// configuration form and actions. `onRerun(params, label)` reconciles in place.
function PluginDetail({ selected, meta, draft, onDraftChange, saving, removing, confirmRemove, setConfirmRemove, notice, error, onClose, onRerun, onRemove }) {
  return (
    <div>
      <button onClick={onClose} className="text-sm text-info hover:underline mb-3">← Back to plugins</button>

      <div className="flex items-start justify-between gap-4 mb-1">
        <div>
          <h3 className="text-base font-semibold text-text">{selected.rootName}</h3>
          <p className="text-sm text-text-muted">{meta?.displayName || selected.algoDisplayName}</p>
        </div>
        {selected.targetType && (
          <span className="text-xs px-2 py-0.5 rounded-full bg-surface-raised text-text-muted whitespace-nowrap">{selected.targetType}</span>
        )}
      </div>

      {/* What it does */}
      {meta?.description && (
        <div className="mt-3 rounded-lg border border-border bg-surface-raised p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted mb-1">What it does</h4>
          <p className="text-sm text-text">{meta.description}</p>
        </div>
      )}

      {/* Stats */}
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span className="text-text-muted">Contexts: <span className="text-text font-medium tabular-nums">{selected.contextCount}</span></span>
        <span className="text-text-muted">Last run: {selected.lastStatus
          ? <StatusBadge status={selected.lastStatus} />
          : '—'} {selected.lastRunAt && <span className="text-text-muted">{formatTimeAgo(selected.lastRunAt)}{selected.lastRunBy ? ` · ${selected.lastRunBy}` : ''}</span>}
        </span>
      </div>

      {/* Configuration */}
      <div className="mt-4 rounded-lg border border-border bg-surface p-4">
        <h4 className="text-sm font-semibold text-text mb-3">Configuration</h4>
        <SchemaConfigForm schema={meta?.parametersSchema} params={draft} onChange={onDraftChange}
          emptyHint="This plugin has no configurable parameters." idPrefix="plugin-param" />
      </div>

      {notice && <div className="mt-3 text-sm text-success">{notice}</div>}
      {error && <div className="mt-3 text-sm text-danger">{error}</div>}

      <DetailActions
        saving={saving}
        removing={removing}
        confirmRemove={confirmRemove}
        setConfirmRemove={setConfirmRemove}
        contextCount={selected.contextCount}
        onSaveRerun={() => onRerun(draft, 'Configuration saved')}
        onRunUnchanged={() => onRerun(selected.params, 'Re-run started')}
        onRemove={onRemove}
      />
    </div>
  );
}

// One row of the configured-trees table.
function PluginRow({ tree, isBusy, onOpen, onRun }) {
  const summary = paramsSummary(tree.params);
  return (
    <tr onClick={() => onOpen(tree)}
        className="border-b border-border hover:bg-surface-raised align-top cursor-pointer">
      <td className="px-3 py-2 font-medium text-text whitespace-nowrap">{tree.algoDisplayName}</td>
      <td className="px-3 py-2">
        <span className="font-medium text-text">{tree.rootName}</span>
        {summary && (
          <span className="block text-xs text-text-muted">{summary}</span>
        )}
      </td>
      <td className="px-3 py-2 text-right text-text tabular-nums">{tree.contextCount}</td>
      <td className="px-3 py-2 whitespace-nowrap">
        {tree.lastStatus
          ? <StatusBadge status={tree.lastStatus} />
          : <span className="text-text-muted">—</span>}
        <span className="block text-xs text-text-muted mt-0.5">
          {tree.lastRunAt ? formatTimeAgo(tree.lastRunAt) : ''}{tree.lastRunBy ? ` · ${tree.lastRunBy}` : ''}
        </span>
      </td>
      <td className="px-3 py-2">
        <button
          onClick={(e) => { e.stopPropagation(); onRun(tree); }}
          disabled={isBusy}
          className="text-xs px-2 py-1 rounded text-on-accent bg-primary hover:bg-primary-hover disabled:opacity-50 whitespace-nowrap"
        >
          {isBusy ? 'Running…' : 'Run now'}
        </button>
      </td>
    </tr>
  );
}

// The list view: header + configured-trees table (or loading / error / empty).
function PluginList({ trees, loading, error, busyKey, keyOf, onRefresh, onOpenDetail, onRunNow }) {
  return (
    <div>
      <div className="flex items-start justify-between mb-4">
        <div>
          <h3 className="text-base font-semibold text-text">Context plugins</h3>
          <p className="text-sm text-text-muted mt-0.5 max-w-2xl">
            Each generated context tree, its configuration, and its last run. Click a row to see what the plugin
            does and adjust or remove it. Trees refresh automatically after every crawl. Create new ones in Contexts → New.
          </p>
        </div>
        <button onClick={onRefresh} className="text-xs px-2 py-1 rounded border border-border text-text-muted hover:bg-surface-raised">
          Refresh
        </button>
      </div>

      {loading && <div className="text-center text-text-muted py-10">Loading…</div>}
      {error && <div className="bg-danger/10 border border-danger/30 rounded-lg p-4 text-danger text-sm">{error.message}</div>}
      {!loading && !error && trees.length === 0 && (
        <div className="text-sm text-text-muted py-8">No context plugins configured yet. Create one in Contexts → New.</div>
      )}

      {!loading && !error && trees.length > 0 && (
        <div className="border border-border rounded-lg overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-surface-raised border-b border-border">
                <th className={th}>Plugin</th>
                <th className={th}>Tree / configuration</th>
                <th className={`${th} text-right`}>Contexts</th>
                <th className={th}>Last run</th>
                <th className={th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {trees.map((t) => (
                <PluginRow
                  key={keyOf(t)}
                  tree={t}
                  isBusy={busyKey === keyOf(t)}
                  onOpen={onOpenDetail}
                  onRun={onRunNow}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function PluginsPage() {
  const { authFetch } = useAuth();
  const [busy, setBusy] = useState(null);

  // Detail view — keyed by tree so it survives reloads; draft holds edits.
  const [selKey, setSelKey] = useState(null);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [detailNotice, setDetailNotice] = useState(null);
  const [detailError, setDetailError] = useState(null);

  const key = (t) => `${t.algorithmId}:${t.instanceKey}`;

  // Trees drive the page's loading/error. The plugin catalog is best-effort —
  // its absence never blocks the trees list, so its own error is ignored.
  const { data: trees, loading, error, reload: reloadTrees } = useFetch('/api/context-plugins/trees', {
    authFetch, initialData: [], transform: (d) => d.data || [],
  });
  const { data: plugins, reload: reloadPlugins } = useFetch('/api/context-plugins', {
    authFetch, initialData: [], transform: (d) => d.data || [],
  });
  const load = useCallback(() => { reloadTrees(); reloadPlugins(); }, [reloadTrees, reloadPlugins]);

  const selected = useMemo(() => trees.find((t) => key(t) === selKey) || null, [trees, selKey]);
  const meta = useMemo(() => plugins.find((p) => p.name === selected?.algo) || null, [plugins, selected]);

  const openDetail = (t) => {
    setSelKey(key(t));
    setDraft({ ...t.params });
    setConfirmRemove(false);
    setDetailNotice(null);
    setDetailError(null);
  };
  const closeDetail = () => { setSelKey(null); setConfirmRemove(false); };

  // Quick run from the list (unchanged params).
  const runNow = async (t) => {
    setBusy(key(t));
    try {
      await authFetch(`/api/context-plugins/${encodeURIComponent(t.algo)}/run`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...t.params, instanceKey: t.instanceKey }),
      });
      setTimeout(load, 1500);
    } finally {
      setBusy(null);
    }
  };

  // Re-run the selected tree with a given parameter set, reconciling in place
  // (same instanceKey → the runner updates the existing tree, keeping its id).
  const rerun = async (paramsToUse, label) => {
    setSaving(true); setDetailError(null); setDetailNotice(null);
    try {
      const res = await authFetch(`/api/context-plugins/${encodeURIComponent(selected.algo)}/run`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...paramsToUse, instanceKey: selected.instanceKey }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      setDetailNotice(`${label} — rebuilding the tree, refreshing shortly.`);
      setTimeout(load, 1600);
    } catch (e) {
      setDetailError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const removeTree = async () => {
    setRemoving(true); setDetailError(null);
    try {
      const res = await authFetch('/api/context-plugins/trees', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ algorithmId: selected.algorithmId, instanceKey: selected.instanceKey }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      closeDetail();
      load();
    } catch (e) {
      setDetailError(e.message);
      setRemoving(false);
    }
  };

  // ─── Detail view ───────────────────────────────────────────────────────────
  if (selected) {
    return (
      <PluginDetail
        selected={selected}
        meta={meta}
        draft={draft}
        onDraftChange={setDraft}
        saving={saving}
        removing={removing}
        confirmRemove={confirmRemove}
        setConfirmRemove={setConfirmRemove}
        notice={detailNotice}
        error={detailError}
        onClose={closeDetail}
        onRerun={rerun}
        onRemove={removeTree}
      />
    );
  }

  // ─── List view ───────────────────────────────────────────────────────────
  return (
    <PluginList
      trees={trees}
      loading={loading}
      error={error}
      busyKey={busy}
      keyOf={key}
      onRefresh={load}
      onOpenDetail={openDetail}
      onRunNow={runNow}
    />
  );
}
