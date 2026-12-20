import { useState } from 'react';
import { KIND_STYLE, STATE_LABEL, evidenceLine } from './workbench.labels';
import { cellValues } from './workbench.columns';
import Button from '@ui/components/ui/Button';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { inputClass } from '@ui/components/ui/inputStyles';
import ColumnFilterMenu from './ColumnFilterMenu';

// ─── The people columns: headers and one person's cells ─────────────────
// Frozen on the left while the access scrolls. Header: the column's name — click
// to sort (again to reverse) — and a filter button (▾, filled while a filter is
// on) that opens the Excel-like filter. Cells: the name (click: select what they
// hold; "member" once in the candidate; "2 accounts"), system data as text, and
// what is known of their work as chips — ✓ confirmed, ? proposed, ! disputed —
// that open their evidence (source, quote, who decided; Confirm / Reject), with
// "+" to state a new one.

// z-index by style: a cell whose popover is open rises above the frozen cells after it.
const STICKY = 'sticky border-b border-r border-border';
const cellStyle = (column, left, z) => ({ left, zIndex: z, width: column.width, minWidth: column.width, maxWidth: column.width });

export function PeopleHeader({ columns, offsets, people, filters, sort, onSort, onFilter }) {
  const [open, setOpen] = useState(null);
  return columns.map((column, i) => (
    <th key={column.key} scope="col" data-sticky-left style={cellStyle(column, offsets[i], open === column.key ? 45 : 30)}
      className={`${STICKY} top-0 bg-surface-raised px-2 py-1 text-left align-bottom text-2xs font-semibold text-text`}>
      <HeaderControls column={column} people={people} filter={filters[column.key]} sort={sort} onSort={onSort} onFilter={onFilter}
        open={open === column.key} onOpenChange={(v) => setOpen(v ? column.key : null)} />
    </th>
  ));
}

/**
 * A people column's name — click to sort by it (again to reverse) — and its
 * Excel-like filter (▾, filled while a filter is on). Shared by both orientations:
 * a column header with people as rows, a header row's label with people as columns.
 */
export function HeaderControls({ column, people, values, filter, sort, onSort, onFilter, open, onOpenChange }) {
  const sorted = sort?.key === column.key ? (sort.dir === 'desc' ? ' ↓' : ' ↑') : '';
  return (
    <div className="relative flex items-center gap-1">
      <button type="button" onClick={() => onSort(column.key)} className="min-w-0 flex-1 truncate text-left hover:underline" title={`Sort by ${column.label}`} aria-label={`Sort by ${column.label}`}>
        {column.label}{sorted}
      </button>
      <Button variant={filter ? 'primary' : 'quiet'} size="icon" onClick={() => onOpenChange(!open)}
        ariaLabel={`Filter ${column.label}`} ariaExpanded={open}>▾</Button>
      {open && (
        <ColumnFilterMenu column={column} people={people} values={values} filter={filter}
          onApply={(f) => { onFilter(column.key, f); onOpenChange(false); }} onClose={() => onOpenChange(false)} />
      )}
    </div>
  );
}

export function PersonCells({ person, columns, offsets, member, onSelectRow, onDecide, onAdd, knownNames, busy }) {
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(null);
  const bg = member ? 'bg-success/10' : 'bg-surface';
  const add = async (kind, value) => { await onAdd(person, kind, value); setAdding(null); };
  return columns.map((column, i) => (
    <td key={column.key} style={cellStyle(column, offsets[i], open || adding ? 25 : 10)} className={`${STICKY} ${bg} px-2 py-0.5 align-top text-2xs text-text`}>
      <div className="relative">
        {column.type === 'name' && <NameCell person={person} member={member} onSelectRow={onSelectRow} />}
        {column.type === 'knowledge' && (
          <div className="flex flex-wrap items-center gap-0.5">
            {cellValues(person, column).map(v => (
              <Chip key={v.value} link={v.link} open={open === v.link} onToggle={() => setOpen(open === v.link ? null : v.link)} />
            ))}
            <button type="button" onClick={() => setAdding(adding === column.key ? null : column.key)} aria-label={`Add ${column.label.toLowerCase()} for ${person.displayName}`}
              className={buttonClass('dashed', 'glyph')}>+</button>
          </div>
        )}
        {(column.type === 'text' || column.type === 'multi' || column.type === 'count') && (
          <span className="block truncate" title={cellValues(person, column).map(v => v.label).join(', ')}>{cellValues(person, column).map(v => v.label).join(', ')}</span>
        )}
        {open && column.type === 'knowledge' && open.kind === column.key && <Evidence link={open} onDecide={onDecide} busy={busy} onClose={() => setOpen(null)} />}
        {adding === column.key && <AddLink person={person} kind={column.key} knownNames={knownNames} busy={busy} onAdd={add} onCancel={() => setAdding(null)} />}
      </div>
    </td>
  ));
}

function NameCell({ person, member, onSelectRow }) {
  return (
    <div className="flex min-w-0 items-baseline gap-1">
      <button type="button" onClick={onSelectRow} className="truncate text-xs font-medium text-text hover:underline" title="Select what this person holds">
        {person.displayName}
      </button>
      {member && <span className="text-4xs font-semibold uppercase tracking-wide text-success">member</span>}
      <Accounts person={person} />
    </div>
  );
}

function Accounts({ person }) {
  const n = person.accounts.length;
  if (n <= 1) return null;
  const list = person.accounts.map(a => `${a.displayName || a.id}${a.systemName ? ` (${a.systemName})` : ''}`).join('\n');
  return <span className="shrink-0 rounded bg-surface-raised px-1 text-4xs text-text" title={`Accounts:\n${list}`}>{n} accounts</span>;
}

const STATE_MARK = { confirmed: '✓', proposed: '?', disputed: '!' };

export function Chip({ link, open, onToggle }) {
  const style = KIND_STYLE[link.kind];
  const dashed = link.state === 'confirmed' ? '' : 'border-dashed';
  const text = `${style.label}: ${link.name} — ${STATE_LABEL[link.state]}`;
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-label={text} title={text}
      className={`max-w-full truncate rounded border px-1 text-3xs leading-4 ${style.cls} ${dashed}`}>
      <span aria-hidden="true">{STATE_MARK[link.state]} </span>{link.name}
    </button>
  );
}

const POPOVER = 'absolute left-0 top-full z-40 mt-1 w-72 rounded border border-border bg-surface p-2 text-2xs shadow-lg';

export function Evidence({ link, onDecide, busy, onClose }) {
  const style = KIND_STYLE[link.kind];
  return (
    <div role="dialog" aria-label={`Evidence for ${link.name}`} className={POPOVER}>
      <div className="flex items-start justify-between gap-2">
        <div className="font-semibold text-text">{style.label}: {link.name} <span className="font-normal text-text-muted">· {STATE_LABEL[link.state]}</span></div>
        <Button variant="quiet" size="glyph" onClick={onClose} ariaLabel="Close">✕</Button>
      </div>
      <ul className="mt-1 space-y-1">
        {link.claims.map(c => (
          <li key={c.id} className="border-t border-border pt-1">
            <div className="text-text">{evidenceLine(c)}</div>
            {c.quote && <blockquote className="mt-0.5 border-l-2 border-border pl-1 italic text-text-muted">“{c.quote}”</blockquote>}
            {c.status === 'proposed' && (
              <div className="mt-1 flex gap-2">
                <Button size="sm" disabled={busy} onClick={() => onDecide(c.id, 'confirmed')}>Confirm</Button>
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => onDecide(c.id, 'rejected')}>Reject</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AddLink({ person, kind, knownNames, busy, onAdd, onCancel }) {
  const [value, setValue] = useState('');
  const listId = `wb-names-${kind}`;
  const submit = (e) => { e.preventDefault(); if (value.trim()) onAdd(kind, value.trim()); };
  return (
    <form onSubmit={submit} className={`${POPOVER} flex flex-wrap items-center gap-1`} aria-label={`Add for ${person.displayName}`}>
      <span className="text-text">{KIND_STYLE[kind].label}</span>
      <input value={value} onChange={e => setValue(e.target.value)} list={listId} placeholder="e.g. Handle claims" aria-label="Name"
        className={inputClass('sm', 'w-36')} />
      <datalist id={listId}>{(knownNames[kind] || []).map(n => <option key={n} value={n} />)}</datalist>
      <Button type="submit" size="sm" disabled={busy || !value.trim()}>Add</Button>
      <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
    </form>
  );
}
