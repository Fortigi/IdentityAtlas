import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import Button from '@ui/components/ui/Button';
import { requestLine } from './reviewSteps';

// ─── "You are asked to review this role" ─────────────────────────────────
// On top of a business role's Overview when a review campaign asks the
// signed-in person to review it (the `request` of
// /api/access-package/:id/composition-reviews). One button starts the review.
// Nothing shows for anyone who is not asked.

export default function ReviewRequestNotice({ roleId, onStart }) {
  const { authFetch } = useAuth();
  const { data } = useFetch(`/api/access-package/${encodeURIComponent(roleId)}/composition-reviews`, { authFetch });
  const request = data?.request;
  if (!request || data.canReview !== true) return null;
  return (
    <div role="status" data-testid="review-request-notice"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
      <p><span className="font-semibold">A review is waiting for you.</span> {requestLine(request)}</p>
      <Button size="toolbar" onClick={onStart}>Start the review</Button>
    </div>
  );
}
