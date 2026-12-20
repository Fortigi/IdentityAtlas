// Admin → Audit Log → Users: who used Identity Atlas, most active first.
//
// One row per person (or read API key) over the chosen period. Clicking a name
// opens the timeline for that person. GET /api/admin/audit-log/users.
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import Select from '@ui/components/inputs/Select';
import EmptyState from '@ui/components/EmptyState';
import { inputClass } from '@ui/components/ui/inputStyles';
import { formatDate, formatRelativeTime } from '@ui/utils/formatters';

const PERIODS = [7, 30, 90, 365];
const TH = 'py-2 pr-3 font-medium';
const NUM = 'py-1.5 pr-3 text-right tabular-nums';

// The share of the busiest user's activity, as a bar behind the count.
function ActivityBar({ value, max }) {
  const width = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 rounded bg-surface-raised" aria-hidden="true">
        <div className="h-2 rounded bg-primary" style={{ width: `${width}%` }} />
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
    <div className="bg-surface rounded-lg border border-border p-5">
      <div className="flex items-end gap-3 mb-3">
        <div>
          <label htmlFor="audit-period" className="block text-xs font-medium text-text mb-1">Period</label>
          <Select
            id="audit-period"
            value={days}
            onChange={e => onDaysChange(Number(e.target.value))}
            className={inputClass('md')}
            wrapperClassName="w-44"
          >
            {PERIODS.map(p => <option key={p} value={p}>Last {p} days</option>)}
          </Select>
        </div>
      </div>

      {error && <p className="text-sm text-danger">Could not load the users ({error.message}).</p>}
      {loading && <p className="text-sm text-text-muted">Loading…</p>}
      {!loading && !error && users.length === 0 && (
        <EmptyState title="Nobody was recorded in this period" hint="People appear here once they sign in or change something while recording is on." />
      )}
      {!loading && users.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-text-muted">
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
              <tr key={u.userName} className="border-t border-border text-text">
                <td className="py-1.5 pr-3">
                  <button type="button" onClick={() => onPickUser(u.userName)} className="text-info hover:underline text-left break-all">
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
