import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { useIsSharedView } from '@ui/contexts/SharedViewContext';
import { formatDate } from '@ui/utils/formatters';
import { changeText } from './accessModel';
import RoleSnapshot from './RoleSnapshot';
import ReviewWizard from './review/ReviewWizard';
import ReviewRecord from './review/ReviewRecord';
import { findingsCount, outcomeText, requestLine } from './review/reviewSteps';
import { useReviewRequests } from '@ui/contexts/ReviewRequestsContext';
import Button from '@ui/components/ui/Button';

// ─── Composition review of a business role ───────────────────────────────
// Somebody walks through the role step by step — who answers for it, its
// lifecycle, the permissions it contains — gives each step a verdict and signs
// (review/ReviewWizard). Every review is an object of its own, kept with who
// signed it, when, what they said per step and a snapshot of the role at that
// moment (RoleSnapshot), so the page shows what was reviewed, what was found and
// what changed since the last review. A review changes nothing on the role.
// When a review campaign asks the signed-in person (`request`), the page says so
// and the wizard asks the steps the campaign asks; signing answers the request.
// Data: /api/access-package/:id/composition-reviews (lib/businessRoleCompositionReview.js).

const CARD = 'rounded-lg border border-border bg-surface p-4';
const MUTED = 'text-xs text-text-muted';
const CLEAN = 'border-success/30 bg-success/10 text-success';
const FINDINGS = 'border-warning/30 bg-warning/10 text-warning';

const whoOf = (review) => review.reviewedByName || review.reviewedBy;

function Outcome({ steps }) {
  const clean = findingsCount(steps) === 0;
  return (
    <span data-testid="review-outcome" className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${clean ? CLEAN : FINDINGS}`}>
      Reviewed: {outcomeText(steps)}
    </span>
  );
}

function ReviewStatus({ summary, canWrite, onStart }) {
  const latest = summary.latestReview;
  const changed = latest && changeText(latest.changesSince);
  return (
    <section className={CARD} aria-label="Review status" data-testid="review-status">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {latest ? (
          <p className="text-sm text-text">
            <span className="mr-2"><Outcome steps={latest.steps} /></span>
            by <span className="font-medium">{whoOf(latest)}</span> on {formatDate(latest.reviewedAt)}.
          </p>
        ) : (
          <p className="text-sm text-text">Nobody has reviewed this role yet.</p>
        )}
        {canWrite && (
          <Button size="toolbar" onClick={onStart}>Review this role</Button>
        )}
      </div>
      {summary.request && canWrite && <p data-testid="review-request" className="mt-2 text-sm font-medium text-warning">{requestLine(summary.request)}</p>}
      {changed && <p role="alert" className="mt-2 rounded border border-warning/30 bg-warning/10 px-2 py-1 text-sm text-warning">{changed}</p>}
    </section>
  );
}

function History({ reviews }) {
  if (reviews.length === 0) return null;
  return (
    <section className={CARD} aria-label="Earlier reviews">
      <h3 className="mb-2 text-sm font-semibold text-text">Reviews</h3>
      <ul className="divide-y divide-border">
        {reviews.map(r => (
          <li key={r.id} className="space-y-2 py-3 first:pt-0 last:pb-0" data-testid="review">
            <p className={MUTED}>
              <span className="font-medium text-text">{whoOf(r)}</span> · {formatDate(r.reviewedAt)}
              <span className="ml-2"><Outcome steps={r.steps} /></span>
            </p>
            <ReviewRecord steps={r.steps} snapshot={r.snapshot} />
            {r.notes && (
              <div>
                <p className="text-xs font-medium text-text">General comments</p>
                <p className="whitespace-pre-wrap text-sm text-text">{r.notes}</p>
              </div>
            )}
            <details>
              <summary className="cursor-pointer text-xs font-medium text-info hover:underline">What was reviewed</summary>
              <div className="mt-2 rounded border border-border bg-surface-raised p-3"><RoleSnapshot snapshot={r.snapshot} /></div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}

const EMPTY = { reviews: [], current: null, latestReview: null, steps: [], verdicts: [] };

export default function BusinessRoleCompositionReview({ roleId, data, onOpenDetail, answersForRole = false, startReview = false }) {
  const { authFetch } = useAuth();
  // Read-only in a shared view, unless it is the owner's own page for a role they answer for.
  const readOnly = useIsSharedView() && !answersForRole;
  const url = `/api/access-package/${encodeURIComponent(roleId)}/composition-reviews`;
  const { data: loaded, loading, error, reload } = useFetch(url, { authFetch });
  // `startReview`: the page was asked to open straight on the wizard.
  const [reviewing, setReviewing] = useState(startReview);
  const { reload: reloadRequests } = useReviewRequests();

  async function save(body) {
    try {
      const r = await authFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) return (await r.json().catch(() => ({}))).error || `Could not save the review (HTTP ${r.status})`;
      setReviewing(false);
      reload();
      reloadRequests();
      return null;
    } catch (e) {
      return e.message || 'Could not save the review';
    }
  }

  if (loading && !loaded) return <p className={MUTED}>Loading the reviews…</p>;
  if (error) return <p role="alert" className="text-sm text-danger">The reviews could not be loaded: {error.message}</p>;
  const summary = loaded || EMPTY;
  // A campaign's request narrows the review to the steps it asks.
  const steps = summary.request?.steps?.length ? summary.request.steps : (summary.steps || []);
  // The API says who may review: the certification permission, or answering for
  // the role while that relative permission is on. Never in a shared view.
  const canWrite = summary.canReview === true && !readOnly && steps.length > 0;
  if (reviewing && canWrite) {
    return (
      <ReviewWizard roleId={roleId} data={data || {}} steps={steps} verdicts={summary.verdicts || []} current={summary.current}
        onSave={save} onCancel={() => setReviewing(false)} onOpenDetail={onOpenDetail} />
    );
  }
  return (
    <div className="space-y-4" data-testid="composition-review">
      <ReviewStatus summary={summary} canWrite={canWrite} onStart={() => setReviewing(true)} />
      <History reviews={summary.reviews} />
    </div>
  );
}
