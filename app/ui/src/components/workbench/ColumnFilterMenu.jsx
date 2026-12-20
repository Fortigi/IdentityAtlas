import { useMemo, useState } from 'react';
import { distinctValues } from './workbench.columns';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import { CONTEXT_MODES } from './workbench.permissions';

// ─── An Excel-like filter on one column ──────────────────────────────────
// The column's distinct values with how many people have each, "(Not known)" /
// "(Blanks)" for the people without one, a search box, Select all / None, and —
// on a knowledge column — whether proposed (not yet confirmed) values count. A
// text column also takes "Contains" texts (comma-separated: "handler, lead"): a
// person matches when a ticked value OR one of the texts fits. OK applies;
// ticking everything (proposed included, no texts) clears the filter.

const splitTerms = (s) => s.split(',').map(t => t.trim()).filter(Boolean);

// `values`: the list to tick, worked out by the caller (the permission columns,
// workbench.permissions.js); otherwise the people's values in this column. A
// context column also chooses "Only these" or "Hide resources in these" — hiding
// starts with nothing ticked, and hides what is ticked.
export default function ColumnFilterMenu({ column, people, values: given, filter, onApply, onClose }) {
  const [includeProposed, setIncludeProposed] = useState(filter?.includeProposed !== false);
  const values = useMemo(() => given ?? distinctValues(people, column, includeProposed), [given, people, column, includeProposed]);
  const [mode, setMode] = useState(filter?.mode ?? 'only');
  const [ticked, setTicked] = useState(() => new Set(filter?.values ?? values.map(v => v.value)));
  const [contains, setContains] = useState((filter?.contains || []).join(', '));
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const shown = needle ? values.filter(v => v.label.toLowerCase().includes(needle)) : values;
  const textColumn = column.type === 'text' || column.type === 'name' || column.type === 'multi';

  const toggle = (v) => setTicked(prev => { const n = new Set(prev); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  const setAll = (on) => setTicked(prev => { const n = new Set(prev); for (const v of shown) { if (on) n.add(v.value); else n.delete(v.value); } return n; });
  const switchMode = (next) => { setMode(next); setTicked(new Set(next === 'hide' ? [] : values.map(v => v.value))); };
  const apply = () => {
    if (mode === 'hide') { onApply(ticked.size === 0 ? null : { mode: 'hide', values: new Set(ticked), contains: [] }); return; }
    const terms = textColumn ? splitTerms(contains) : [];
    const everything = values.every(v => ticked.has(v.value)) && includeProposed && terms.length === 0;
    onApply(everything ? null : { values: new Set(ticked), includeProposed, contains: terms });
  };

  return (
    <div role="dialog" aria-label={`Filter ${column.label}`} onClick={e => e.stopPropagation()}
      className="absolute left-0 top-full z-50 mt-1 w-64 rounded-md border border-border bg-surface p-2 text-left text-xs font-normal normal-case shadow-lg">
      {column.type === 'context' && (
        <div role="radiogroup" aria-label="Context filter" className="mb-1 flex flex-wrap gap-x-2 text-text">
          {CONTEXT_MODES.map(m => (
            <label key={m.key} className="flex items-center gap-1">
              <input type="radio" name={`mode-${column.key}`} checked={mode === m.key} onChange={() => switchMode(m.key)} className="h-3 w-3" />{m.label}
            </label>
          ))}
        </div>
      )}
      <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search…" aria-label={`Search ${column.label} values`}
        className={inputClass('sm', 'mb-1 w-full')} />
      <div className="mb-1 flex gap-2">
        <Button variant="link" size="sm" onClick={() => setAll(true)}>Select all</Button>
        <Button variant="link" size="sm" onClick={() => setAll(false)}>None</Button>
      </div>
      <ul className="max-h-56 overflow-auto rounded border border-border">
        {shown.map(v => (
          <li key={v.value}>
            <label className="flex cursor-pointer items-center gap-1.5 px-2 py-0.5 hover:bg-surface-raised">
              <input type="checkbox" checked={ticked.has(v.value)} onChange={() => toggle(v.value)} className="h-3 w-3" />
              <span className="flex-1 truncate text-text">{v.label}</span>
              <span className="text-text-muted">{v.count}</span>
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="px-2 py-1 italic text-text-muted">No values</li>}
      </ul>
      {textColumn && (
        <label className="mt-1 block text-text">
          Or contains
          <input value={contains} onChange={e => setContains(e.target.value)} placeholder="e.g. handler, lead" aria-label={`${column.label} contains`}
            className={inputClass('sm', 'mt-0.5 w-full')} />
        </label>
      )}
      {column.type === 'knowledge' && (
        <label className="mt-1 flex items-center gap-1.5 text-text">
          <input type="checkbox" checked={includeProposed} onChange={e => setIncludeProposed(e.target.checked)} className="h-3 w-3" />
          Count proposed (not yet confirmed) values
        </label>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
        <Button size="sm" onClick={apply}>OK</Button>
      </div>
    </div>
  );
}
