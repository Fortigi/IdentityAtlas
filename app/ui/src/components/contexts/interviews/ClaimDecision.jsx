import { useState } from 'react';
import Button from '@ui/components/ui/Button';
import { needsPerson } from './claims.helpers';

// ─── Confirm / Reject one proposed claim, where the claim is shown ────────
// The transcript view's claim card and a person's claim popover on the People
// overview both decide here, through the ClaimsProvider's decide() (which asks
// before replacing an Accountable). A role claim that would set a role but names
// nobody we hold cannot be confirmed in one click: the review list asks who was
// meant. Nothing for a claim already decided. `label` names the claim for a
// screen reader ("Confirm: Ann Example — architect").

export default function ClaimDecision({ claim, decide, label }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (claim.status !== 'proposed' || !decide) return null;
  if (needsPerson(claim)) return <p className="text-xs text-text-muted">Choose who this is about in the review list.</p>;

  async function run(status) {
    setBusy(true); setError(null);
    const out = await decide(claim, { status });
    setBusy(false);
    if (!out.ok && !out.cancelled) setError(out.error);
  }

  return (
    <div className="space-y-1">
      <div className="flex gap-1.5">
        <Button size="sm" disabled={busy} onClick={() => run('confirmed')}
          ariaLabel={label ? `Confirm: ${label}` : undefined}>Confirm</Button>
        <Button variant="subtle" size="sm" disabled={busy} onClick={() => run('rejected')}
          ariaLabel={label ? `Reject: ${label}` : undefined}>Reject</Button>
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
