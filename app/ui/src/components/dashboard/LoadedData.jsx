// "What is loaded" — the main part of the Home page: the totals (each opens its
// list), a table per connected system, and resources and accounts by kind.
// Also owns the two states where there is nothing to show: the database is
// empty (onboarding), or the counts could not be loaded (retry, never the
// onboarding call to action — a load error is not an empty database).

import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { formatCompactNumber, formatRelativeTime } from '@ui/utils/formatters';
import { tileModels, kindBars, systemRows } from './loadedSummary';

const TONE = { up: 'text-lime-800 dark:text-lime-400', down: 'text-gray-600 dark:text-gray-400', flat: 'text-gray-600 dark:text-gray-400' };

function Tile({ tile, onNavigate }) {
  const body = (
    <>
      <span className="text-sm text-gray-600 dark:text-gray-400">{tile.label}</span>
      <span className="text-3xl font-bold tabular-nums text-gray-900 dark:text-white">{tile.display}</span>
      {tile.sub && <span className={`text-xs ${TONE[tile.tone]}`}>{tile.sub}</span>}
    </>
  );
  const cls = 'flex flex-col gap-1 rounded-xl border border-gray-200 bg-white p-4 text-left dark:border-gray-700 dark:bg-gray-800';
  if (!tile.page || !tile.value) return <div className={cls}>{body}</div>;
  return (
    <button type="button" onClick={() => onNavigate?.(tile.page)}
      className={`${cls} transition-colors hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:hover:border-blue-500`}>
      {body}
    </button>
  );
}

const NUM = 'px-4 py-2.5 text-right tabular-nums';

function SystemsTable({ onNavigate }) {
  const { authFetch } = useAuth();
  const { data, loading } = useFetch('/api/systems', { authFetch });
  const { rows, total } = systemRows(data);
  return (
    <section aria-labelledby="per-system" className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
      <div className="flex items-baseline justify-between gap-2 px-4 pt-4 pb-3">
        <h3 id="per-system" className="text-base font-bold text-gray-900 dark:text-white">Per system</h3>
        <button type="button" onClick={() => onNavigate?.('systems')} className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-400">Open systems</button>
      </div>
      {loading && !data ? <p className="px-4 pb-4 text-sm text-gray-600 dark:text-gray-400">Loading…</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="bg-gray-50 text-xs text-gray-600 dark:bg-gray-700/50 dark:text-gray-300">
              <tr>
                <th scope="col" className="px-4 py-2 text-left font-semibold">System</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">Accounts</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">Resources</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">Assignments</th>
                <th scope="col" className="px-4 py-2 text-left font-semibold">Last sync</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-900 dark:divide-gray-700 dark:text-gray-100">
              {rows.map(r => (
                <tr key={r.id}>
                  <th scope="row" className="px-4 py-2.5 text-left font-medium">
                    {r.name}<span className="block text-xs font-normal text-gray-600 dark:text-gray-400">{r.type}</span>
                  </th>
                  <td className={NUM}>{formatCompactNumber(r.accounts)}</td>
                  <td className={NUM}>{formatCompactNumber(r.resources)}</td>
                  <td className={NUM}>{formatCompactNumber(r.assignments)}</td>
                  <td className="px-4 py-2.5 text-gray-700 dark:text-gray-300">{r.lastSyncAt ? formatRelativeTime(r.lastSyncAt) : 'Never'}</td>
                </tr>
              ))}
            </tbody>
            {rows.length > 1 && (
              <tfoot className="bg-gray-50 font-semibold text-gray-900 dark:bg-gray-700/50 dark:text-white">
                <tr>
                  <td className="px-4 py-2.5">{rows.length} systems</td>
                  <td className={NUM}>{formatCompactNumber(total.accounts)}</td>
                  <td className={NUM}>{formatCompactNumber(total.resources)}</td>
                  <td className={NUM}>{formatCompactNumber(total.assignments)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}

function KindBars({ title, kinds }) {
  const bars = kindBars(kinds);
  if (!bars.length) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-base font-bold text-gray-900 dark:text-white">{title}</h3>
      <ul className="space-y-1.5">
        {bars.map(b => (
          <li key={b.label} className="grid grid-cols-[9rem_minmax(0,1fr)_4rem] items-center gap-3 text-sm">
            <span className="truncate text-gray-800 dark:text-gray-200">{b.label}</span>
            <span className="h-2.5 rounded bg-gray-100 dark:bg-gray-700" aria-hidden="true">
              <span className="block h-2.5 rounded bg-lime-700 dark:bg-lime-500" style={{ width: `${b.pct}%` }} />
            </span>
            <span className="text-right tabular-nums text-gray-600 dark:text-gray-400">{b.count.toLocaleString('en-US')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatsErrorState({ reload }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-700 dark:bg-red-900/20">
      <h3 className="mb-1 text-base font-semibold text-red-800 dark:text-red-300">Couldn&apos;t load the dashboard</h3>
      <p className="mx-auto mb-4 max-w-md text-sm text-red-700 dark:text-red-400">
        There was a problem reaching the server. This is a load error — not an empty database, so your data is safe.
      </p>
      <button type="button" onClick={reload}
        className="rounded bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-600">
        Retry
      </button>
    </div>
  );
}

function NoDataState({ onNavigate }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white py-10 text-center dark:border-gray-700 dark:bg-gray-800">
      <p className="mb-4 text-sm text-gray-700 dark:text-gray-300">No data loaded yet.</p>
      <button type="button" onClick={() => onNavigate?.('admin')}
        className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
        Configure a crawler →
      </button>
      <p className="mt-3 text-xs text-gray-600 dark:text-gray-400">
        Connect Entra ID, upload CSV exports, or click &quot;Load Demo Data&quot; in Admin → Crawlers.
      </p>
    </div>
  );
}

function Loaded({ stats, onNavigate, onShowTrends }) {
  const { authFetch } = useAuth();
  const { data: breakdown } = useFetch('/api/admin/dashboard-breakdown', { authFetch });
  const tiles = tileModels(stats, breakdown?.weekAgo);
  const hasKinds = kindBars(breakdown?.resourceKinds).length || kindBars(breakdown?.accountKinds).length;
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white">What is loaded</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {stats.lastSyncAt && <>Newest data {formatRelativeTime(stats.lastSyncAt)} · </>}
          <button type="button" onClick={onShowTrends} className="font-medium text-blue-700 hover:underline dark:text-blue-400">See how it grows</button>
        </p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3">
        {tiles.map(t => <Tile key={t.key} tile={t} onNavigate={onNavigate} />)}
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <SystemsTable onNavigate={onNavigate} />
        {hasKinds ? (
          <div className="min-w-0 flex-[1_1_20rem] space-y-5 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
            <KindBars title="Resources by kind" kinds={breakdown?.resourceKinds} />
            <KindBars title="Accounts by kind" kinds={breakdown?.accountKinds} />
          </div>
        ) : null}
      </div>
    </>
  );
}

export default function LoadedData({ stats, loading, error, reload, onNavigate, onShowTrends }) {
  let body;
  if (loading) body = <p className="text-sm text-gray-600 dark:text-gray-400">Loading…</p>;
  else if (error) body = <StatsErrorState reload={reload} />;
  else if (!stats?.hasData) body = <NoDataState onNavigate={onNavigate} />;
  else body = <Loaded stats={stats} onNavigate={onNavigate} onShowTrends={onShowTrends} />;
  return <section aria-label="What is loaded" className="flex flex-col gap-4">{body}</section>;
}
