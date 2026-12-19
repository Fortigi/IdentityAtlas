// Shared crawler-wizard field primitives.
//
// Every crawler wizard was repeating the same markup per field — a wrapper div
// holding a <label>, an <input>, and an optional hint — and the same radio /
// checkbox option lists. jscpd counted the copies as clones across the omada,
// midPoint and SCIM wizards, and the duplication-delta gate refuses new ones.
// This is the view half of the split that @ui/utils/crawlerCredentials already
// made for the logic half.
//
// STRUCTURE IS PART OF THE CONTRACT: the <label> and its control stay SIBLINGS
// inside the wrapper. The crawler e2e tests select fields with
// `label:has-text("Username") + input`, so nesting the input inside the label
// would silently break every wizard's end-to-end coverage. Siblings are joined
// by htmlFor/id instead, so a screen reader still announces the field's name.

import { useId } from 'react';
import ScheduleEditor from '@ui/components/ScheduleEditor';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';

// Derived, not re-typed: the field skin is declared once in
// components/ui/inputStyles.js (#1898), so a crawler wizard's input and a
// matrix dialog's input cannot drift apart. `lg` is the wizard step size.
// Module-private: a call result is not a constant export, so react-refresh
// rejects exporting it from a component module. A caller (or test) that needs
// the string asks `inputClass('lg', 'w-full')` for it.
const FIELD_INPUT_CLS = inputClass('lg', 'w-full');
const FIELD_MONO_CLS = FIELD_INPUT_CLS + ' font-mono';

// The wizard step buttons used to be exported from here as WIZARD_NEXT_CLS /
// WIZARD_BACK_CLS class strings. They are gone (#1896): every wizard renders
// <Button variant=… size="lg"> instead, so the recipe lives only in
// components/ui/buttonStyles.js. A caller that genuinely cannot render the
// component asks `buttonClass(…)` for the same string rather than importing a
// constant from a component module — which the react-refresh lint rule rejects
// anyway, since a call result is not a constant export.
export const FIELD_LABEL_CLS = 'block text-sm font-medium text-text mb-1';
const HINT_CLS = 'mt-1 text-xs text-text-muted';

// One labelled wizard input. `onChange` receives the VALUE, not the event —
// every call site only ever wanted e.target.value.
// The label is tied to the control by htmlFor/id, and the hint by
// aria-describedby, so assistive technology reads both.
export function CrawlerField({ label, optional, hint, mono, type = 'text', value, onChange, placeholder, rows, children }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const control = {
    id, value, placeholder, 'aria-describedby': hintId,
    className: mono ? FIELD_MONO_CLS : FIELD_INPUT_CLS,
    onChange: e => onChange(e.target.value),
  };
  return (
    <div>
      <label htmlFor={id} className={FIELD_LABEL_CLS}>
        {label}
        {optional && <span className="font-normal text-text-muted"> (optional)</span>}
      </label>
      {rows ? <textarea rows={rows} {...control} /> : <input type={type} {...control} />}
      {children}
      {hint && <p id={hintId} className={HINT_CLS}>{hint}</p>}
    </div>
  );
}

// A list of `{ id|key, label, description }` options as radios (single choice)
// or checkboxes (multi). Same markup either way — label, muted description —
// which is why both the auth-method picker and the object-type picker were
// independently reproducing it in each wizard.
//
// `label` titles the whole list: it renders above the options and names them as
// a group (role="group" + aria-labelledby), so "Connection security" is read
// with each choice instead of being a <label> that points at nothing.
export function OptionList({ options, type = 'radio', name, selected, onSelect, grid, label }) {
  const labelId = useId();
  const list = <OptionItems options={options} type={type} name={name} selected={selected} onSelect={onSelect} grid={grid} />;
  if (!label) return list;
  return (
    <div role="group" aria-labelledby={labelId}>
      <span id={labelId} className={FIELD_LABEL_CLS}>{label}</span>
      {list}
    </div>
  );
}

function OptionItems({ options, type, name, selected, onSelect, grid }) {
  const isChecked = opt => (type === 'radio' ? selected === (opt.id ?? opt.key) : !!selected[opt.id ?? opt.key]);
  return (
    <div className={grid ? 'grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2' : 'space-y-2'}>
      {options.map(opt => {
        const key = opt.id ?? opt.key;
        return (
          <label key={key} className="flex items-start gap-3 cursor-pointer">
            <input
              type={type}
              name={name}
              value={key}
              checked={isChecked(opt)}
              onChange={e => onSelect(key, e.target.checked)}
              className="mt-0.5"
            />
            <div>
              <span className="text-sm font-medium text-text">{opt.label}</span>
              <span className="text-xs text-text-muted ml-2">{opt.description}</span>
            </div>
          </label>
        );
      })}
    </div>
  );
}

// The connector-URL opt-ins (see useNetworkAccess). Off by default: the API and the
// worker then refuse a base URL or token endpoint that is plain http or points at a
// private address. Rendered with the shared checkbox list so it reads like every
// other option group in the wizard.
const NETWORK_ACCESS_OPTIONS = [
  {
    key: 'allowPrivateNetwork',
    label: 'Allow private network',
    description: 'the server is on-premises (private or loopback address); cloud-metadata addresses stay blocked',
  },
  {
    key: 'allowInsecureHttp',
    label: 'Allow insecure HTTP',
    description: 'the server does not offer https; credentials are sent unencrypted',
  },
];

export function NetworkAccessOptions({ value, onChange }) {
  return (
    <OptionList label="Network access" options={NETWORK_ACCESS_OPTIONS} type="checkbox" name="networkAccess" selected={value} onSelect={onChange} />
  );
}

// The Back / Next (or Save) row that closes every wizard step.
export function WizardNav({ onBack, onNext, nextDisabled, nextLabel = 'Next →', children }) {
  return (
    <div className={onBack ? 'flex justify-between' : 'flex justify-end'}>
      {onBack && <Button variant="subtle" size="lg" onClick={onBack}>← Back</Button>}
      {children}
      {onNext && (
        <Button size="lg" onClick={onNext} disabled={nextDisabled}>
          {nextLabel}
        </Button>
      )}
    </div>
  );
}

// The schedule step every pull crawler ends on: an empty-state line, one
// ScheduleEditor per configured schedule, and the add button. Identical in
// every wizard apart from the default it adds, so that is the only prop.
export function ScheduleList({ schedules, onChange, defaultSchedule }) {
  const add = { enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0, ...defaultSchedule };
  return (
    <>
      {schedules.length === 0 && (
        <div className="p-4 bg-surface-raised border border-border rounded text-center text-sm text-text-muted">
          No schedules configured. The crawler will only run when you click &quot;Run Now&quot;.
        </div>
      )}
      {schedules.map((s, i) => (
        <ScheduleEditor
          key={i}
          schedule={{ enabled: true, ...s }}
          onChange={updated => onChange(schedules.map((x, idx) => (idx === i ? { ...updated, enabled: true } : x)))}
          onRemove={() => onChange(schedules.filter((_, idx) => idx !== i))}
        />
      ))}
      <Button variant="subtle" onClick={() => onChange([...schedules, add])}>
        + Add Schedule
      </Button>
    </>
  );
}
