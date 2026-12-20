import { useState } from 'react';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import { useContextClaims } from './claimsContext';
import { decisionsFor, isPersonContradiction, openContradictions, panelId, RULE_TITLES, withPeriod } from './contradiction.helpers';
import { periodLabel, sourceLabel } from './claims.helpers';

// ─── Contradictions — what an interview says against what we hold ────────
// A claim that only adds knowledge keeps the ordinary review. One that
// disagrees — "Lotte left" while the uploaded list still has her, another owner
// than the Accountable, another value than the attribute, two interviews that
// say different things — is shown here as a PAIR: the claim with its interview
// and quote (View in transcript), and beside it the fact it contradicts with its
// source (or the other claim). An analyst decides with an explicit choice; the
// choice is made by deciding the claim(s) (contradiction.helpers.js), so a
// decided one leaves this panel and shows on the Timeline as "Decided: …". A
// reader sees the open ones, without buttons. The API finds them
// (GET …/claims → contradictions); this only shows and decides.
//
// On a unit's page a contradiction about a person is decided on that person's
// row in People (Side and Choices are shared with its popover); this panel, in
// What we know, keeps the ones about the unit itself (`unitOnly`).


export function Side({ side, label, openTranscript }) {
  const c = side.kind === 'claim' ? side.claim : null;
  const period = c ? periodLabel(c) : '';
  return (
    <div className="space-y-1 rounded border border-border p-2" data-testid={`contradiction-${label}`}>
      <p className={`text-sm text-text${c?.status === 'proposed' ? ' italic' : ''}`}>{side.statement}</p>
      {c ? (
        <>
          <p className="text-xs text-text-muted">{sourceLabel(c)}{period ? ` · ${period}` : ''}</p>
          {c.quote && <blockquote className="border-l-2 border-border pl-2 text-xs italic text-text">{c.quote}</blockquote>}
          {openTranscript && c.interviewId && (
            <Button variant="link" size="sm" onClick={() => openTranscript(c.interviewId, c.id)}>View in transcript</Button>
          )}
        </>
      ) : (
        <p className="text-xs text-text-muted">Source: {side.source}</p>
      )}
    </div>
  );
}

export function Choices({ con, decide }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [askPeriod, setAskPeriod] = useState(null);
  const [period, setPeriod] = useState('');
  const choices = decisionsFor(con);
  if (choices.length === 0) return null;

  async function run(choice) {
    if (choice.needsPeriod && askPeriod !== choice.key) { setAskPeriod(choice.key); return; }
    setBusy(true); setError(null);
    for (const s of withPeriod(choice, period)) {
      const out = await decide(s.claim, s.body);
      if (!out.ok) { setBusy(false); if (!out.cancelled) setError(out.error); return; }
    }
    setBusy(false);
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-1.5">
        {choices.map((choice, i) => (
          <Button key={choice.key} variant={i === 0 ? 'primary' : 'subtle'} size="sm" disabled={busy}
            title={choice.hint || undefined} onClick={() => run(choice)}>{choice.label}</Button>
        ))}
      </div>
      {choices[0].hint && <p className="text-xs text-text-muted">{choices[0].hint}</p>}
      {askPeriod && (
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="text-xs text-text" htmlFor={`period-${con.id}`}>When was the interview's statement true?</label>
          <input id={`period-${con.id}`} className={inputClass('sm', 'w-40')} placeholder="e.g. until 2025" value={period} onChange={e => setPeriod(e.target.value)} />
          <Button size="sm" disabled={busy || !period.trim()}
            onClick={() => run(choices.find(c => c.key === askPeriod))}>Save</Button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export default function Contradictions({ unitOnly = false }) {
  const ctx = useContextClaims();
  const open = openContradictions(ctx?.contradictions).filter(c => !unitOnly || !isPersonContradiction(c));
  if (!ctx || open.length === 0) return null;
  return (
    <section id={panelId(ctx.contextId)} aria-label="Contradictions" className="space-y-2 rounded border border-warning/30 bg-warning/10 p-3">
      <h4 className="text-sm font-semibold text-warning">Contradictions ({open.length})</h4>
      <p className="text-xs text-warning">These statements disagree. {ctx.canWrite ? 'Decide which is right.' : 'An analyst decides which is right.'}</p>
      <ul className="space-y-3">
        {open.map(con => (
          <li key={con.id} className="space-y-1.5 rounded bg-surface p-2" data-testid="contradiction">
            <p className="text-xs font-medium text-text">{RULE_TITLES[con.rule] || con.rule}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Side side={con.claim} label="claim" openTranscript={ctx.openTranscript} />
              <Side side={con.other} label="other" openTranscript={ctx.openTranscript} />
            </div>
            {ctx.canWrite && <Choices con={con} decide={ctx.decide} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
