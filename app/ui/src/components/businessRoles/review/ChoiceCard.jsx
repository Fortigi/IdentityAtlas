// One choice of a review step, as a card the reviewer clicks: a radio input
// with its label, boxed, tinted while it is the chosen one.
//
// It exists because the verdict step and the improvements step ask the same
// question shape — three choices, one answer — and each used to carry its own
// copy of the CHOICE / CHOSEN / IDLE class strings (#1902). The tint is the
// `info` token's, the same one a pressed toggle and an info pill wear.

const BASE = 'flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm';
const CHOSEN = 'border-info/40 bg-info/10 text-text';
const IDLE = 'border-border text-text hover:bg-surface-raised';

/**
 * Props:
 *   name      the radio group this choice belongs to
 *   value     the value it stands for
 *   checked   whether it is the chosen one
 *   onChange  called when the reviewer picks it
 *   children  the label
 */
export default function ChoiceCard({ name, value, checked, onChange, children }) {
  return (
    <label className={`${BASE} ${checked ? CHOSEN : IDLE}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="mt-0.5" />
      <span>{children}</span>
    </label>
  );
}
