import { useState } from 'react';
import { DIMENSIONS, MARKS, selectionParts } from './workbench.model';
import { PEOPLE_COLUMNS } from './workbench.columns';
import { MARK_LEGEND } from './workbench.cells';
import { MatrixLegendButton } from '@ui/components/matrix/GridCornerControls';
import { ORIENTATIONS, orientationOf } from './workbench.transposed';
import Button from '@ui/components/ui/Button';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { inputClass } from '@ui/components/ui/inputStyles';
import { PermissionsMenu } from './PermissionFilters';

// ─── The workbench's controls ────────────────────────────────────────────
// Toolbar: which people columns show, an optional grouping (off by default — one
// row per person), the unit's sub-units in or out, and which access columns show.
// Filter strip: "N of M people shown", the active filters, and what to do with the
// people shown. Selection bar: what is selected and what to do with it.

const BTN = buttonClass('secondary', 'sm');
const FIELD = inputClass('sm');

export function Toolbar({ view, setView, perms = null }) {
  const set = (field) => (value) => setView(v => ({ ...v, [field]: value }));
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2 text-sm">
      <OrientationSwitch view={view} onChange={set('orientation')} />
      <ColumnsChooser shown={view.columns} onChange={set('columns')} />
      {orientationOf(view) === 'rows' && (
        <label className="flex items-center gap-1 text-xs text-text">
          Group by
          <select value={view.groupBy} onChange={e => set('groupBy')(e.target.value)} className={FIELD}>
            {DIMENSIONS.map(d => <option key={d.key} value={d.key}>{d.key === 'none' ? 'No grouping' : d.label}</option>)}
          </select>
        </label>
      )}
      <label className="flex items-center gap-1 text-xs text-text">
        <input type="checkbox" checked={view.includeChildren} onChange={e => set('includeChildren')(e.target.checked)} />
        Include sub-units
      </label>
      <HeldBy view={view} set={set} />
      <input type="search" value={view.columnSearch} onChange={e => set('columnSearch')(e.target.value)} placeholder="Find access…" aria-label="Find a column"
        className={inputClass('sm', 'w-40')} />
      {perms && orientationOf(view) === 'rows' && <PermissionsMenu perms={perms} />}
    </div>
  );
}

// Access held by at least N people — and, to spot outliers, at most M (empty: no
// limit). "Hide permissions only one person holds" is the at-least-2 preset.
function HeldBy({ view, set }) {
  const max = view.maxHolders ?? '';
  return (
    <span className="flex flex-wrap items-center gap-1 text-xs text-text">
      <label className="flex items-center gap-1">
        Access held by at least
        <input type="number" min={1} value={view.minHolders} onChange={e => set('minHolders')(Math.max(1, Number(e.target.value) || 1))} className={`w-12 ${FIELD}`} />
      </label>
      <label className="flex items-center gap-1">
        and at most
        <input type="number" min={1} value={max} placeholder="any" aria-label="Access held by at most"
          onChange={e => set('maxHolders')(e.target.value === '' ? null : Math.max(1, Number(e.target.value) || 1))} className={`w-14 ${FIELD}`} />
        people
      </label>
      {view.minHolders < 2 && (
        <Button variant="link" size="sm" onClick={() => set('minHolders')(2)}>Hide permissions only one person holds</Button>
      )}
    </span>
  );
}

// People as columns (the matrix's orientation, the default) or as rows. Saved with the view.
function OrientationSwitch({ view, onChange }) {
  const current = orientationOf(view);
  return (
    <div role="group" aria-label="Orientation" className="inline-flex overflow-hidden rounded border border-border text-xs">
      {ORIENTATIONS.map(o => (
        <Button key={o.key} variant={current === o.key ? 'primary' : 'ghost'} size="segment"
          ariaPressed={current === o.key} onClick={() => onChange(o.key)}>{o.label}</Button>
      ))}
    </div>
  );
}

// The people columns to show: name always, then any of system data and knowledge.
function ColumnsChooser({ shown, onChange }) {
  const [open, setOpen] = useState(false);
  const toggle = (key) => onChange(PEOPLE_COLUMNS.filter(c => c.fixed || (c.key === key ? !shown.includes(key) : shown.includes(c.key))).map(c => c.key));
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className={BTN}>Columns ▾</button>
      {open && (
        <div role="dialog" aria-label="Columns" className="absolute left-0 top-full z-50 mt-1 w-56 rounded-md border border-border bg-surface p-2 text-xs shadow-lg">
          {PEOPLE_COLUMNS.filter(c => !c.fixed).map(c => (
            <label key={c.key} className="flex items-center gap-1.5 py-0.5 text-text">
              <input type="checkbox" checked={shown.includes(c.key)} onChange={() => toggle(c.key)} className="h-3 w-3" />{c.label}
            </label>
          ))}
          <Button variant="link" size="sm" className="mt-1" onClick={() => setOpen(false)}>Done</Button>
        </div>
      )}
    </div>
  );
}

// "8 of 26 people shown", the filters in words (each removable), and the Excel move:
// take the people the filters leave.
// `children`: more on the same line (the permission filters — PermissionStrip), so the two counts share one row.
export function FilterStrip({ shown, total, summary, onClear, onClearAll, onSelectShown, onAddShown, onUseAsRule, children }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" role="region" aria-label="Filters">
      <span className="font-medium text-text">{shown} of {total} people shown</span>
      {summary.map(s => (
        <span key={s.key} className="inline-flex items-center gap-1 rounded-full bg-info/10 px-2 py-0.5 text-info">
          {s.text}
          <Button variant="quietDanger" size="glyph" onClick={() => onClear(s.key)} ariaLabel={`Clear the filter ${s.text}`}>✕</Button>
        </span>
      ))}
      {summary.length > 0 && <Button variant="link" size="sm" onClick={onClearAll}>Clear all filters</Button>}
      {children}
      <span className="ml-auto flex gap-2">
        <Button variant="secondary" size="sm" onClick={onSelectShown} disabled={shown === 0}>Select what they hold</Button>
        {onUseAsRule && <Button variant="secondary" size="sm" onClick={onUseAsRule} title="The role's members follow these filters (and the sub-units choice), now and as people join or leave">Use these filters as the role&apos;s rule</Button>}
        <Button size="sm" onClick={onAddShown} disabled={shown === 0}>Add the {shown} shown as members</Button>
      </span>
    </div>
  );
}
// How many of the selected people appear in more than one group on screen.
function repeatedPeople(groups, people) {
  const seen = new Map();
  for (const g of groups) for (const r of g.rows) if (people.has(r.person.key)) seen.set(r.person.key, (seen.get(r.person.key) ?? 0) + 1);
  return [...seen.values()].filter(n => n > 1).length;
}

export function SelectionBar({ selection, dispatch, cellIndex, groups = [] }) {
  const { people, resources } = selectionParts(selection);
  const repeated = repeatedPeople(groups, people);
  // Nothing selected: nothing here (how to select is in the legend under the grid).
  if (selection.size === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/30 bg-info/10 px-3 py-1.5" role="toolbar" aria-label="Selection">
      <span className="text-xs font-medium text-info">
        {selection.size} cell{selection.size === 1 ? '' : 's'} · {people.size} {people.size === 1 ? 'person' : 'people'} · {resources.size} column{resources.size === 1 ? '' : 's'}
        {repeated > 0 && <span className="font-normal"> · each counted once ({repeated} shown in more than one group)</span>}
      </span>
      <Button size="sm" onClick={() => dispatch({ type: 'addSelection', cellIndex })}>Add to candidate</Button>
      <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'addMembers', people: [...people] })}>Members only</Button>
      {Object.entries(MARKS).map(([k, m]) => (
        <Button key={k} variant="secondary" size="sm" title={m.hint} onClick={() => dispatch({ type: 'mark', mark: k })}>Mark: {m.label}</Button>
      ))}
      <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'mark', mark: null })}>Clear mark</Button>
      <Button variant="link" size="sm" onClick={() => dispatch({ type: 'clearSelection' })}>Clear selection</Button>
    </div>
  );
}

// Legend: the matrix's own (badges, role colours, the marker strip — the same
// MatrixLegend the matrix opens), then the marks only the workbench has.
export function Legend() {
  return (
    <div aria-label="Legend" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-text">
      <MatrixLegendButton />
      <span>Click a cell, Shift-click for a rectangle, Ctrl/⌘-click to add; click a person, a group or a column header to select what they hold.</span>
      <span>Colour = covered by a business role · the candidate shows as <span className="font-medium">Draft</span> in the role band</span>
      <ul aria-label="Marks" className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {MARK_LEGEND.map(s => (
          <li key={s.key} className="flex items-center gap-1">
            <span aria-hidden="true" className={`inline-flex h-3 min-w-[0.75rem] items-center justify-center rounded-sm px-0.5 text-5xs font-bold ${s.mark}`}>{s.glyph}</span>{s.label}
          </li>
        ))}
      </ul>
    </div>
  );
}