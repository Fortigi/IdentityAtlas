import { useState } from 'react';
import Button from '@ui/components/ui/Button';
import { actionAllowed } from './adjustTree.helpers';

// The Needs attention tab: what the API found worth a look — adjustments that
// need a decision or no longer apply, the source agreeing with a change, split
// candidates, people not placed — each with its one-click fix. Only "select"
// (show me the unit) is offered to a reader; the fixes change the tree.

// The left edge says how urgent the item is, in the status tokens.
const TONE = {
  bad: 'border-l-danger',
  warn: 'border-l-warning',
  ok: 'border-l-success',
};

export default function AttentionPanel({ items, editable, onAction }) {
  return (
    <div className="space-y-3">
      <h2 className="text-base font-semibold text-text">Needs attention</h2>
      {items.length === 0
        ? <p className="text-sm text-text-muted">Nothing left to review. The tree and its adjustments are consistent.</p>
        : (
          <ul className="space-y-2">
            {items.map(item => <AttentionItem key={item.id} item={item} editable={editable} onAction={onAction} />)}
          </ul>
        )}
    </div>
  );
}

function AttentionItem({ item, editable, onAction }) {
  const [busy, setBusy] = useState(false);
  const { action } = item;
  async function run() {
    setBusy(true);
    try { await onAction(action, item); } finally { setBusy(false); }
  }
  return (
    <li className={`space-y-1.5 rounded-lg border border-l-[3px] border-border px-3 py-2 ${TONE[item.severity] || TONE.warn}`}>
      <p className="text-sm font-medium text-text">{item.title}</p>
      {item.detail && <p className="text-sm text-text-muted">{item.detail}</p>}
      {actionAllowed(action, editable) && (
        <Button variant="info" size="action" onClick={run} disabled={busy}>{action.label}</Button>
      )}
    </li>
  );
}
