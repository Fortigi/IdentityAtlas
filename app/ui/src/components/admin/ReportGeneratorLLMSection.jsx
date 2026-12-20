// PROTOTYPE — Admin → Experimental, under Custom reports: status of the local model
// behind the report generator (and the other assistants that use it).
//
// Separate from the cloud LLM provider risk scoring uses (Admin → Risk Scoring LLM):
// the report generator only talks to
// the model server running next to Identity Atlas, so no question or data leaves the
// deployment. The model is chosen per release — there is nothing to pick here.

import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';

export default function ReportGeneratorLLMSection() {
  const { authFetch } = useAuth();
  const { data, loading, error, reload } = useFetch('/api/admin/nl-reports/config', { authFetch });
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const res = await authFetch('/api/nl-reports/warm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      if (body.state === 'preparing') {
        setResult({ kind: 'ok', text: body.message });
        return;
      }
      setResult({
        kind: 'ok',
        text: body.restored === false
          ? `Ready in ${(body.ms / 1000).toFixed(0)} s — the prompt was read and saved; the next cold start restores it.`
          : `Ready in ${(body.ms / 1000).toFixed(1)} s${body.restored ? ' (saved prompt restored)' : ''}.`,
      });
      reload();
    } catch (e) {
      setResult({ kind: 'err', text: e.message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <h3 className="mb-1 text-base font-semibold text-text">
        Local LLM for report generator
        <span className="ml-2 rounded bg-warning/10 px-1.5 py-0.5 align-middle text-xs font-medium text-warning">prototype</span>
      </h3>
      <p className="mb-4 text-sm text-text-muted">
        Turns a report described in plain language into a report definition. It runs on a model server next to
        Identity Atlas — questions never leave this deployment, and the model never sees your data.
      </p>

      {loading && <p className="text-sm text-text-muted">Loading…</p>}
      {error && <p className="text-sm text-danger">Could not load the report generator status: {error.message}</p>}

      {data && (
        <dl className="mb-4 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-text-muted">Status</dt>
          <dd className={data.reachable ? 'text-success' : 'text-danger'}>
            {data.reachable ? 'Model server reachable' : 'Model server not reachable — reports can still be built by hand'}
          </dd>
          <dt className="text-text-muted">Model</dt>
          <dd className="text-text">
            {data.model || '—'}
            {data.fixed && <span className="ml-2 text-xs text-text-muted">chosen by this release</span>}
          </dd>
        </dl>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={test} disabled={testing || !data?.reachable}
          className="rounded bg-border px-3 py-1.5 text-sm font-medium text-text hover:bg-border disabled:opacity-50">
          {testing ? 'Testing…' : 'Test'}
        </button>
        {result && (
          <span role="status" className={result.kind === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}>
            {result.text}
          </span>
        )}
      </div>
    </div>
  );
}
