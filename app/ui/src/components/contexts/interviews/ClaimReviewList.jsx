import { useState } from 'react';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import ChoosePersonModal from './ChoosePersonModal';
import { KIND_LABELS, byRelevance, claimLine, isLowConfidence, isUncertainMatch, needsPerson, periodLabel, sourceLabel } from './claims.helpers';

// ─── Claims waiting for review ───────────────────────────────────────────
// One row per proposed claim: its kind, who it is about (flagged when the match
// needs a look), what it says and its period, the quote (open it to read, or
// "In transcript" to see it where it was said) and the interview. Confirm /
// Edit / Reject. Edit changes the value and the period as said, and confirms
// the edited claim. A role claim that would set a role but names nobody known
// asks who was meant before confirming. `decide` is the ClaimsProvider's: it
// asks before replacing an Accountable.
//
// What matters for access comes first; the less relevant claims (relevance
// 'low') wait folded under "Less relevant (n)". Two bulk actions clear the
// noise in one request each: "Reject all less relevant" and "Reject all
// descriptions" (rejectMany, the provider's).


function ClaimRow({ claim, decide, openTranscript }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(claim.value);
  const [periodText, setPeriodText] = useState(claim.periodText || '');
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function run(body) {
    setBusy(true); setError(null);
    const out = await decide(claim, body);
    setBusy(false);
    if (!out.ok && !out.cancelled) setError(out.error);
    return out.ok;
  }

  const period = periodLabel(claim);
  return (
    <li className="space-y-1 py-2" data-testid="claim-review-row">
      <div className="flex flex-wrap items-baseline gap-2 text-sm text-text">
        <Badge>{KIND_LABELS[claim.claimKind]}</Badge>
        <span>{claimLine(claim)}</span>
        {period && <span className="text-xs text-text-muted">{period}</span>}
        {claim.roleSuggestion && <Badge variant="info">→ {claim.roleSuggestion}</Badge>}
        {isUncertainMatch(claim) && <Badge variant="warning">check the person</Badge>}
        {isLowConfidence(claim) && <Badge variant="warning">unsure — read the quote</Badge>}
      </div>
      {claim.quote && (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <details className="text-xs text-text">
            <summary className="cursor-pointer text-text-muted">Quote · {sourceLabel(claim)}</summary>
            <blockquote className="mt-1 border-l-2 border-border pl-2 italic">{claim.quote}</blockquote>
          </details>
          {openTranscript && (
            <Button variant="link" size="sm" onClick={() => openTranscript(claim.interviewId, claim.id)}
              ariaLabel={`Show “${claim.quote}” in the transcript`}>In transcript</Button>
          )}
        </div>
      )}
      {!claim.quote && <p className="text-xs text-text-muted">{sourceLabel(claim)}</p>}
      {editing ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="sr-only" htmlFor={`claim-value-${claim.id}`}>Value</label>
          <input id={`claim-value-${claim.id}`} className={inputClass('sm', 'min-w-48 flex-1')} value={value} onChange={e => setValue(e.target.value)} />
          <label className="sr-only" htmlFor={`claim-period-${claim.id}`}>Period</label>
          <input id={`claim-period-${claim.id}`} className={inputClass('sm', 'w-32')} placeholder="period, as said" value={periodText} onChange={e => setPeriodText(e.target.value)} />
          <Button size="sm" disabled={busy || !value.trim()} onClick={() => run({ status: 'edited', value, periodText: periodText || null })}>Save and confirm</Button>
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {needsPerson(claim)
            ? <Button size="sm" disabled={busy} onClick={() => setChoosing(true)}>Choose who and confirm</Button>
            : <Button size="sm" disabled={busy} onClick={() => run({ status: 'confirmed' })}>Confirm</Button>}
          <Button variant="subtle" size="sm" disabled={busy} onClick={() => setEditing(true)}>Edit</Button>
          <Button variant="subtle" size="sm" disabled={busy} onClick={() => run({ status: 'rejected' })}>Reject</Button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {choosing && (
        <ChoosePersonModal claim={claim} title="Who is this about?" onClose={() => setChoosing(false)}
          onPick={p => run({ status: 'confirmed', principalId: p.id })} error={error} />
      )}
    </li>
  );
}

function BulkActions({ low, descriptions, rejectMany }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!rejectMany || (low === 0 && descriptions === 0)) return null;
  async function run(filter) {
    setBusy(true); setError(null);
    const out = await rejectMany(filter);
    setBusy(false);
    if (!out.ok) setError(out.error);
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {low > 0 && <Button variant="subtle" size="sm" disabled={busy} onClick={() => run({ relevance: 'low' })}>Reject all less relevant ({low})</Button>}
      {descriptions > 0 && <Button variant="subtle" size="sm" disabled={busy} onClick={() => run({ kind: 'description' })}>Reject all descriptions ({descriptions})</Button>}
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  );
}

export default function ClaimReviewList({ claims, decide, rejectMany, openTranscript }) {
  if (claims.length === 0) return null;
  const { high, low } = byRelevance(claims);
  const descriptions = claims.filter(c => c.claimKind === 'description').length;
  const row = (c) => <ClaimRow key={c.id} claim={c} decide={decide} openTranscript={openTranscript} />;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-semibold text-text">To review ({claims.length})</h4>
      </div>
      <BulkActions low={low.length} descriptions={descriptions} rejectMany={rejectMany} />
      {high.length > 0 && <ul aria-label="Claims to review" className="divide-y divide-border">{high.map(row)}</ul>}
      {low.length > 0 && (
        <details className="rounded border border-border px-2" data-testid="less-relevant">
          <summary className="cursor-pointer py-1 text-xs text-text-muted">Less relevant ({low.length})</summary>
          <ul aria-label="Less relevant claims" className="divide-y divide-border">{low.map(row)}</ul>
        </details>
      )}
    </div>
  );
}
