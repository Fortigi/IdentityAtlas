// Step 5 of the Risk Profile wizard — kick off a scoring run against the saved
// classifiers and poll its progress. Scoring can also be run later from the
// Risk Scoring page, so this step is optional.

import Button from '@ui/components/ui/Button';

// Status → text colour. Completed is the success token, failed the danger one,
// everything in between (queued / running) stays on the interactive info token.
const STATUS_CLASS = {
  completed: 'text-success',
  failed: 'text-danger',
};
const statusClass = (status) => STATUS_CLASS[status] || 'text-info';
const isTerminal = (status) => status === 'completed' || status === 'failed';

export default function RiskProfileScoringStep({
  scoring, scoringRun, scoringError, handleStartScoring, onSaved, onClose,
}) {
  const done = () => { onSaved?.(); onClose(); };
  return (
    <div className="space-y-4 max-w-lg">
      <h3 className="text-base font-semibold text-text">Run scoring</h3>
      <p className="text-sm text-text-muted">
        This applies the saved classifiers to every Principal and Resource and writes the results to the RiskScores table.
        You can also run it later from the Risk Scoring page.
      </p>
      {!scoringRun && !scoring && (
        <div className="flex gap-2">
          <Button size="lg" onClick={handleStartScoring}>Run scoring now</Button>
          <Button variant="secondary" size="lg" onClick={done}>Done</Button>
        </div>
      )}
      {scoringError && <div className="text-sm text-danger">{scoringError}</div>}
      {scoringRun && (
        <div className="space-y-2">
          <div className="text-sm text-text">
            Status: <span className={`font-semibold ${statusClass(scoringRun.status)}`}>{scoringRun.status}</span>
            {scoringRun.step && <span className="text-text-muted"> · {scoringRun.step}</span>}
          </div>
          <div className="w-full bg-surface-raised rounded h-2">
            <div className="bg-primary h-2 rounded transition-all" style={{ width: `${scoringRun.pct || 0}%` }} />
          </div>
          <div className="text-xs text-text-muted">{scoringRun.scoredEntities || 0} / {scoringRun.totalEntities || '?'} entities</div>
          {scoringRun.errorMessage && <div className="text-sm text-danger">{scoringRun.errorMessage}</div>}
          {isTerminal(scoringRun.status) && (
            <Button size="lg" onClick={done}>Done</Button>
          )}
        </div>
      )}
    </div>
  );
}
