// Admin → Audit Log → Users: who used Identity Atlas, most active first.
//
// One row per person (or read API key) over the chosen period. Clicking a name
// opens the timeline for that person. GET /api/admin/audit-log/users.
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import Select from '@ui/components/inputs/Select';
import EmptyState from '@ui/components/EmptyState';
import { formatDate, formatRelativeTime } from '@ui/utils/formatters';

const PERIODS = [7, 30, 90, 365];
const TH = 'py-2 pr-3 font-medium';
const NUM = 'py-1.5 pr-3 text-right tabular-nums';

// The share of the busiest user's activity, as a bar behind the count.
function ActivityBar({ value, max }) {
  const width = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 rounded bg-gray-100 dark:bg-gray-700" aria-hidden="true">
        <div className="h-2 rounded bg-blue-600 dark:bg-blue-500" style={{ width: `${width}%` }} />
      </div>
      <span className="w-14 text-right tabular-nums">{value.toLocaleString()}</span>
    </div>
  );
}

// The period lives with the page, so a Refresh (which remounts this view) keeps it.
export default function AuditUsers({ days, onDaysChange, onPickUser }) {
  const { authFetch } = useAuth();
  const { data, loading, error } = useFetch(`/api/admin/audit-log/users?days=${days}`, { authFetch });
  const users = data?.users || [];
  const max = users.reduce((m, u) => Math.max(m, u.total), 0);

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-5">
      <div className="flex items-end gap-3 mb-3">
        <div>
          <label htmlFor="audit-period" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Period</label>
          <Select
            id="audit-period"
            value={days}
            onChange={e => onDaysChange(Number(e.target.value))}
            className="px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-200"
            wrapperClassName="w-44"
          >
            {PERIODS.map(p => <option key={p} value={p}>Last {p} days</option>)}
          </Select>
        </div>
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-300">Could not load the users ({error.message}).</p>}
      {loading && <p className="text-sm text-gray-600 dark:text-gray-400">Loading…</p>}
      {!loading && !error && users.length === 0 && (
        <EmptyState title="Nobody was recorded in this period" hint="People appear here once they sign in or change something while recording is on." />
      )}
      {!loading && users.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-600 dark:text-gray-400">
              <th className={TH}>User</th>
              <th className={`${TH} w-1/4`}>Activity</th>
              <th className={`${TH} text-right`}>Sign-ins</th>
              <th className={`${TH} text-right`}>Changes</th>
              <th className={`${TH} text-right`}>Views</th>
              <th className={`${TH} text-right`}>Days active</th>
              <th className="py-2 font-medium">Last seen</th>
            </tr>
          </thead>
          <tbody>
            {users.map(u => (
              <tr key={u.userName} className="border-t border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100">
                <td className="py-1.5 pr-3">
                  <button type="button" onClick={() => onPickUser(u.userName)} className="text-blue-700 dark:text-blue-400 hover:underline text-left break-all">
                    {u.userName}
                  </button>
                </td>
                <td className="py-1.5 pr-3"><ActivityBar value={u.total} max={max} /></td>
                <td className={NUM}>{u.signins.toLocaleString()}</td>
                <td className={NUM}>{u.writes.toLocaleString()}</td>
                <td className={NUM}>{u.reads.toLocaleString()}</td>
                <td className={NUM}>{u.activeDays.toLocaleString()}</td>
                <td className="py-1.5 whitespace-nowrap" title={formatDate(u.lastSeen)}>{formatRelativeTime(u.lastSeen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
