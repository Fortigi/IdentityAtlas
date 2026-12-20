import { useState } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import { useAuth } from '@ui/auth/AuthGate';
import { useDialog } from '@ui/components/dialogContext';
import CopyButton from '@ui/components/CopyButton';
import { Section } from './adminUi';
import { WorkbookIcon, WarningIcon } from './adminIcons';
export default function PowerQueryExportSection() {
  const { authFetch } = useAuth();
  const dialog = useDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [newToken, setNewToken] = useState(null); // plaintext shown once
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');

  const { data: tokens, loading, reload: refresh } = useFetch('/api/admin/read-tokens', {
    authFetch, initialData: [], onError: (e) => setError(e.message),
  });

  async function downloadWorkbook() {
    setError(null);
    setBusy(true);
    try {
      const r = await authFetch('/api/admin/data-export/workbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || 'Workbook generation failed');
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `IdentityAtlas-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function createTokenOnly() {
    if (!name.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const r = await authFetch('/api/admin/read-tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || 'Token creation failed');
      }
      const data = await r.json();
      setNewToken(data.token);  // plaintext, shown once
      setShowCreate(false);
      setName('');
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id) {
    if (!(await dialog.confirm({ message: 'Revoke this token? Workbooks using it will stop refreshing immediately.', confirmLabel: 'Revoke', danger: true }))) return;
    setBusy(true);
    try {
      const r = await authFetch(`/api/admin/read-tokens/${id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error('Revoke failed');
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function fmtDate(s) { return s ? new Date(s).toLocaleString() : '—'; }

  return (
    <Section title="Excel Power Query Workbook" icon={<WorkbookIcon />}>
      <div className="space-y-4 text-sm">
        <p className="text-text">
          Download a pre-configured Excel workbook with Power Query M code for every
          object type (Users, Resources, Assignments, etc). The workbook includes a
          read-only API token so refreshing the data on any user's machine just
          requires opening the file.
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={downloadWorkbook}
            disabled={busy}
            className="px-4 py-2 rounded text-sm font-medium text-on-accent bg-primary hover:bg-primary-hover disabled:opacity-50"
          >
            {busy ? 'Generating…' : 'Generate token & download workbook'}
          </button>
          <button
            onClick={() => { setShowCreate(true); setNewToken(null); }}
            disabled={busy}
            className="px-4 py-2 rounded text-sm font-medium text-info bg-surface border border-info/40 hover:bg-info/10 disabled:opacity-50"
          >
            Create token only…
          </button>
        </div>

        {showCreate && (
          <div className="flex items-center gap-2 p-3 bg-surface-raised border border-border rounded">
            <input
              type="text"
              autoFocus
              value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && createTokenOnly()}
              placeholder="Token name (e.g. 'PowerBI prod report')"
              className="px-2 py-1 border border-border rounded text-sm flex-1"
            />
            <button
              onClick={createTokenOnly}
              disabled={!name.trim() || busy}
              className="px-3 py-1 rounded text-sm font-medium text-on-accent bg-primary hover:bg-primary-hover disabled:opacity-50"
            >
              Create
            </button>
            <button
              onClick={() => { setShowCreate(false); setName(''); }}
              className="px-2 py-1 rounded text-sm text-text-muted hover:bg-border"
            >
              Cancel
            </button>
          </div>
        )}

        {newToken && (
          <div className="p-3 bg-warning/10 border border-warning/30 rounded">
            <p className="font-medium text-warning mb-1 flex items-center gap-1.5">
              <WarningIcon className="w-4 h-4 shrink-0" />
              Copy this token now — it will not be shown again
            </p>
            <code className="block p-2 bg-surface border border-warning/30 rounded text-xs break-all font-mono">{newToken}</code>
            <CopyButton
              text={newToken}
              label="Copy to clipboard"
              className="mt-2 px-3 py-1 rounded text-xs font-medium text-warning bg-surface border border-warning/30 hover:bg-warning/10"
            />
            <button
              onClick={() => setNewToken(null)}
              className="mt-2 ml-2 px-3 py-1 rounded text-xs text-warning hover:bg-warning/10"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="p-2 bg-danger/10 border border-danger/30 rounded text-danger text-xs">
            {error}
          </div>
        )}

        <div>
          <h4 className="font-medium text-text mb-2">Existing tokens</h4>
          {loading ? (
            <p className="text-text-muted text-xs">Loading…</p>
          ) : tokens.length === 0 ? (
            <p className="text-text-muted text-xs">No tokens issued yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border border-border rounded overflow-hidden">
                <thead className="bg-surface-raised">
                  <tr className="text-left">
                    <th className="px-2 py-1 font-medium text-text">Name</th>
                    <th className="px-2 py-1 font-medium text-text">Prefix</th>
                    <th className="px-2 py-1 font-medium text-text">Created</th>
                    <th className="px-2 py-1 font-medium text-text">Last used</th>
                    <th className="px-2 py-1 font-medium text-text">Status</th>
                    <th className="px-2 py-1"></th>
                  </tr>
                </thead>
                <tbody>
                  {tokens.map(t => (
                    <tr key={t.id} className="border-t border-border">
                      <td className="px-2 py-1 text-text">{t.name}</td>
                      <td className="px-2 py-1 font-mono text-text-muted">{t.tokenPrefix}…</td>
                      <td className="px-2 py-1 text-text-muted">{fmtDate(t.createdAt)}</td>
                      <td className="px-2 py-1 text-text-muted">{fmtDate(t.lastUsedAt)}</td>
                      <td className="px-2 py-1">
                        {t.revoked
                          ? <span className="px-1.5 py-0.5 rounded text-3xs bg-border text-text">Revoked</span>
                          : t.expiresAt && new Date(t.expiresAt) < new Date()
                            ? <span className="px-1.5 py-0.5 rounded text-3xs bg-border text-text">Expired</span>
                            : <span className="px-1.5 py-0.5 rounded text-3xs bg-success/10 text-success">Active</span>}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {!t.revoked && (
                          <button
                            onClick={() => revoke(t.id)}
                            className="px-2 py-0.5 rounded text-2xs text-danger hover:bg-danger/10 border border-danger/30"
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}