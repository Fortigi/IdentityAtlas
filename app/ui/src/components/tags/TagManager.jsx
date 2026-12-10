import { useState } from 'react';
import { Modal } from '@ui/components/contexts/ModalPrimitives';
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

const MUTED = 'text-gray-600 dark:text-gray-400';

// "3d ago" with the exact moment and the person on hover.
function When({ at, by, never = 'never' }) {
  if (!at) return <span className={MUTED}>{never}</span>;
  return <span title={`${formatDate(at)}${by ? ` by ${by}` : ''}`}>{formatRelativeTime(at)}</span>;
}

function TagRow({ tag, onDelete, onConvert, busy }) {
  const isDark = useIsDark();
  const summary = usedInSummary(tag.usedIn);
  return (
    <tr className="border-b border-gray-100 dark:border-gray-700">
      <td className="px-3 py-2">
        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium border" style={tagPillStyle(tag.color, isDark)}>{tag.name}</span>
      </td>
      <td className="px-3 py-2 tabular-nums">{tag.assignmentCount}</td>
      <td className="px-3 py-2">
        {tag.createdBy || <span className={MUTED}>unknown</span>}
        {tag.mine && <span className="ml-1 text-[10px] px-1 rounded bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300">you</span>}
      </td>
      <td className="px-3 py-2">{formatDateOnly(tag.createdAt)}</td>
      <td className="px-3 py-2"><When at={tag.lastChangedAt} by={tag.lastChangedBy} never="—" /></td>
      <td className="px-3 py-2"><When at={tag.lastUsedAt} by={tag.lastUsedBy} /></td>
      <td className="px-3 py-2">
        {summary
          ? <span title={tag.usedIn.map(r => r.name).join('\n')}>{summary}</span>
          : <span className={MUTED}>—</span>}
      </td>
      <td className="px-3 py-2 text-right whitespace-nowrap">
        {onConvert && (
          <button
            onClick={() => onConvert(tag)}
            disabled={busy}
            aria-label={`Convert tag ${tag.name}`}
            title="Turn this tag into an organisation unit or an application"
            className="mr-1 px-2 py-0.5 rounded text-xs text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700 hover:bg-blue-50 dark:hover:bg-blue-900/30 disabled:opacity-50"
          >
            Convert
          </button>
        )}
        <button
          onClick={() => onDelete(tag.id)}
          disabled={busy}
          aria-label={`Delete tag ${tag.name}`}
          className="px-2 py-0.5 rounded text-xs text-red-700 dark:text-red-400 border border-red-200 dark:border-red-700 hover:bg-red-50 dark:hover:bg-red-900/30 disabled:opacity-50"
        >
          Delete
        </button>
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
          className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded w-64 dark:bg-gray-700 dark:text-gray-200 dark:placeholder-gray-500"
        />
        {SHOW_OPTIONS.map(o => (
          <button
            key={o.key}
            onClick={() => setShow(o.key)}
            aria-pressed={show === o.key}
            className={`px-2 py-1 rounded border ${show === o.key
              ? 'bg-blue-600 text-white border-blue-600'
              : 'text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50'}`}
          >
            {o.label} ({filterTags(tags, { show: o.key }).length})
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className={`text-sm py-6 text-center ${MUTED}`}>No tags match.</p>
      ) : (
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-x-auto">
          <table className="w-full text-xs text-gray-900 dark:text-gray-200">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-700/50 border-b border-gray-200 dark:border-gray-700">
                {COLUMNS.map(c => (
                  <th key={c.key} className="text-left px-3 py-2 font-medium" aria-sort={sort.col === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 font-medium">
                      {c.label}
                      {sort.col === c.key && <span className="text-blue-600 dark:text-blue-400 text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>}
                    </button>
                  </th>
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
