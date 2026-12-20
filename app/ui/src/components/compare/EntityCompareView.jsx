import { formatValue } from '@ui/utils/formatters';
import { ItemCell } from '@ui/components/SnapshotDiffView';
import { isEmpty } from '@ui/components/entityDiff.helpers';

// ─── EntityCompareView ─────────────────────────────────────────────────
// Two or three entities side by side, one column each, aligned row by row:
// every attribute and every relationship any of them has. A row where they
// are not all the same is marked; a cell where an entity lacks the item is
// greyed with a dash. Takes the output of compareSnapshots()
// (entityCompare.helpers.js) after visibleComparison().

const DIFFERS = 'bg-warning/10 text-warning';
const MISSING = 'bg-surface-raised text-text-muted';
const PLAIN = 'text-text';
const CARD = 'bg-surface border border-border rounded-lg overflow-hidden';
const HEADING = 'px-3 py-2 text-sm font-semibold text-text border-b border-border';

// Grid template: a label column (attributes only) plus one column per entity.
function gridStyle(columns, withLabel) {
  const cols = `repeat(${columns}, minmax(0, 1fr))`;
  return { gridTemplateColumns: withLabel ? `minmax(7rem, 13rem) ${cols}` : cols };
}

function cellClass(status, present) {
  if (!present) return MISSING;
  return status === 'differs' ? DIFFERS : PLAIN;
}

function StatusText({ status }) {
  return <span className="sr-only"> — {status === 'differs' ? 'differs' : 'same'}</span>;
}

function ColumnHeader({ names, first }) {
  return (
    <div className="grid text-xs font-semibold text-text-muted bg-surface-raised border-b border-border"
      style={gridStyle(names.length, first !== undefined)}>
      {first !== undefined && <div className="px-3 py-2">{first}</div>}
      {names.map((n, i) => (
        <div key={i} className={`px-3 py-2 truncate ${i > 0 || first !== undefined ? 'border-l border-border' : ''}`}>{n}</div>
      ))}
    </div>
  );
}

function AttributeRow({ row }) {
  return (
    <li className="grid text-sm" style={gridStyle(row.values.length, true)} data-status={row.status}>
      <div className="px-3 py-1.5 text-text font-medium break-words" title={row.key}>
        {row.label}
        {row.extended && <span className="ml-1 text-3xs font-normal text-text-muted">(extended)</span>}
        <StatusText status={row.status} />
      </div>
      {row.values.map((v, i) => {
        const present = !isEmpty(v);
        return (
          <div key={i} className={`px-3 py-1.5 border-l border-border ${cellClass(row.status, present)}`}>
            <span className="whitespace-pre-wrap break-all">{present ? formatValue(v) : '—'}</span>
          </div>
        );
      })}
    </li>
  );
}

export function AttributeCompareTable({ rows, names }) {
  return (
    <section className={CARD}>
      <h4 className={HEADING}>Attributes</h4>
      {rows.length === 0 ? (
        <p className="px-3 py-3 text-sm italic text-text-muted">No attribute differences.</p>
      ) : (
        <>
          <ColumnHeader names={names} first="Attribute" />
          <ul className="divide-y divide-border">
            {rows.map(r => <AttributeRow key={r.key} row={r} />)}
          </ul>
        </>
      )}
    </section>
  );
}

function GroupCounts({ counts }) {
  return (
    <span className="text-xs font-normal text-text-muted tabular-nums" aria-label="Count per column">
      {counts.join(' · ')}
    </span>
  );
}

export function RelationshipCompareGroups({ groups, names, onOpenDetail }) {
  if (groups.length === 0) {
    return (
      <section className={CARD}>
        <h4 className={HEADING}>Access and relationships</h4>
        <p className="px-3 py-3 text-sm italic text-text-muted">No differences in access or relationships.</p>
      </section>
    );
  }
  return groups.map(g => (
    <section key={g.group} className={CARD}>
      <h4 className={`flex items-center justify-between gap-2 ${HEADING}`}>
        <span>{g.group}</span>
        <GroupCounts counts={g.counts} />
      </h4>
      <ColumnHeader names={names} />
      <ul className="divide-y divide-border">
        {g.rows.map(r => (
          <li key={r.key} className="grid text-sm" style={gridStyle(r.items.length, false)} data-status={r.status}>
            {r.items.map((item, i) => (
              <div key={i} className={`px-3 py-1.5 ${i > 0 ? 'border-l border-border' : ''} ${cellClass(r.status, !!item)}`}>
                {item ? <ItemCell item={item} onOpenDetail={onOpenDetail} /> : <span aria-label="not held">—</span>}
                {i === 0 && <StatusText status={r.status} />}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  ));
}

export default function EntityCompareView({ comparison, names, onOpenDetail }) {
  return (
    <div className="space-y-4">
      <RelationshipCompareGroups groups={comparison.groups} names={names} onOpenDetail={onOpenDetail} />
      <AttributeCompareTable rows={comparison.attributes} names={names} />
    </div>
  );
}
