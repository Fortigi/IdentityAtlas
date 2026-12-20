import { useState } from 'react';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import { byLine, statusMeta } from './adjustTree.helpers';

// The Adjustments tab: every change made on top of the tree from the source,
// newest first (the API's order), with its status, who made it, when and why.
// Undo takes one change back and the tree is rebuilt without it; Redo puts an
// undone change back. A change that needs a decision shows the API's
// suggestion with Follow (point it there) and Remove.

// A status's tone as a shared Badge variant, so the pill of an adjustment and
// a status pill anywhere else in the app are the same pill.
const PILL_VARIANT = { ok: 'success', warn: 'warning', bad: 'danger', neutral: 'neutral' };

export default function AdjustmentsPanel({ adjustments, editable, onUndo, onRedo, onFollow }) {
  return (
    <div className="space-y-3">
      <h2 className="text-base font-semibold text-text">Adjustments</h2>
      <p className="text-xs text-text-muted">
        Every change made on top of the tree from the source. They are applied again after every refresh. Undo removes one change, and the tree is rebuilt without it.
      </p>
      {adjustments.length === 0
        ? <p className="text-sm text-text-muted">No adjustments yet. This tree is exactly as the source has it.</p>
        : (
          <ul className="divide-y divide-border">
            {adjustments.map(a => <Entry key={a.id} adj={a} editable={editable} onUndo={onUndo} onRedo={onRedo} onFollow={onFollow} />)}
          </ul>
        )}
    </div>
  );
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = (fn) => async () => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };
  return { busy, run };
}

function Entry({ adj, editable, onUndo, onRedo, onFollow }) {
  const { busy, run } = useBusy();
  const meta = statusMeta(adj.status);
  const reverted = adj.status === 'reverted';
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 py-2">
      <p className={`text-sm font-medium ${reverted ? 'text-text-muted line-through' : 'text-text'}`}>{adj.description}</p>
      <div className="row-span-3 flex flex-col items-end gap-1">
        <Badge variant={PILL_VARIANT[meta.tone]} className="whitespace-nowrap">{meta.label}</Badge>
        {editable && (reverted
          ? <Button variant="ghostInfo" size="heading" disabled={busy} onClick={run(() => onRedo(adj))} ariaLabel={`Redo: ${adj.description}`}>Redo</Button>
          : <Button variant="ghostInfo" size="heading" disabled={busy} onClick={run(() => onUndo(adj))} ariaLabel={`Undo: ${adj.description}`}>Undo</Button>)}
      </div>
      <p className="text-xs text-text-muted">
        {byLine(adj)}{adj.reason && <> · “{adj.reason}”</>}
      </p>
      {adj.statusDetail && !reverted && <p className="text-xs text-text-muted">{adj.statusDetail}</p>}
      {adj.status === 'needsDecision' && adj.suggestion && (
        <Decision adj={adj} editable={editable} busy={busy} run={run} onFollow={onFollow} onUndo={onUndo} />
      )}
    </li>
  );
}

function Decision({ adj, editable, busy, run, onFollow, onUndo }) {
  return (
    <div className="col-span-2 mt-1 flex flex-wrap items-center gap-2 rounded bg-warning/10 px-2 py-1.5 text-sm text-warning">
      <span>Suggested: <span className="font-medium">{adj.suggestion.name}</span></span>
      {editable && (
        <>
          <Button variant="ghostInfo" size="heading" disabled={busy} onClick={run(() => onFollow(adj))}>Follow</Button>
          <Button variant="ghostInfo" size="heading" disabled={busy} onClick={run(() => onUndo(adj))}>Remove</Button>
        </>
      )}
    </div>
  );
}
