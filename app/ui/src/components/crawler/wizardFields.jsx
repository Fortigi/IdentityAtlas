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

export const FIELD_INPUT_CLS =
  'w-full border border-gray-200 rounded px-3 py-2 text-sm bg-white dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200';
export const FIELD_MONO_CLS = FIELD_INPUT_CLS + ' font-mono';
// The one primary (blue) action button of every crawler wizard step: Next,
// Save, Test connection. Style Guide § 1: blue is what you click; green is the
// brand and the "success" status, never an action. local/no-off-palette-action
// and the crawler guard in design-system-eslint-rules.test.js keep it that way.
export const WIZARD_NEXT_CLS =
  'px-4 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed';
export const WIZARD_BACK_CLS =
  'px-4 py-2 bg-gray-100 text-gray-700 rounded text-sm hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300';

export const FIELD_LABEL_CLS = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
const HINT_CLS = 'mt-1 text-xs text-gray-500 dark:text-gray-400';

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
        {optional && <span className="font-normal text-gray-500"> (optional)</span>}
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
              <span className="text-sm font-medium text-gray-800 dark:text-gray-200">{opt.label}</span>
              <span className="text-xs text-gray-500 dark:text-gray-400 ml-2">{opt.description}</span>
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
export function WizardNav({ onBack, onNext, nextDisabled, nextLabel = 'Next →', nextCls, children }) {
  return (
    <div className={onBack ? 'flex justify-between' : 'flex justify-end'}>
      {onBack && <button onClick={onBack} className={WIZARD_BACK_CLS}>← Back</button>}
      {children}
      {onNext && (
        <button onClick={onNext} disabled={nextDisabled} className={nextCls || WIZARD_NEXT_CLS}>
          {nextLabel}
        </button>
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
        <div className="p-4 bg-gray-50 border border-gray-200 rounded text-center text-sm text-gray-500 dark:bg-gray-700/50 dark:border-gray-600 dark:text-gray-400">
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
      <button
        onClick={() => onChange([...schedules, add])}
        className="px-3 py-1.5 text-xs bg-gray-200 rounded hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
      >
        + Add Schedule
      </button>
    </>
  );
}
