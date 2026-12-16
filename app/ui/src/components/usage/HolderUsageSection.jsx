// "Who holds access" on a resource's Activity tab: everyone who holds access here
// and what was seen of them. Facts only: no verdict, no colour, sorted by name.
// It is the one part of that tab a context owner may read.
//
// On a place (a share, a folder, a site, a list) it lists every permission that
// applies there, with where an inherited one is set; on a permission's own page,
// that permission's holders only.

import { useState } from 'react';
import { pillClass } from '@ui/utils/pillStyles';
import { triggerDownload } from '@ui/utils/download';
import EntityLink from '@ui/components/EntityLink';
import UseAnswer from './UseAnswer';
import { filterHolders, holderFacets, holdersCsv, holdersOf, howHeld, introText } from './holderUsage.helpers';

const PAGE = 25;
const cell = 'px-4 py-2 text-sm text-gray-900 dark:text-gray-100 align-top';
const LINK = 'text-left text-blue-700 hover:underline dark:text-blue-300';

function PermissionCell({ h, onOpenDetail }) {
  return (
    <td className={cell}>
      <EntityLink kind="resource" id={h.grantId} label={h.grantName} accessible={h.grantAccessible} onOpenDetail={onOpenDetail} className={LINK} />
      {h.setOnName && (
        <span className="block text-xs text-gray-600 dark:text-gray-400">
          Set on <EntityLink kind="resource" id={h.setOnId} label={h.setOnName} accessible={h.setOnAccessible} onOpenDetail={onOpenDetail} className={LINK} />
        </span>
      )}
    </td>
  );
}

function Row({ h, withPermission, onOpenDetail }) {
  return (
    <tr className="border-t border-gray-200 dark:border-gray-700">
      <td className={cell}>
        <EntityLink kind="user" id={h.principalId} label={h.displayName || h.principalId} accessible={h.accessible} onOpenDetail={onOpenDetail} className={LINK} />
      </td>
      {withPermission && <PermissionCell h={h} onOpenDetail={onOpenDetail} />}
      <td className={`${cell} text-gray-700 dark:text-gray-300`}>{howHeld(h)}</td>
      <td className={cell}><UseAnswer usage={h.usage} /></td>
    </tr>
  );
}

export default function HolderUsageSection({ data, onOpenDetail }) {
  const [use, setUse] = useState('any');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const holders = holdersOf(data);
  const withPermission = !data?.forPermission;
  const headers = withPermission ? ['Account', 'Permission', 'How it is held', 'Use'] : ['Account', 'How it is held', 'Use'];
  const rows = filterHolders(holders, { use, search });
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const name = data?.place?.displayName || 'resource';
  return (
    <section aria-label="Who holds access" className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg">
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="max-w-2xl">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">
            Who holds access <span className="text-xs font-normal text-gray-600 dark:text-gray-500">({holders.length})</span>
          </h3>
          <p className="text-sm text-gray-700 dark:text-gray-300">{introText(data)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="search" aria-label="Search who holds access" placeholder="Name" value={search} onChange={e => { setPage(0); setSearch(e.target.value); }}
            className="w-44 px-2 py-1 text-sm rounded border border-gray-300 bg-white dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:placeholder-gray-500" />
          <button type="button" disabled={!rows.length} onClick={() => triggerDownload(`${name} - use of access.csv`, new Blob([holdersCsv(rows)], { type: 'text/csv;charset=utf-8;' }))}
            className="px-3 py-1.5 text-sm rounded border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50">
            Export {rows.length} to CSV
          </button>
        </div>
      </div>
      {data?.truncated && <p className="mx-4 mb-3 text-sm text-amber-800 dark:text-amber-300">Only the first {holders.length.toLocaleString()} are listed.</p>}
      <div role="group" aria-label="Use" className="flex flex-wrap items-center gap-1 px-4 pb-3">
        {holderFacets(holders).map(o => (
          <button key={o.key} type="button" aria-pressed={use === o.key} onClick={() => { setPage(0); setUse(o.key); }} className={pillClass(use === o.key)}>
            {o.label} {o.count}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-gray-700/50">
            <tr>{headers.map(t => <th key={t} scope="col" className="px-4 py-2 text-left text-xs font-semibold text-gray-600 dark:text-gray-400">{t}</th>)}</tr>
          </thead>
          <tbody>
            {rows.slice(at * PAGE, (at + 1) * PAGE).map(h => (
              <Row key={`${h.principalId}:${h.grantId}`} h={h} withPermission={withPermission} onOpenDetail={onOpenDetail} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-400">
        <span>{rows.length ? `${at * PAGE + 1}–${Math.min(rows.length, (at + 1) * PAGE)} of ${rows.length}` : 'Nothing matches'}</span>
        <span className="flex gap-1">
          <button type="button" className={pillClass(false)} disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button>
          <button type="button" className={pillClass(false)} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button>
        </span>
      </div>
    </section>
  );
}
