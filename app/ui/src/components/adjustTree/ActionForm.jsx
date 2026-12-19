import { useState } from 'react';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';

// The frame every unit action shares: a short hint, the action's own fields,
// the optional Reason (shown in the adjustments log) and the submit button.
// `onSubmit(reason)` does the work; the button stays disabled while it runs
// and while `canSubmit` is false.

// Every field of these forms is the shared control at the `md` step, widened
// to fill its row. Exported because the action forms beside it put their own
// <select>/<input> in the same row and must be the same control.
export const FIELD_CLASS = inputClass('md', 'min-w-0 flex-1');

export default function ActionForm({ id, hint, submitLabel, canSubmit = true, onSubmit, children }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true);
    try { await onSubmit(reason.trim()); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} aria-label={submitLabel} className="space-y-2 rounded-lg bg-canvas p-3">
      {hint && <p className="text-xs text-text-muted">{hint}</p>}
      {children}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-reason`} className="sr-only">Reason</label>
        <input id={`${id}-reason`} value={reason} onChange={e => setReason(e.target.value)}
          placeholder="Reason (optional, shown in the log)" className={FIELD_CLASS} />
        <Button type="submit" size="action" disabled={!canSubmit || busy}>{busy ? 'Saving…' : submitLabel}</Button>
      </div>
    </form>
  );
}

// A labelled text field of a form (the label is visible: a placeholder is not a label).
export function TextField({ id, label, value, onChange, placeholder }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-xs font-medium text-text">{label}</label>
      <input id={id} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={FIELD_CLASS} />
    </div>
  );
}
