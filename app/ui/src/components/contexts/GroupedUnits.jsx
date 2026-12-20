import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import Card from '@ui/components/ui/Card';
import { TD_CLS, TH_CLS } from '@ui/components/ui/tableStyles';
import { groupSummary, namesLine, rolesLine } from './groupedUnits.helpers';

// The page of a grouping of an uploaded list ("Active › Quality Assurance"):
// it has no members of its own, so it lists the units under it, each with its
// member count, who is Accountable and Responsible for it, and the roles its
// members have there. A unit's name opens it where the page may link
// (openContext, contextOpener.js).

export default function GroupedUnits({ contextId, openContext }) {
  const { authFetch } = useAuth();
  const { data, loading, error } = useFetch(`/api/contexts/${contextId}/grouped-units`, { authFetch, initialData: { data: [], truncated: false } });
  const units = data?.data ?? [];

  return (
    <Card testId="grouped-units" padding="lg">
      <h3 className="text-lg font-semibold text-text">
        In this group
        {!loading && !error && <span className="ml-2 text-sm font-normal text-text-muted">{groupSummary(units)}</span>}
      </h3>
      <GroupedUnitsBody units={units} loading={loading} error={error} truncated={!!data?.truncated} openContext={openContext} />
    </Card>
  );
}

function GroupedUnitsBody({ units, loading, error, truncated, openContext }) {
  if (loading) return <p className="mt-3 text-sm text-text-muted">Loading the units in this group…</p>;
  if (error) return <p role="alert" className="mt-3 text-sm text-danger">The units in this group could not be loaded.</p>;
  if (units.length === 0) return <p className="mt-3 text-sm text-text-muted">No units are in this group.</p>;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="min-w-full divide-y divide-border">
        <thead>
          <tr><th className={TH_CLS}>Unit</th><th className={TH_CLS}>Members</th><th className={TH_CLS}>Accountable</th><th className={TH_CLS}>Responsible</th><th className={TH_CLS}>Roles</th></tr>
        </thead>
        <tbody className="divide-y divide-border">
          {units.map(u => <UnitRow key={u.id} unit={u} open={openContext?.(u)} />)}
        </tbody>
      </table>
      {truncated && <p className="mt-2 text-xs text-text-muted">Only the first {units.length} units are shown.</p>}
    </div>
  );
}

function UnitRow({ unit, open }) {
  return (
    <tr>
      <td className={TD_CLS}>
        {open
          ? <button type="button" onClick={open} className="text-left font-medium text-info hover:underline">{unit.displayName}</button>
          : <span className="font-medium">{unit.displayName}</span>}
      </td>
      <td className={TD_CLS}>{unit.members}</td>
      <td className={TD_CLS}>{namesLine(unit.accountable)}</td>
      <td className={TD_CLS}>{namesLine(unit.responsible)}</td>
      <td className={TD_CLS}>{rolesLine(unit.roles)}</td>
    </tr>
  );
}
