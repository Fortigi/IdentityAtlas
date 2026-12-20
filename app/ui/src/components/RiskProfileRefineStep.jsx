// Step 2 of the Risk Profile wizard — review the generated profile JSON on the
// left and refine it through a chat transcript on the right. Each chat turn
// POSTs the full transcript; the profile updates silently while the assistant's
// reply explains what changed.
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import JsonViewer from './JsonViewer';
import Spinner from './Spinner';

export default function RiskProfileRefineStep({
  llmModel, scrapedSummary, profile, transcript, refining, elapsedSec,
  chatInput, setChatInput, handleRefine, setStepIdx,
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-text">Refine the profile</h3>
        <span className="text-xs text-text-muted">model: <code className="text-text">{llmModel}</code></span>
      </div>
      {scrapedSummary && scrapedSummary.length > 0 && (
        <div className="text-xs bg-surface-raised border border-border rounded p-2">
          <div className="font-medium mb-1 text-text">Scraped sources:</div>
          {scrapedSummary.map((s, i) => (
            <div key={i} className={s.ok ? 'text-success' : 'text-danger'}>
              {s.ok ? '✓' : '✗'} {s.url} {s.bytes ? `(${s.bytes} bytes)` : s.error || ''}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: profile JSON */}
        <div>
          <div className="text-xs font-medium mb-1 text-text">Current profile</div>
          <JsonViewer data={profile} />
        </div>
        {/* Right: chat */}
        <div className="flex flex-col">
          <div className="text-xs font-medium mb-1 text-text">Refinement chat</div>
          <div className="flex-1 border border-border rounded p-2 bg-surface max-h-96 overflow-auto space-y-2">
            {transcript.length === 0 && (
              <div className="text-xs text-text-muted">Ask the AI to adjust anything or ask a question: "drop NIS2 — we're US-only", "what software does this org use?", "add critical role for Customs Officer"…</div>
            )}
            {transcript.map((m, i) => (
              <div key={i} className={`text-xs ${m.role === 'user' ? 'text-text' : 'text-info'}`}>
                <span className="font-semibold">{m.role === 'user' ? 'You' : 'AI'}:</span> {m.content}
              </div>
            ))}
            {refining && (
              <div className="text-xs text-info flex items-center gap-2">
                <Spinner className="h-3 w-3" />
                <span className="font-semibold">AI:</span> <em>thinking… ({elapsedSec}s)</em>
              </div>
            )}
          </div>
          <div className="flex gap-2 mt-2">
            <input value={chatInput} onChange={e => setChatInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleRefine()} disabled={refining} placeholder="Ask for a change or a question…" aria-label="Ask for a change or a question" className={inputClass('lg', 'flex-1')} />
            <Button size="toolbar" onClick={handleRefine} disabled={!chatInput.trim() || refining}>
              {refining ? `${elapsedSec}s` : 'Send'}
            </Button>
          </div>
        </div>
      </div>

      <div className="flex justify-between pt-2">
        <Button variant="secondary" size="lg" onClick={() => setStepIdx(0)}>← Back</Button>
        <Button size="lg" onClick={() => setStepIdx(2)}>Looks good — save →</Button>
      </div>
    </div>
  );
}
