// Context builder — "describe it": ask the local model for search terms.
//
// Optional: when the report generator is not deployed or not reachable the panel says
// so, and the analyst types the terms in the terms panel instead.

import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import { formatTiming, unavailableReason, warmStatusText } from '@ui/components/reports/ask/AskAssistant.text';
import { isWarmLoading, useElapsed, useModelWarmup } from '@ui/components/reports/ask/useAskWarmup';
import TurnBubble from '@ui/components/assistant/TurnBubble';
import { termsReplyText } from './recipeDraft';

const EXAMPLES = [
  'Alle groepen rond het inkoopproces',
  'Everything to do with our DevOps projects',
  'Groups for licences',
];

function TermsReply({ reply }) {
  return (
    <>
      <p>{termsReplyText(reply.terms)}</p>
      {reply.notes?.length > 0 && (
        <ul className="list-disc pl-5 text-text">
          {reply.notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}
    </>
  );
}

function Turn({ turn, isLast, busy, onAnswer }) {
  if (turn.role === 'user') return <TurnBubble role="user" text={turn.text} />;
  const r = turn.reply;
  return (
    <TurnBubble role="assistant">
      {r.kind === 'terms' && <TermsReply reply={r} />}
      {r.kind === 'clarify' && (
        <>
          <p>{r.question}</p>
          {isLast && (
            <div className="flex flex-wrap gap-2">
              {r.options.map(o => <Button key={o} variant="secondary" size="toolbar" disabled={busy} onClick={() => onAnswer(o)}>{o}</Button>)}
            </div>
          )}
        </>
      )}
      {r.kind === 'error' && <p className="text-danger">{r.message}</p>}
      <p className="text-xs text-text-muted">{formatTiming(r.timing)}</p>
    </TurnBubble>
  );
}

/**
 * @param {object} props
 * @param {object} props.conversation  useTermConversation()
 * @param {boolean} props.hasTerms     the draft already has terms (enables "suggest more")
 */
export default function DescribePanel({ conversation, hasTerms }) {
  const { authFetch } = useAuth();
  const { data: status, loading: statusLoading } = useFetch('/api/context-assistant/status', { authFetch });
  const warm = useModelWarmup(status, authFetch, '/api/context-assistant/warm');
  const { input, setInput, turns, busy, error, ask, suggestMore, question, awaitingAnswer } = conversation;
  const loading = isWarmLoading(warm);
  const elapsed = useElapsed(busy || loading);

  if (statusLoading) return null;
  if (!status?.available) {
    return (
      <p className="text-sm text-text-muted">
        The local model is not available ({unavailableReason(status)}). You can still type the search terms yourself below.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {turns.map((t, i) => <Turn key={i} turn={t} busy={busy} isLast={i === turns.length - 1} onAnswer={ask} />)}
      {busy && <p className="text-xs text-text-muted" aria-live="polite">Thinking… {elapsed}s{loading ? ' (the model is still loading)' : ''}</p>}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      <form className="space-y-2" onSubmit={e => { e.preventDefault(); ask(input); }}>
        <label htmlFor="ctx-question" className="sr-only">{awaitingAnswer ? 'Your answer' : 'Describe the context'}</label>
        <textarea id="ctx-question" rows={2} value={input} disabled={busy}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); } }}
          placeholder={awaitingAnswer ? 'Or type your own answer…' : 'e.g. all groups around the purchasing process, or everything to do with HAMIS'}
          className={inputClass('lg', 'w-full')} />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="toolbar" disabled={busy || !input.trim()}>Propose terms</Button>
          {hasTerms && question && (
            <Button variant="secondary" size="toolbar" disabled={busy} onClick={suggestMore}>Suggest more terms</Button>
          )}
          <span className="text-xs text-text-muted" aria-live="polite">{warmStatusText(warm, elapsed)}</span>
          {/* An example question is a suggestion, not the panel's action: the
              `pill` step the report assistant offers its examples at. */}
          {!hasTerms && turns.length === 0 && EXAMPLES.map(ex => (
            <Button key={ex} variant="secondary" size="pill" disabled={busy} onClick={() => ask(ex)}>{ex}</Button>
          ))}
        </div>
      </form>
    </div>
  );
}
