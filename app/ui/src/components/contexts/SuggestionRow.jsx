// ─── One suggested holder for a role ─────────────────────────────────────
// The dashed row under a role in the People block: "Suggested: <name>", why,
// and for someone who can edit contexts Confirm / Not this person / Choose
// someone else. Shared by the best guess (ContextBestGuess: a manager or owner
// of most members) and the interview suggestions (interviews/
// InterviewSuggestions: what an interviewee said), so both read the same.
// `note` is an extra line of context (the quote); `flag` a warning (a match to
// check). A reader sees the suggestion without the buttons.

import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';

export default function SuggestionRow({ testId, name, reason, note, flag, canWrite, busy, onConfirm, onReject, onChooseOther, error }) {
  return (
    <div data-testid={testId} className="flex flex-wrap items-center gap-1.5 rounded border border-dashed border-border bg-canvas px-2 py-1 text-xs text-text">
      <span><span className="font-semibold">Suggested:</span> {name}</span>
      {reason && <span className="text-text-muted">· {reason}</span>}
      {note && <span className="italic text-text">· {note}</span>}
      {flag && <Badge variant="warning">{flag}</Badge>}
      {canWrite && (
        <>
          <Button size="sm" onClick={onConfirm} disabled={busy}>Confirm</Button>
          <Button variant="subtle" size="sm" onClick={onReject} disabled={busy}>Not this person</Button>
          <Button variant="link" size="sm" onClick={onChooseOther}>Choose someone else</Button>
        </>
      )}
      {error && <span role="alert" className="text-danger">{error}</span>}
    </div>
  );
}
