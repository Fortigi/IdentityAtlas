import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import Button from '@ui/components/ui/Button';
import ErrorBox from '@ui/components/ui/ErrorBox';
import Modal from '@ui/components/ui/Modal';
import Notice from '@ui/components/ui/Notice';

// Set the owners of many business roles from one list: choose a file, see what
// would change, then apply. Nothing is written before Apply.

const OWNER_TEMPLATE = 'Business role;Accountable;Responsible\nExample role;anna@example.com;bram@example.com | carla@example.com\n';

const ACTION_TEXT = {
  set: 'will be set', replace: 'will replace the current one', add: 'will be added', same: 'already set',
  kept: 'kept: someone chose another person by hand', unmatched: 'no account found', tooMany: 'only one Accountable per role',
};
const PROBLEM = new Set(['unmatched', 'tooMany']);

async function post(authFetch, step, file) {
  const form = new FormData();
  form.append('file', file);
  const r = await authFetch(`/api/business-roles/owners/import/${step}`, { method: 'POST', body: form });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body;
}

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([OWNER_TEMPLATE], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'business-role-owners.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function PlanRow({ row }) {
  if (row.problem) {
    return <li className="py-1 text-danger">Line {row.line}: {row.businessRole || '(empty)'}: {row.problem}</li>;
  }
  return (
    <li className="py-1 text-text">
      <span className="font-medium">{row.businessRoleName}</span>
      <ul className="ml-3">
        {row.changes.map(c => (
          <li key={`${c.role}|${c.value}`} className={PROBLEM.has(c.action) ? 'text-danger' : 'text-text'}>
            {c.role}: {c.displayName || c.value}, {ACTION_TEXT[c.action]}
          </li>
        ))}
      </ul>
    </li>
  );
}

function Preview({ plan }) {
  const { summary, rows, nearMatches = [] } = plan;
  return (
    <div className="space-y-2" data-testid="owner-import-preview">
      <p className="text-text">
        {summary.toWrite} to write across {summary.roles} roles, {summary.unchanged} unchanged, {summary.kept} kept, {summary.problems} with a problem.
      </p>
      {nearMatches.length > 0 && (
        <Notice variant="warning">
          <span className="font-medium">Matched on a similar name, please check:</span>
          {nearMatches.map(n => <span key={n.value} className="block">{n.value} → {n.matched}</span>)}
        </Notice>
      )}
      <ul className="max-h-64 divide-y divide-border overflow-auto rounded border border-border px-2">
        {rows.map(row => <PlanRow key={row.line} row={row} />)}
      </ul>
    </div>
  );
}

export default function BusinessRoleOwnerImport({ onClose }) {
  const { authFetch } = useAuth();
  const [file, setFile] = useState(null);
  const [plan, setPlan] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function run(step, done) {
    setBusy(true);
    setError(null);
    try {
      done(await post(authFetch, step, file));
    } catch (e) {
      setError(e.message || 'The list could not be read');
    } finally {
      setBusy(false);
    }
  }

  function choose(e) {
    setFile(e.target.files?.[0] ?? null);
    setPlan(null);
    setResult(null);
    setError(null);
  }

  return (
    <Modal title="Import business role owners" subtitle="A CSV or Excel list with the columns Business role, Accountable and Responsible." onClose={onClose} width={560} dismissOnBackdrop={false}>
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <input type="file" accept=".csv,.txt,.xlsx" aria-label="Owner list" onChange={choose} className="text-text" />
          <Button variant="link" size="sm" onClick={downloadTemplate}>Download template</Button>
        </div>
        <p className="text-text-muted">Name people by e-mail, employee id or display name. Separate several with ; or |.</p>
        {plan && !result && <Preview plan={plan} />}
        {result && (
          <p role="status" className="text-text">
            {result.written} owners written{result.kept ? `, ${result.kept} kept` : ''}.
          </p>
        )}
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={busy}>{result ? 'Close' : 'Cancel'}</Button>
          {!result && !plan && <Button onClick={() => run('preview', setPlan)} disabled={!file || busy}>Preview</Button>}
          {!result && plan && <Button onClick={() => run('apply', setResult)} disabled={busy || plan.summary.toWrite === 0}>Apply</Button>}
        </div>
      </div>
    </Modal>
  );
}
