import { useState } from 'react';
import Button from '@ui/components/ui/Button';
import { HeaderControls, Chip, Evidence } from './PeopleCells';
import { compactValue, headerRowHeight } from './workbench.transposed';

// ─── People as columns: what is known of them, as header rows ────────────
// One header row per people column chosen (Job title, Activity, Expertise, Duty,
// …), the display name last, next to the cells — the matrix's attribute rows
// above its subject columns. Each row's label on the left carries the same sort
// and Excel-like filter as the column header has with people as rows; sorting
// orders the people columns. A cell is narrow, so it shows the first value
// written upwards — knowledge with ✓ confirmed / ? proposed / ! disputed — and
// "+2" for more; the hover lists them all, and a click on knowledge opens each
// value's evidence (Confirm / Reject as in the other orientation). The name
// selects what the person holds; "member" people are tinted, as their row is.

const STATE_MARK = { confirmed: '✓', proposed: '?', disputed: '!' };
const VERTICAL = { writingMode: 'vertical-rl', transform: 'rotate(180deg)' };
// A label whose filter is open rises above the labels after it (they are sticky too).
const LABEL = 'sticky left-0 border-b border-r border-border bg-surface-raised px-2 py-1 text-left align-bottom text-2xs font-semibold text-text';
// Each header row is as tall as its longest value needs, within limits (headerRowHeight);
// a longer value is cut off with "…" and shown whole on hover.

function memberBg(member) {
  return member ? 'bg-success/10' : 'bg-surface-raised';
}

function NameCell({ person, member, onPerson, height }) {
  return (
    <button type="button" onClick={(e) => onPerson(person.key, e)} title={`${person.displayName}${member ? ' — member of the candidate' : ''}\nSelect what this person holds`}
      className="flex w-full items-end justify-center pb-1 hover:bg-info/10" style={{ height }}>
      <span className="overflow-hidden text-ellipsis whitespace-nowrap font-medium text-text" style={{ ...VERTICAL, maxHeight: height - 6 }}>{person.displayName}</span>
    </button>
  );
}

function ValueCell({ person, column, height, personProps, open, onOpenChange }) {
  const { first, more, title } = compactValue(person, column);
  const knowledge = column.type === 'knowledge';
  const text = first ? `${knowledge ? `${STATE_MARK[first.state] ?? ''} ` : ''}${first.label}` : '';
  const body = (
    <span className="flex w-full flex-col items-center justify-end gap-0.5 pb-1" style={{ height }}>
      <span className={`overflow-hidden text-ellipsis whitespace-nowrap text-3xs ${first?.state && first.state !== 'confirmed' ? 'text-text-muted' : 'text-text'}`}
        style={{ ...VERTICAL, maxHeight: Math.max(0, height - (more > 0 ? 20 : 6)) }}>{text}</span>
      {more > 0 && <span className="rounded bg-surface-raised px-0.5 text-4xs leading-3 text-text">+{more}</span>}
    </span>
  );
  if (!knowledge || !first) return <div title={title || undefined}>{body}</div>;
  return (
    <div className="relative">
      <button type="button" onClick={() => onOpenChange(!open)} aria-expanded={open} title={title}
        aria-label={`${column.label} of ${person.displayName}: ${title.replace(/\n/g, ', ')}`} className="w-full hover:bg-info/10">{body}</button>
      {open && <KnowledgePopover person={person} column={column} personProps={personProps} onClose={() => onOpenChange(false)} />}
    </div>
  );
}

// All of a person's values for one kind, each opening its evidence.
function KnowledgePopover({ person, column, personProps, onClose }) {
  const [link, setLink] = useState(null);
  const { values } = compactValue(person, column);
  return (
    <div role="dialog" aria-label={`${column.label} of ${person.displayName}`}
      className="absolute left-0 top-full z-50 mt-1 w-72 rounded border border-border bg-surface p-2 text-left text-2xs font-normal shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold text-text">{column.label} · {person.displayName}</span>
        <Button variant="quiet" size="glyph" onClick={onClose} ariaLabel="Close">✕</Button>
      </div>
      <div className="mt-1 flex flex-wrap gap-0.5">
        {values.map(v => <Chip key={v.value} link={v.link} open={link === v.link} onToggle={() => setLink(link === v.link ? null : v.link)} />)}
      </div>
      {link && <div className="relative"><Evidence link={link} onDecide={personProps.onDecide} busy={personProps.busy} onClose={() => setLink(null)} /></div>}
    </div>
  );
}

/**
 * @param {object}   props
 * @param {object[]} props.columns     the header rows (headerColumns: attributes, the name last)
 * @param {object[]} props.people      the people shown, in column order
 * @param {object}   props.header      { allPeople, filters, sort, onSort, onFilter } — as the people-as-rows header takes
 * @param {number}   props.labelSpan   how many row-label columns the label spans
 * @param {Set}      props.members     the candidate's members (tinted)
 * @param {Function} props.onPerson    (personKey, event) select what they hold
 * @param {object}   props.personProps { onDecide, busy } for the evidence
 */
export default function PeopleHeaderRows({ columns, people, header, labelSpan, members, onPerson, personProps }) {
  const [open, setOpen] = useState(null);
  return columns.map(column => {
    const empty = column.type !== 'name' && people.every(p => compactValue(p, column).first === null);
    const height = headerRowHeight(column, people);
    return (
      <tr key={column.key} data-empty={empty || undefined}>
        <th scope="row" colSpan={labelSpan} className={LABEL} data-sticky-left style={{ zIndex: open === column.key ? 50 : 30 }}>
          <HeaderControls column={column} people={header.allPeople} filter={header.filters[column.key]} sort={header.sort}
            onSort={header.onSort} onFilter={header.onFilter} open={open === column.key} onOpenChange={(v) => setOpen(v ? column.key : null)} />
        </th>
        {people.map(person => {
          const cellOpen = open === `${column.key}|${person.key}`;
          return (
            <th key={person.key} scope="col" className={`relative w-6 min-w-[1.5rem] max-w-[1.5rem] border-b border-r border-border p-0 align-bottom font-normal ${memberBg(members.has(person.key))} ${cellOpen ? 'z-40' : ''}`}>
              {column.type === 'name'
                ? <NameCell person={person} member={members.has(person.key)} onPerson={onPerson} height={height} />
                : <ValueCell person={person} column={column} height={height} personProps={personProps} open={cellOpen} onOpenChange={(v) => setOpen(v ? `${column.key}|${person.key}` : null)} />}
            </th>
          );
        })}
      </tr>
    );
  });
}
