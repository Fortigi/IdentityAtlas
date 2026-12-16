import { useState } from 'react';
import { pillClass } from '@ui/utils/pillStyles';
import { friendlyLabel } from '@ui/utils/formatters';
import { triggerDownload } from '@ui/utils/download';
import EntityLink from '@ui/components/EntityLink';
import { detailTarget } from './accessGraphPresentation';
import { holdingFacets, filterHoldings, holdingsCsv, syncedNote, hasUsage, HOW_LABELS } from './accessGraphHoldings';
import { usageText } from './holdingUsage';

const PAGE = 25;
const HEADERS = ['Name', 'Type', 'How it is held', 'Through'];
const HOW_CHIP = {
  direct: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  role: 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  nested: 'bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
  eligible: 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  owner: 'bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300',
};
const USE_CHIP = {
  used: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
  notUsed: 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  notMeasured: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};
const cell = 'px-4 py-2 text-sm text-gray-900 dark:text-gray-100 align-top';

// Whether the permission is used. Empty for what has no answer: a group or a role
// is not a permission on a place, so there is nothing to measure it against.
function UseCell({ usage }) {
  const text = usageText(usage);
  if (!text) return <td className={`${cell} text-gray-500 dark:text-gray-400`}>—</td>;
  return (
    <td className={cell}>
      <span className={`inline-block px-2 rounded-full text-xs font-medium ${USE_CHIP[text.key]}`}>{text.main}</span>
      {text.detail && <span className="block text-xs text-gray-600 dark:text-gray-400">{text.detail}</span>}
      {text.also && <span className="block text-xs text-amber-800 dark:text-amber-300">{text.also}</span>}
    </td>
  );
}

function Pills({ label, options, value, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-xs text-gray-600 dark:text-gray-400 mr-1">{label}</span>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1">
        {options.map(o => (
          <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)} className={pillClass(value === o.key)}>
            {o.label} {o.count}
          </button>
        ))}
      </div>
    </div>
  );
}

function Row({ h, withUse, onOpenDetail }) {
  const target = detailTarget({ kind: 'resource', type: h.type });
  const copyOf = syncedNote(h);
  return (
    <tr className="border-t border-gray-200 dark:border-gray-700">
      <td className={cell}>
        <EntityLink kind={target} id={h.id} label={h.label} accessible={h.accessible} onOpenDetail={onOpenDetail}
          className="text-left text-blue-700 hover:underline dark:text-blue-300" />
        {copyOf && <span className="block text-xs text-gray-600 dark:text-gray-400">{copyOf}</span>}
      </td>
      <td className={cell}>{friendlyLabel(h.type || '')}</td>
      <td className={cell}><span className={`inline-block px-2 rounded-full text-xs font-medium ${HOW_CHIP[h.how] || HOW_CHIP.direct}`}>{HOW_LABELS[h.how] || h.how}</span></td>
      <td className={`${cell} text-gray-700 dark:text-gray-300`}>{h.through.join(', ') || '—'}</td>
      {withUse && <UseCell usage={h.usage} />}
    </tr>
  );
}

// Under the graph of an account: everything it holds, filterable by what it is
// and how it is held, searchable, and exportable — all of a filter, not a page.
// `fromCard`: the filter was set by a stacked card, with a way back to all.
export default function HoldingsList({ data, error, filter, onFilter, name, fromCard, onShowAll, onOpenDetail }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  if (error) return <p className="text-sm text-red-700 dark:text-red-300">What this account holds could not be loaded: {error.message}</p>;
  if (!data) return null;
  const withUse = hasUsage(data.holdings);
  const headers = withUse ? [...HEADERS, 'Use'] : HEADERS;
  const facets = holdingFacets(data.holdings, filter);
  const rows = filterHoldings(data.holdings, { ...filter, search });
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const set = (next) => { setPage(0); onFilter(next); };
  return (
    <section id="access-graph-holdings" aria-label={`Everything ${name} holds`} className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg scroll-mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Everything {name} holds</h3>
        <div className="flex flex-wrap items-center gap-2">
          <input type="search" aria-label="Search what it holds" placeholder="Name" value={search} onChange={e => { setPage(0); setSearch(e.target.value); }}
            className="w-44 px-2 py-1 text-sm rounded border border-gray-300 bg-white dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:placeholder-gray-500" />
          <button type="button" disabled={!rows.length} onClick={() => triggerDownload(`${name} - holdings.csv`, new Blob([holdingsCsv(rows)], { type: 'text/csv;charset=utf-8;' }))}
            className="px-3 py-1.5 text-sm rounded border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50">
            Export {rows.length} to CSV
          </button>
        </div>
      </div>
      {fromCard && (
        <p className="mx-4 mb-3 px-3 py-1.5 rounded bg-blue-50 text-sm text-blue-800 dark:bg-blue-900/20 dark:text-blue-300">
          Showing what the stacked card stands for. <button type="button" onClick={onShowAll} className="underline">Show everything</button>
        </p>
      )}
      {data.truncated && <p className="mx-4 mb-3 text-sm text-amber-800 dark:text-amber-300">Only the first {data.holdings.length.toLocaleString()} are listed.</p>}
      <div className="flex flex-wrap gap-x-6 gap-y-2 px-4 pb-3">
        <Pills label="What" options={facets.what} value={filter.what} onChange={what => set({ what, how: 'any' })} />
        <Pills label="How" options={facets.how} value={filter.how} onChange={how => set({ ...filter, how })} />
        {withUse && <Pills label="Use" options={facets.use} value={filter.use || 'any'} onChange={use => set({ ...filter, use })} />}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-gray-700/50">
            <tr>{headers.map(t => <th key={t} scope="col" className="px-4 py-2 text-left text-xs font-semibold text-gray-600 dark:text-gray-400">{t}</th>)}</tr>
          </thead>
          <tbody>{rows.slice(at * PAGE, (at + 1) * PAGE).map(h => <Row key={`${h.id}:${h.how}`} h={h} withUse={withUse} onOpenDetail={onOpenDetail} />)}</tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-400">
        <span>{rows.length ? `${at * PAGE + 1}–${Math.min(rows.length, (at + 1) * PAGE)} of ${rows.length}` : 'Nothing matches'} · the export takes all {rows.length}</span>
        <span className="flex gap-1">
          <button type="button" className={pillClass(false)} disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button>
          <button type="button" className={pillClass(false)} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button>
        </span>
      </div>
    </section>
  );
}
