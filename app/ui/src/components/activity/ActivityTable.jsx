// The table both Activity tabs share: one row per counterpart and activity type.
// The first column differs (a resource on an account's tab, an account on a
// resource's tab), so the caller renders it; the measures are the same.

import { formatDate, formatDateOnly } from '@ui/utils/formatters';
import { activityLabel, countText, rowKey } from './activity.helpers';

const TH = 'py-1 pr-3 font-medium';
const TD = 'py-1.5 pr-3 align-top';

function Refused({ row }) {
  if (!row.lastRefused) return <span className="text-gray-500 dark:text-gray-400">—</span>;
  const count = countText(row.refused, null);
  return (
    <span className="text-amber-700 dark:text-amber-300">
      {count ? `${count}, last ` : 'Last '}{formatDate(row.lastRefused)}
    </span>
  );
}

export default function ActivityTable({ rows, firstColumn, renderFirst }) {
  return (
    <table className="min-w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-gray-600 dark:text-gray-400">
          <th scope="col" className={TH}>{firstColumn}</th>
          <th scope="col" className={TH}>Activity</th>
          <th scope="col" className={TH}>Last seen</th>
          <th scope="col" className={TH}>How often</th>
          <th scope="col" className={TH}>Refused</th>
          <th scope="col" className="py-1 font-medium">Measured on</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
        {rows.map(row => (
          <tr key={rowKey(row)}>
            <td className={`${TD} text-gray-900 dark:text-gray-100`}>{renderFirst(row)}</td>
            <td className={`${TD} text-gray-700 dark:text-gray-300`}>{activityLabel(row.activityType)}</td>
            <td className={`${TD} text-gray-700 dark:text-gray-300`}>{row.lastSeen ? formatDate(row.lastSeen) : '—'}</td>
            <td className={`${TD} text-gray-700 dark:text-gray-300`}>
              {countText(row.events, row.countedFrom) || <span className="text-gray-500 dark:text-gray-400">Not counted</span>}
            </td>
            <td className={TD}><Refused row={row} /></td>
            <td className="py-1.5 align-top text-gray-600 dark:text-gray-400">{formatDateOnly(row.measuredAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The note under a list that was cut off at the server's row limit. */
export function TruncatedNote({ truncated }) {
  if (!truncated) return null;
  return (
    <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
      Only the most recent rows are shown.
    </p>
  );
}
