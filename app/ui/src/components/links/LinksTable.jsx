import { useState } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import { splitByLevel } from './linkFormat';

// The table both link pages share: it reads one of the two link endpoints, says
// so while loading or when it failed (with Retry), and lists the strong and
// moderate links. The weak ones wait behind a button.
//
//   url        the endpoint, read once when the table mounts
//   columns    (data) => [{ key, label, render(link), align? }]: built per answer, as a
//              column may need its totals
//   rowKey     (link) => string
//   intro      (data) => JSX above the table
//   empty      what to say when the answer holds no links at all
//   caption    the table's accessible name

const TH = 'px-3 py-2 text-xs font-medium uppercase tracking-wide text-gray-600 dark:text-gray-400';
const TD = 'px-3 py-2 text-sm text-gray-700 dark:text-gray-300';

function align(column) {
  return column.align === 'right' ? 'text-right' : 'text-left';
}

// A read that took too long is the API's 503: it says what to do about it.
function errorText(error) {
  if (error.message === 'HTTP 503') return 'This comparison took too long. Try again, or look at a smaller unit.';
  return `Could not load the comparison (${error.message}).`;
}

function Truncation({ data, listed }) {
  if (!data.truncated && !data.candidatesTruncated) return null;
  return (
    <p className="text-xs text-gray-600 dark:text-gray-400">
      {data.truncated && `The strongest ${listed} of ${data.total} are listed. `}
      {data.candidatesTruncated && 'Not everything could be compared: the most common ones were.'}
    </p>
  );
}

/**
 * The rows of an answer: the strong and moderate ones as a table, the weak ones
 * behind a button. Shared with the movers overview, which reads two lists at once.
 *   links, columns [{ key, label, render(link), align? }], rowKey, caption, empty
 */
export function LinkRows({ links, columns: cols, rowKey, caption, empty }) {
  const [showWeak, setShowWeak] = useState(false);
  const { shown, weak } = splitByLevel(links);
  const rows = showWeak ? [...shown, ...weak] : shown;
  return (
    <>
      {links.length === 0 && <p className="text-sm text-gray-600 dark:text-gray-400">{empty}</p>}
      {links.length > 0 && shown.length === 0 && !showWeak && (
        <p className="text-sm text-gray-600 dark:text-gray-400">Nothing stands out: every link is weak.</p>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded border border-gray-200 dark:border-gray-700">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <caption className="sr-only">{caption}</caption>
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>{cols.map(c => <th key={c.key} scope="col" className={`${TH} ${align(c)}`}>{c.label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {rows.map(link => (
                <tr key={rowKey(link)}>
                  {cols.map(c => <td key={c.key} className={`${TD} ${align(c)}`}>{c.render(link)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {weak.length > 0 && (
        <button type="button" onClick={() => setShowWeak(v => !v)} aria-expanded={showWeak}
          className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">
          {showWeak ? 'Hide the weak links' : `Show ${weak.length} weak ${weak.length === 1 ? 'link' : 'links'}`}
        </button>
      )}
    </>
  );
}

/** A failed read of a comparison, with Retry. */
export function LinksError({ error, reload }) {
  return (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      {errorText(error)}{' '}
      <button type="button" onClick={reload} className="underline hover:text-red-900 dark:hover:text-red-200">Retry</button>
    </p>
  );
}

export default function LinksTable({ url, authFetch, columns, rowKey, intro, empty, caption }) {
  const { data, loading, error, reload } = useFetch(url, { authFetch });

  if (loading) return <p className="text-sm text-gray-600 dark:text-gray-400">Comparing…</p>;
  if (error) return <LinksError error={error} reload={reload} />;
  if (!data) return null;

  const links = data.links || [];
  return (
    <div className="space-y-3">
      {intro?.(data)}
      <LinkRows links={links} columns={columns(data)} rowKey={rowKey} caption={caption} empty={empty} />
      <Truncation data={data} listed={links.length} />
    </div>
  );
}
