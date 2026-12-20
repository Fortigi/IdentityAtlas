import { inputClass } from '@ui/components/ui/inputStyles';
import ChoiceCard from './ChoiceCard';
import { VERDICT_INFO } from './reviewSteps';

// ─── The reviewer's verdict on one step ──────────────────────────────────
// Three choices, always the same: good, needs a change, or "I do not understand
// what I am reading". The last two open a field: what should change, or the
// reviewer's question. `children` sit between the choices and that field (the
// ownership step puts its people picker there).

export default function StepVerdict({ step, question, verdicts, answer, onChange, children }) {
  const info = VERDICT_INFO[answer.verdict];
  return (
    <fieldset className="space-y-3 rounded-lg border border-border bg-surface p-4" data-testid={`verdict-${step}`}>
      <legend className="px-1 text-sm font-semibold text-text">{question}</legend>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {verdicts.map(v => (
          <ChoiceCard key={v} name={`verdict-${step}`} value={v} checked={answer.verdict === v}
            onChange={() => onChange({ ...answer, verdict: v })}>
            {VERDICT_INFO[v]?.label ?? v}
          </ChoiceCard>
        ))}
      </div>
      {answer.verdict === 'needsChange' && children}
      {info?.remarkLabel && (
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-text">{info.remarkLabel}</span>
          <textarea value={answer.remark} onChange={e => onChange({ ...answer, remark: e.target.value })} rows={3} maxLength={4000}
            placeholder={info.placeholder}
            className={inputClass('md', 'w-full')} />
        </label>
      )}
    </fieldset>
  );
}
