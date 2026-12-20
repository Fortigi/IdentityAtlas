import { useEffect, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import { useDialog } from '@ui/components/dialogContext';
import ManualClaimForm from './ManualClaimForm';
import { extractionLabel, sourceLabel, SOURCE_KIND_LABELS } from './claims.helpers';

// ─── The sources added to this context (analysts only) ───────────────────
// Everything added through "Add information": an interview, a file, a list,
// pasted text (the API's sourceKind; the records are ContextInterviews). Each
// row: what kind, who it is from (or who added it), when, the file, how far the
// model got (the message says what it left out or why it failed), its claim
// counts, and: View (the text with what was taken from it highlighted —
// TranscriptPanel), Read again (retry the model), Add claim (by hand — always
// there, with or without a model), Delete (its claims go; what confirmed claims
// changed stays). A source added on another unit that makes claims about this
// unit's people is listed too, "added on <that unit>", with View only.

const CAN_RETRY = new Set(['done', 'failed', 'pending']);

// The status line; while a run goes on it ticks, so a long one says how long.
function ExtractionStatus({ interview }) {
  const [now, setNow] = useState(() => Date.now());
  const running = interview.extractionStatus === 'running';
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [running]);
  return <span className="text-xs text-text" data-testid="extraction-status">{extractionLabel(interview, now)}</span>;
}

// "Ann Example · 2026-10-01 · talk.vtt" — who and when; the file when there is one.
function whoAndWhen(iv) {
  const kind = iv.sourceKind ?? 'interview';
  const who = kind === 'interview' ? iv.intervieweeName : `added by ${iv.intervieweeName}`;
  return [who, iv.interviewedAt, kind === 'text' ? null : iv.fileName].filter(Boolean).join(' · ');
}

// Read again, Add claim, Delete: only on the unit the source was added to.
function OwnSourceActions({ iv, onRetry, onAdd, onRemove }) {
  return (
    <>
      {CAN_RETRY.has(iv.extractionStatus) && <Button variant="link" size="sm" onClick={() => onRetry(iv)}>Read again</Button>}
      <Button variant="link" size="sm" onClick={() => onAdd(iv)}>Add claim</Button>
      <Button variant="link" size="sm" onClick={() => onRemove(iv)}>Delete</Button>
    </>
  );
}

export default function SourcesList({ contextId, interviews, onChanged, onViewTranscript }) {
  const { authFetch } = useAuth();
  const dialog = useDialog();
  const [adding, setAdding] = useState(null);
  const [error, setError] = useState(null);

  async function call(url, init, okStatuses) {
    setError(null);
    const r = await authFetch(url, init);
    if (!okStatuses.includes(r.status)) {
      const body = await r.json().catch(() => ({}));
      setError(body.error || `HTTP ${r.status}`);
      return;
    }
    onChanged();
  }

  const retry = (iv) => call(`/api/contexts/${contextId}/interviews/${iv.id}/extract`, { method: 'POST' }, [202]);

  async function remove(iv) {
    const ok = await dialog.confirm({
      title: 'Delete source',
      message: `Delete the ${sourceLabel(iv)} and the claims it made? What confirmed claims already changed stays.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok) await call(`/api/contexts/${contextId}/interviews/${iv.id}`, { method: 'DELETE' }, [204]);
  }

  if (interviews.length === 0) return <p className="text-sm text-text-muted">Nothing added yet.</p>;
  return (
    <div>
      <ul aria-label="Sources" className="divide-y divide-border">
        {interviews.map(iv => (
          <li key={iv.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 text-sm text-text" data-testid="source-row">
            <Badge>{SOURCE_KIND_LABELS[iv.sourceKind ?? 'interview']}</Badge>
            <span className="text-sm">{whoAndWhen(iv)}</span>
            {iv.filedUnderId && <span className="text-xs text-text-muted" data-testid="filed-under">added on {iv.filedUnderName}</span>}
            <ExtractionStatus interview={iv} />
            <span className="text-xs text-text-muted">
              {iv.proposed ?? 0} to review · {iv.confirmed ?? 0} confirmed{iv.filedUnderId ? ' about this unit’s people' : ''}
            </span>
            {onViewTranscript && (
              <Button variant="link" size="sm" onClick={() => onViewTranscript(iv.id)} ariaLabel={`View the ${sourceLabel(iv)}`}>View</Button>
            )}
            {!iv.filedUnderId && <OwnSourceActions iv={iv} onRetry={retry} onAdd={setAdding} onRemove={remove} />}
            {iv.extractionMessage && <p className="w-full text-xs text-text-muted">{iv.extractionMessage}</p>}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {adding && <ManualClaimForm contextId={contextId} interview={adding} onAdded={onChanged} onClose={() => setAdding(null)} />}
    </div>
  );
}
