// Admin → Audit Log → Timeline: the log itself, newest first.
//
// Filters on one user, one kind of event and a piece of the path or name. A row
// opens to show what was sent with the request (filters, search terms, the body
// of a change). GET /api/admin/audit-log, paged with "Show older".
import { Fragment, useCallback, useEffect, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useDebouncedValue } from '@ui/hooks/useDebouncedValue';
import Select from '@ui/components/inputs/Select';
import EmptyState from '@ui/components/EmptyState';
import { formatDate } from '@ui/utils/formatters';
import { KIND_BADGES, KIND_LABELS, describeEvent, eventsUrl, outcomeOf } from './auditLog.helpers';

export const PAGE_SIZE = 100;
const INPUT = 'px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-200 dark:placeholder-gray-500';
const TH = 'py-2 pr-3 font-medium';

// One page at a time, appended; the loaded pages belong to the filters they were
// loaded for (`key`), so a filter change shows "loading", not the old rows.
function useAuditEvents(filters, refresh) {
  const { authFetch } = useAuth();
  const { user, kind, q } = filters;
  const key = JSON.stringify([user, kind, q, refresh]);
  const [state, setState] = useState({ key: null, events: [], nextBefore: null, error: null });

  const fetchPage = useCallback(async (before) => {
    const r = await authFetch(eventsUrl({ user, kind, q, before, limit: PAGE_SIZE }));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }, [authFetch, user, kind, q]);

  useEffect(() => {
    let cancelled = false;
    fetchPage(null).then(
      d => { if (!cancelled) setState({ key, events: d.events || [], nextBefore: d.nextBefore ?? null, error: null }); },
      e => { if (!cancelled) setState({ key, events: [], nextBefore: null, error: e.message }); },
    );
    return () => { cancelled = true; };
  }, [fetchPage, key]);

  const loadOlder = async () => {
    try {
      const d = await fetchPage(state.nextBefore);
      setState(s => ({ ...s, events: [...s.events, ...(d.events || [])], nextBefore: d.nextBefore ?? null }));
    } catch (e) {
      setState(s => ({ ...s, error: e.message }));
    }
  };

  return { ...state, loading: state.key !== key, loadOlder };
}

function Outcome({ statusCode }) {
  const outcome = outcomeOf(statusCode);
  if (outcome === 'ok') return <span className="text-gray-600 dark:text-gray-400">OK</span>;
  return (
    <span className="px-1.5 py-0.5 rounded text-xs bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300">
      {outcome === 'refused' ? 'Refused' : 'Failed'} ({statusCode})
    </span>
  );
}

function EventRow({ event, open, onToggle, onPickUser }) {
  return (
    <Fragment>
      <tr className="border-t border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100 align-top">
        <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(event.occurredAt)}</td>
        <td className="py-1.5 pr-3">
          <button type="button" onClick={() => onPickUser(event.userName)} className="text-blue-700 dark:text-blue-400 hover:underline text-left break-all">
            {event.userName}
          </button>
        </td>
        <td className="py-1.5 pr-3">
          <span className={`px-1.5 py-0.5 rounded text-xs mr-2 ${KIND_BADGES[event.kind] || KIND_BADGES.read}`}>{KIND_LABELS[event.kind] || event.kind}</span>
          {describeEvent(event)}
        </td>
        <td className="py-1.5 pr-3">
          <code className="text-xs text-gray-700 dark:text-gray-300 break-all">{event.method} {event.path}</code>
        </td>
        <td className="py-1.5 pr-3 whitespace-nowrap"><Outcome statusCode={event.statusCode} /></td>
        <td className="py-1.5 text-right whitespace-nowrap">
          {event.details && (
            <button type="button" onClick={onToggle} aria-expanded={open} className="text-xs text-blue-700 dark:text-blue-400 hover:underline">
              {open ? 'Hide details' : 'Details'}
            </button>
          )}
        </td>
      </tr>
      {open && (
        <tr className="bg-gray-50 dark:bg-gray-700/50">
          <td colSpan={6} className="px-3 py-2">
            <pre className="text-xs text-gray-900 dark:text-gray-100 whitespace-pre-wrap break-all max-h-80 overflow-auto">{JSON.stringify(event.details, null, 2)}</pre>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

export default function AuditTimeline({ user, onUserChange, refresh }) {
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 300);
  const [openId, setOpenId] = useState(null);
  const { events, nextBefore, error, loading, loadOlder } = useAuditEvents({ user, kind, q }, refresh);

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-5">
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <div>
          <label htmlFor="audit-search" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Search</label>
          <input id="audit-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Part of a name or path" className={`${INPUT} w-64`} />
        </div>
        <div>
          <label htmlFor="audit-kind" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Show</label>
          <Select id="audit-kind" value={kind} onChange={e => setKind(e.target.value)} className={INPUT} wrapperClassName="w-44">
            <option value="">Everything</option>
            <option value="signin">Sign-ins</option>
            <option value="write">Changes</option>
            <option value="read">Views</option>
          </Select>
        </div>
        {user && (
          <span className="inline-flex items-center gap-2 px-2 py-1 rounded bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300 text-sm">
            Only {user}
            <button type="button" onClick={() => onUserChange(null)} aria-label={`Stop filtering on ${user}`} className="font-semibold hover:underline">✕</button>
          </span>
        )}
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-300 mb-2">Could not load the audit log ({error}).</p>}
      {loading && <p className="text-sm text-gray-600 dark:text-gray-400">Loading…</p>}
      {!loading && !error && events.length === 0 && (
        <EmptyState title="Nothing recorded for this selection" hint="Events appear here as people use Identity Atlas. What is recorded is set above." />
      )}
      {!loading && events.length > 0 && (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-600 dark:text-gray-400">
                <th className={TH}>When</th>
                <th className={TH}>Who</th>
                <th className={TH}>What</th>
                <th className={TH}>Request</th>
                <th className={TH}>Result</th>
                <th className="py-2 font-medium"><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody>
              {events.map(e => (
                <EventRow
                  key={e.id}
                  event={e}
                  open={openId === e.id}
                  onToggle={() => setOpenId(openId === e.id ? null : e.id)}
                  onPickUser={onUserChange}
                />
              ))}
            </tbody>
          </table>
          {nextBefore != null && (
            <button type="button" onClick={loadOlder} className="mt-3 px-4 py-1.5 text-sm font-medium rounded border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700">
              Show older
            </button>
          )}
        </>
      )}
    </div>
  );
}
