import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import EntityLink from '@ui/components/EntityLink';
import DeletedBadge from '@ui/components/DeletedBadge';
import { TH_CLS } from '@ui/components/ui/tableStyles';

// What holding this role gives you: the resources it contains and with which
// role on each.
export default function BusinessRoleResources({ roleId, onOpenDetail }) {
  const { authFetch } = useAuth();
  const { data, loading, error } = useFetch(`/api/access-package/${encodeURIComponent(roleId)}/resource-roles`, { authFetch, initialData: [] });
  const rows = Array.isArray(data) ? data : [];

  if (loading) return <p className="py-6 text-center text-sm text-text-muted">Loading resources…</p>;
  if (error) return <p role="alert" className="py-6 text-center text-sm text-danger">Could not load the resources.</p>;
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-text-muted">This role contains no resources.</p>;

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-sm">
        <thead className="bg-surface-raised">
          <tr>
            <th scope="col" className={TH_CLS}>Resource</th>
            <th scope="col" className={TH_CLS}>Type</th>
            <th scope="col" className={TH_CLS}>Role in the resource</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map(r => (
            <tr key={`${r.childResourceId}|${r.roleName}`}>
              <td className="px-4 py-2 text-text">
                <EntityLink kind="resource" id={r.childResourceId} label={r.resourceDisplayName || r.roleName || r.childResourceId}
                  accessible={r.accessible} onOpenDetail={onOpenDetail} />
                {r.deleted && <DeletedBadge at={r.deletedAt} label="Deleted in source" className="ml-2" />}
              </td>
              <td className="px-4 py-2 text-text">{r.resourceType || '—'}</td>
              <td className="px-4 py-2 text-text">{r.roleName || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
