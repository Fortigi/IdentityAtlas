// One turn of the assistant conversation: the analyst's message, or the model's
// reply (a clarifying question, a "did you mean …?", a report, or an error).

import ConfirmChoices from './ConfirmChoices';
import TurnBubble from '@ui/components/assistant/TurnBubble';
import Button from '@ui/components/ui/Button';
import { MUTED } from './AskAssistant.styles';
import { formatTiming } from './AskAssistant.text';

const BEST_GUESS = 'Use your best judgement and produce the report.';

function ClarifyReply({ reply, onAnswer, busy, isLast }) {
  return (
    <>
      <p>{reply.question}</p>
      {isLast && (
        <div className="flex flex-wrap gap-2">
          {reply.options.map(o => <Button key={o} variant="secondary" size="toolbar" disabled={busy} onClick={() => onAnswer(o)}>{o}</Button>)}
          <Button variant="secondary" size="toolbar" disabled={busy} onClick={() => onAnswer(BEST_GUESS)}>Use your best guess</Button>
        </div>
      )}
    </>
  );
}

function ReportReply({ reply }) {
  return (
    <>
      <p>I've updated the report definition{reply.repaired ? ' (after correcting my first attempt)' : ''} — check it below.</p>
      {reply.assumptions?.length > 0 && (
        <ul className="list-disc pl-5 text-text">
          {reply.assumptions.map((a, i) => <li key={i}>{a}</li>)}
        </ul>
      )}
    </>
  );
}

export default function Turn({ turn, onAnswer, onConfirm, busy, isLast }) {
  if (turn.role === 'user') return <TurnBubble role="user" text={turn.text} />;
  const r = turn.reply;
  return (
    <TurnBubble role="assistant">
      {r.kind === 'clarify' && <ClarifyReply reply={r} onAnswer={onAnswer} busy={busy} isLast={isLast} />}
      {r.kind === 'confirm' && (isLast
        ? <ConfirmChoices confirm={r.confirm} busy={busy} onChoose={choice => onConfirm(r, choice)} />
        : <p>{r.confirm.message}</p>)}
      {r.kind === 'chosen' && <p>Using “{r.name}”.</p>}
      {r.kind === 'report' && <ReportReply reply={r} />}
      {r.kind === 'decline' && <p>{r.reason || 'That is outside what this assistant does.'}</p>}
      {r.kind === 'error' && <p className="text-danger">{r.message}{r.errors?.length ? ` (${r.errors.join('; ')})` : ''}</p>}
      <p className={MUTED}>{formatTiming(r.timing)}</p>
    </TurnBubble>
  );
}
