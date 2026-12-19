import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import ChoiceCard from './ChoiceCard';
import { DECISIONS, DECISION_INFO, decisionsVerdict, suggestionText } from './improvementSteps';

// ─── The improvements step of the review wizard ──────────────────────────
// What role mining suggests for the role, each with how sure it is and why, and
// the reviewer's decision on each: propose it, not for this role, or "I do not
// understand". When nothing is suggested the step says so plainly: role mining
// shows only what it is at least 95% sure of, and found nothing that sure.

const MUTED = 'text-sm text-text-muted';
const BOX = 'rounded-lg border border-border bg-surface p-4';

export function ConfidenceChip({ confidence }) {
  return <Badge variant="info" className="whitespace-nowrap">{`${confidence}% sure`}</Badge>;
}

function Nothing({ found }) {
  const few = found.holderCount < found.thresholds?.holders;
  return (
    <div className={BOX} data-testid="improvements-none">
      <p className="text-sm font-medium text-text">Role mining found no improvements for this role.</p>
      <p className={`${MUTED} mt-1`}>
        It suggests only what it is at least {found.thresholds?.confidence ?? 95}% sure of: a permission everyone who holds the role has and
        nobody else has, a new permission that comes close to that, or, for a role handed out by hand, a rule that would hand it out to
        exactly the right people. Nothing came that close.
      </p>
      {few && <p className={`${MUTED} mt-1`}>With fewer than {found.thresholds.holders} people holding the role there is too little to go on.</p>}
    </div>
  );
}

function Suggestion({ suggestion, decision, onDecide }) {
  const { title, why } = suggestionText(suggestion);
  return (
    <fieldset aria-label={title} className={`${BOX} space-y-3`} data-testid={`suggestion-${suggestion.key}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-semibold text-text">{title}</p>
        <ConfidenceChip confidence={suggestion.confidence} />
      </div>
      <p className="text-sm text-text">{why}</p>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {DECISIONS.map(d => (
          <ChoiceCard key={d} name={`decision-${suggestion.key}`} value={d} checked={decision === d} onChange={() => onDecide(d)}>
            {DECISION_INFO[d].label}
          </ChoiceCard>
        ))}
      </div>
    </fieldset>
  );
}

export default function ImprovementsStep({ found, loading, error, onRetry, answer, onChange }) {
  if (loading || (!found && !error)) return <p className={MUTED}>Role mining is looking for improvements…</p>;
  if (error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger">
        Could not look for improvements.
        <Button variant="danger" size="filter" onClick={onRetry}>Try again</Button>
      </div>
    );
  }
  const verdict = decisionsVerdict(answer.decisions);
  const asks = Object.values(answer.decisions).includes('notUnderstood');
  const decide = (key, decision) => onChange({ ...answer, decisions: { ...answer.decisions, [key]: decision } });
  return (
    <div className="space-y-3">
      {found.suggestions.length === 0 ? <Nothing found={found} /> : found.suggestions.map(s => (
        <Suggestion key={s.key} suggestion={s} decision={answer.decisions[s.key]} onDecide={d => decide(s.key, d)} />
      ))}
      {found.declinedBefore > 0 && (
        <p className={MUTED}>
          {found.declinedBefore === 1 ? '1 suggestion was' : `${found.declinedBefore} suggestions were`} declined in the last review and {found.declinedBefore === 1 ? 'is' : 'are'} not asked again.
        </p>
      )}
      {verdict !== 'good' && (
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-text">
            {asks ? 'What is your question?' : 'Anything to add about what you propose? (optional)'}
          </span>
          <textarea value={answer.remark} onChange={e => onChange({ ...answer, remark: e.target.value })} rows={3} maxLength={4000}
            className={inputClass('md', 'w-full')} />
        </label>
      )}
    </div>
  );
}
