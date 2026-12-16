import { useState } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import EntityLink from '@ui/components/EntityLink';
import { formatDateOnly, friendlyLabel } from '@ui/utils/formatters';
import { accessFrom, accessSummary, accessUntil, accountName, employmentPeriod, periodKey, splitAccess } from './historyFormat';

// The History tab of a person: where they worked according to the HR source, and
// what their accounts held according to the source's own log
// (GET /api/identities/:id/history). It differs from the Timeline tab, which
// lists what Identity Atlas noticed between two syncs.

const TH = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-600 dark:text-gray-400';
const TD = 'px-3 py-2 text-sm text-gray-700 dark:text-gray-300';
const NOTE = 'text-sm text-gray-600 dark:text-gray-400';
const SUB = 'block text-xs text-gray-600 dark:text-gray-400';
const BADGE = 'ml-2 rounded px-1.5 py-0.5 text-xs font-medium';

function Table({ caption, head, children }) {
  return (
    <div className="overflow-x-auto rounded border border-gray-200 dark:border-gray-700">
      <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-gray-50 dark:bg-gray-700/50">
          <tr>{head.map(h => <th key={h} scope="col" className={TH}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-gray-200 dark:divide-gray-700">{children}</tbody>
      </table>
    </div>
  );
}

function Employment({ periods, onOpenDetail }) {
  if (periods.length === 0) return <p className={NOTE}>No HR source has delivered an employment history for this person.</p>;
  return (
    <Table caption="Employment history" head={['Period', 'Department', 'Job title', 'Manager', 'Source']}>
      {periods.map(p => (
        <tr key={`${p.validFrom}|${p.system}`}>
          <td className={`${TD} whitespace-nowrap`}>{employmentPeriod(p)}</td>
          <td className={TD}><EntityLink kind="context" id={p.contextId} label={p.department || '—'} onOpenDetail={onOpenDetail} /></td>
          <td className={TD}>{p.jobTitle || '—'}</td>
          <td className={TD}>
            {p.manager ? <EntityLink kind="identity" id={p.manager.id} label={p.manager.displayName || p.manager.id} onOpenDetail={onOpenDetail} /> : '—'}
          </td>
          <td className={TD}>{p.system || '—'}</td>
        </tr>
      ))}
    </Table>
  );
}

function ResourceCell({ period, onOpenDetail }) {
  const { resource } = period;
  return (
    <>
      {resource.known
        ? <EntityLink kind="resource" id={resource.id} label={resource.displayName} onOpenDetail={onOpenDetail} />
        : <span>{resource.displayName}</span>}
      {period.assignmentType === 'Eligible' && <span className={`${BADGE} bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300`}>Eligible</span>}
      {resource.deleted && <span className={`${BADGE} bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300`}>Deleted</span>}
      {resource.resourceType && <span className={SUB}>{friendlyLabel(resource.resourceType)}</span>}
    </>
  );
}

function When({ text, by }) {
  return <>{text}{by && <span className={SUB}>by {by}</span>}</>;
}

function Access({ rows, accounts, onOpenDetail }) {
  const several = accounts.length > 1;
  return (
    <Table caption="Access history" head={['Resource', ...(several ? ['Account'] : []), 'From', 'Until']}>
      {rows.map(p => (
        <tr key={periodKey(p)}>
          <td className={TD}><ResourceCell period={p} onOpenDetail={onOpenDetail} /></td>
          {several && <td className={TD}>{accountName(accounts, p.principalId)}</td>}
          <td className={TD}><When text={accessFrom(p)} by={p.startedBy} /></td>
          <td className={TD}><When text={accessUntil(p)} by={p.endedBy} /></td>
        </tr>
      ))}
    </Table>
  );
}

function AccessSection({ data, onOpenDetail }) {
  const [showUndated, setShowUndated] = useState(false);
  const { dated, undated } = splitAccess(data.access);
  const rows = showUndated ? [...dated, ...undated] : dated;
  return (
    <div className="space-y-3">
      <p className={NOTE}>
        {accessSummary(data.counts)}
        {data.sourcedSince && ` The earliest change on record is of ${formatDateOnly(data.sourcedSince)}; what was held before the log starts has no start date.`}
      </p>
      {dated.length === 0 && undated.length > 0 && !showUndated && (
        <p className={NOTE}>No source has recorded a change to this person’s access yet.</p>
      )}
      {rows.length > 0 && <Access rows={rows} accounts={data.accounts} onOpenDetail={onOpenDetail} />}
      {undated.length > 0 && (
        <button type="button" onClick={() => setShowUndated(v => !v)} aria-expanded={showUndated}
          className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">
          {showUndated ? 'Hide what has no dates' : `Show ${undated.length} held without a start date`}
        </button>
      )}
      {data.truncated && <p className="text-xs text-gray-600 dark:text-gray-400">Only the latest {data.access.length} periods are listed.</p>}
    </div>
  );
}

const H3 = 'text-sm font-semibold text-gray-900 dark:text-gray-100';

export default function PersonHistory({ identityId, authFetch, onOpenDetail }) {
  const { data, loading, error, reload } = useFetch(`/api/identities/${encodeURIComponent(identityId)}/history`, { authFetch });

  if (loading) return <p className={NOTE}>Loading the history…</p>;
  if (error) {
    return (
      <p role="alert" className="text-sm text-red-700 dark:text-red-300">
        Could not load the history ({error.message}).{' '}
        <button type="button" onClick={reload} className="underline hover:text-red-900 dark:hover:text-red-200">Retry</button>
      </p>
    );
  }
  if (!data) return null;

  return (
    <div className="space-y-6">
      <p className={NOTE}>What the sources state themselves, with their own dates. The Timeline tab lists what Identity Atlas noticed between two syncs.</p>
      <section className="space-y-3" aria-labelledby="history-employment">
        <h3 id="history-employment" className={H3}>Employment</h3>
        <Employment periods={data.employment} onOpenDetail={onOpenDetail} />
      </section>
      <section className="space-y-3" aria-labelledby="history-access">
        <h3 id="history-access" className={H3}>Access</h3>
        <AccessSection data={data} onOpenDetail={onOpenDetail} />
      </section>
    </div>
  );
}
