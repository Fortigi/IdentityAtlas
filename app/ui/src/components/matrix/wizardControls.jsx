// Small form controls shared by the Matrix wizard's steps (#1202).
//
// Each step opens with one choice (what are the rows, what are the columns, how
// does it read), so the controls that express a choice live here once rather
// than being re-styled per step.
//
// Painted from the design tokens since #1898: the choice card's "picked" state
// is the `info` token the rest of the app marks a selection with, and the
// segmented control's ON segment is the shared `selected` button recipe, so a
// pressed segment and a pressed toggle anywhere else cannot drift apart.

import { useId, useState } from 'react';
import { buttonClass } from '@ui/components/ui/buttonStyles';

// One selectable card of an either/or choice. `aria-pressed` carries the state,
// so the choice is readable without the colour.
export function ChoiceCard({ active, onClick, title, description }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`w-full text-left border rounded-lg p-3 transition-colors ${
        active ? 'border-info bg-info/10' : 'border-border hover:border-text-muted'
      }`}
    >
      <div className="flex items-start gap-2">
        <span className={`w-3 h-3 mt-1 rounded-full border-2 flex-shrink-0 ${
          active ? 'border-info bg-info' : 'border-border'
        }`} />
        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-medium text-text">{title}</h4>
          {description && <p className="text-xs text-text-muted mt-1">{description}</p>}
        </div>
      </div>
    </button>
  );
}

// A question heading plus a row of choice cards.
export function ChoiceGroup({ heading, options, value, onChange, columns = 2 }) {
  return (
    <div>
      <SectionHeading>{heading}</SectionHeading>
      <div className={`grid gap-2 ${columns === 2 ? 'sm:grid-cols-2' : ''}`}>
        {options.map(o => (
          <ChoiceCard
            key={o.key}
            active={value === o.key}
            onClick={() => onChange(o.key)}
            title={o.title}
            description={o.description}
          />
        ))}
      </div>
    </div>
  );
}

// One opt-in checkbox: a real <label>, so the box is reachable by its accessible
// name, with the explanation as help text under it.
export function CheckboxToggle({ label, checked, onChange, children }) {
  return (
    <label className="flex items-start gap-2 text-sm text-text cursor-pointer">
      <input
        type="checkbox"
        className="mt-0.5 rounded border-border accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        {children && <span className="block text-xs text-text-muted">{children}</span>}
      </span>
    </label>
  );
}

// A collapsed section behind a button ("More options", "Add a description").
export function Disclosure({ label, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(o => !o)}
        className={buttonClass('link', 'sm')}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span> {label}
      </button>
      {open && <div id={id} className="mt-2">{children}</div>}
    </div>
  );
}

// A segmented single choice (All / Governed / …), announced as a group.
export function SegmentedControl({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded border border-border overflow-hidden">
      {options.map(o => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={buttonClass(value === o.key ? 'primary' : 'ghost', 'segment', 'border-r border-border last:border-r-0')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// A section heading inside a step.
export function SectionHeading({ children, hint }) {
  return (
    <div className="mb-2">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-text-muted">{children}</h4>
      {hint && <p className="mt-0.5 text-xs text-text-muted">{hint}</p>}
    </div>
  );
}
