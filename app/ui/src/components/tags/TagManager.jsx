import { useState } from 'react';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import Modal from '@ui/components/ui/Modal';
import TableHeader from '@ui/components/ui/TableHeader';
import { inputClass } from '@ui/components/ui/inputStyles';
import { tagPillStyle } from '@ui/utils/colors';
import { useIsDark } from '@ui/contexts/ThemeContext';
import { formatDate, formatDateOnly, formatRelativeTime } from '@ui/utils/formatters';
import { SHOW_OPTIONS, filterTags, sortTags, usedInSummary } from './tagOverview';

const COLUMNS = [
  { key: 'name', label: 'Tag' },
  { key: 'assignmentCount', label: 'Tagged' },
  { key: 'createdBy', label: 'Created by' },
  { key: 'createdAt', label: 'Created' },
  { key: 'lastChangedAt', label: 'Last changed' },
  { key: 'lastUsedAt', label: 'Last used' },
  { key: 'usedIn', label: 'Used in' },
];

// "3d ago" with the exact moment and the person on hover.
function When({ at, by, never = 'never' }) {
  if (!at) return <span className="text-text-muted">{never}</span>;
  return <span title={`${formatDate(at)}${by ? ` by ${by}` : ''}`}>{formatRelativeTime(at)}</span>;
}

function TagRow({ tag, onDelete, onConvert, busy }) {
  const isDark = useIsDark();
  const summary = usedInSummary(tag.usedIn);
  return (
    <tr className="border-b border-border">
      <td className="px-3 py-2">
        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium border" style={tagPillStyle(tag.color, isDark)}>{tag.name}</span>
      </td>
      <td className="px-3 py-2 tabular-nums">{tag.assignmentCount}</td>
      <td className="px-3 py-2">
        {tag.createdBy || <span className="text-text-muted">unknown</span>}
        {tag.mine && <Badge variant="info" className="ml-1 px-1 text-3xs">you</Badge>}
      </td>
      <td className="px-3 py-2">{formatDateOnly(tag.createdAt)}</td>
      <td className="px-3 py-2"><When at={tag.lastChangedAt} by={tag.lastChangedBy} never="—" /></td>
      <td className="px-3 py-2"><When at={tag.lastUsedAt} by={tag.lastUsedBy} /></td>
      <td className="px-3 py-2">
        {summary
          ? <span title={tag.usedIn.map(r => r.name).join('\n')}>{summary}</span>
          : <span className="text-text-muted">—</span>}
      </td>
      <td className="px-3 py-2 text-right whitespace-nowrap">
        {onConvert && (
          <Button
            variant="info"
            size="sm"
            className="mr-1"
            disabled={busy}
            onClick={() => onConvert(tag)}
            ariaLabel={`Convert tag ${tag.name}`}
            title="Turn this tag into an organisation unit or an application"
          >
            Convert
          </Button>
        )}
        <Button variant="danger" size="sm" onClick={() => onDelete(tag.id)} disabled={busy} ariaLabel={`Delete tag ${tag.name}`}>Delete</Button>
      </td>
    </tr>
  );
}

/**
 * "Manage tags": every tag of one list page in a table — who made it, how many
 * rows carry it, when it last changed and was last used, and which saved
 * matrices and report views refer to it — with search, quick filters, sorting
 * delete, and convert (turn a tag into an organisation unit or an application).
 *
 * Props: tags, label (the list's noun), busy, onDelete(tagId), onConvert(tag)?, onClose().
 */
export default function TagManager({ tags, label, busy, onDelete, onConvert, onClose }) {
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('all');
  const [sort, setSort] = useState({ col: 'name', dir: 'asc' });
  const rows = sortTags(filterTags(tags, { search, show }), sort.col, sort.dir);
  const toggleSort = (col) => setSort(s => ({ col, dir: s.col === col && s.dir === 'asc' ? 'desc' : 'asc' }));

  return (
    <Modal
      title="Manage tags"
      subtitle={`${tags.length} tags on ${label}. "Last used" counts filtering a list, a matrix or a report on the tag, and is recorded from the version that introduced this overview.`}
      onClose={onClose}
      width={1100}
    >
      <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          aria-label="Search tags"
          placeholder="Search by name or creator..."
          className={inputClass('sm', 'w-64')}
        />
        {SHOW_OPTIONS.map(o => (
          <Button
            key={o.key}
            variant={show === o.key ? 'primary' : 'secondary'}
            size="filter"
            ariaPressed={show === o.key}
            onClick={() => setShow(o.key)}
          >
            {o.label} ({filterTags(tags, { show: o.key }).length})
          </Button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm py-6 text-center text-text-muted">No tags match.</p>
      ) : (
        <div className="border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-xs text-text">
            <thead>
              <tr className="bg-surface-raised border-b border-border">
                {COLUMNS.map(c => (
                  <TableHeader key={c.key} label={c.label} active={sort.col === c.key} dir={sort.dir} onSort={() => toggleSort(c.key)} className="px-3 py-2 font-medium" />
                ))}
                <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(t => <TagRow key={t.id} tag={t} onDelete={onDelete} onConvert={onConvert} busy={busy} />)}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
