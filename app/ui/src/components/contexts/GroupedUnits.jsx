import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { groupSummary, namesLine, rolesLine } from './groupedUnits.helpers';

// The page of a grouping of an uploaded list ("Active › Quality Assurance"):
// it has no members of its own, so it lists the units under it, each with its
// member count, who is Accountable and Responsible for it, and the roles its
// members have there. A unit's name opens it where the page may link
// (openContext, contextOpener.js).

const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-400';
const TD = 'px-3 py-2 align-top text-sm text-gray-800 dark:text-gray-200';

export default function GroupedUnits({ contextId, openContext }) {
  const { authFetch } = useAuth();
  const { data, loading, error } = useFetch(`/api/contexts/${contextId}/grouped-units`, { authFetch, initialData: { data: [], truncated: false } });
  const units = data?.data ?? [];

  return (
    <section data-testid="grouped-units" className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-6">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
        In this group
        {!loading && !error && <span className="ml-2 text-sm font-normal text-gray-600 dark:text-gray-400">{groupSummary(units)}</span>}
      </h3>
      <GroupedUnitsBody units={units} loading={loading} error={error} truncated={!!data?.truncated} openContext={openContext} />
    </section>
  );
}

function GroupedUnitsBody({ units, loading, error, truncated, openContext }) {
  if (loading) return <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">Loading the units in this group…</p>;
  if (error) return <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">The units in this group could not be loaded.</p>;
  if (units.length === 0) return <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">No units are in this group.</p>;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
        <thead>
          <tr><th className={TH}>Unit</th><th className={TH}>Members</th><th className={TH}>Accountable</th><th className={TH}>Responsible</th><th className={TH}>Roles</th></tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
          {units.map(u => <UnitRow key={u.id} unit={u} open={openContext?.(u)} />)}
        </tbody>
      </table>
      {truncated && <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">Only the first {units.length} units are shown.</p>}
    </div>
  );
}

function UnitRow({ unit, open }) {
  return (
    <tr>
      <td className={TD}>
        {open
          ? <button type="button" onClick={open} className="text-left font-medium text-blue-700 hover:underline dark:text-blue-300">{unit.displayName}</button>
          : <span className="font-medium">{unit.displayName}</span>}
      </td>
      <td className={TD}>{unit.members}</td>
      <td className={TD}>{namesLine(unit.accountable)}</td>
      <td className={TD}>{namesLine(unit.responsible)}</td>
      <td className={TD}>{rolesLine(unit.roles)}</td>
    </tr>
  );
}
