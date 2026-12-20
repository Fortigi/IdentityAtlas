import { useMemo, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { formatDateOnly } from '@ui/utils/formatters';
import EntityLink from '@ui/components/EntityLink';
import DeletedBadge from '@ui/components/DeletedBadge';
import Pagination from '@ui/components/Pagination';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import { TH_CLS } from '@ui/components/ui/tableStyles';
import WayChips from './WayChips';
import { WAYS, MEMBER_PAGE_SIZE, REVIEW_FILTER, countByWay, filterMembers } from './accessModel';

// Who holds this role and how each of them got it. The list is complete: it is
// paged in the browser, never cut off.

function WayFilter({ counts, way, onChange, reviewCount }) {
  const options = Object.keys(WAYS.in).filter(w => counts[w] > 0);
  const labelOf = (w) => (w === REVIEW_FILTER ? `Needs review (${reviewCount})` : `${WAYS.in[w].label} (${counts[w]})`);
  if (reviewCount > 0) options.push(REVIEW_FILTER);
  if (options.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by how the role was gained">
      {[null, ...options].map((w) => {
        const active = way === w;
        return (
          <Button key={w ?? 'all'} size="sm" variant={active ? 'selected' : 'secondary'} ariaPressed={active} onClick={() => onChange(w)}>
            {w ? labelOf(w) : 'All'}
          </Button>
        );
      })}
    </div>
  );
}

function MemberRow({ row, manualRole, onOpenDetail }) {
  const policies = (row.via ?? []).map(p => p.displayName).filter(Boolean);
  return (
    <tr>
      <td className="px-4 py-2 text-text">
        <EntityLink kind="user" id={row.principalId} label={row.targetDisplayName || row.principalId} accessible={row.accessible} onOpenDetail={onOpenDetail} />
        {row.deleted && <DeletedBadge at={row.deletedAt} label="Deleted in source" className="ml-2" />}
      </td>
      <td className="px-4 py-2 text-text">{row.targetUPN || '—'}</td>
      <td className="px-4 py-2">
        <WayChips ways={row.howHeld} direction="in" />
        {manualRole && !row.automatic && <span className="ml-1 text-xs text-warning">needs review</span>}
      </td>
      <td className="px-4 py-2 text-xs text-text">{policies.length > 0 ? policies.join(', ') : (row.originDetail || '—')}</td>
      <td className="whitespace-nowrap px-4 py-2 text-xs text-text">{row.expirationDateTime ? formatDateOnly(row.expirationDateTime) : '—'}</td>
    </tr>
  );
}

export default function BusinessRoleMembers({ roleId, control, onOpenDetail }) {
  const { authFetch } = useAuth();
  const { data, loading, error } = useFetch(`/api/access-package/${encodeURIComponent(roleId)}/assignments`, { authFetch, initialData: [] });
  const rows = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const [search, setSearch] = useState('');
  const [way, setWay] = useState(null);
  const [page, setPage] = useState(0);
  const counts = useMemo(() => countByWay(rows), [rows]);
  const shown = useMemo(() => filterMembers(rows, search, way), [rows, search, way]);
  const manualRole = control === 'Manual';
  const reviewCount = manualRole ? rows.filter(r => !r.automatic).length : 0;

  if (loading) return <p className="py-6 text-center text-sm text-text-muted">Loading people…</p>;
  if (error) return <p role="alert" className="py-6 text-center text-sm text-danger">Could not load the people.</p>;
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-text-muted">Nobody holds this role.</p>;

  const lastPage = Math.max(0, Math.ceil(shown.length / MEMBER_PAGE_SIZE) - 1);
  const current = Math.min(page, lastPage);
  const pageRows = shown.slice(current * MEMBER_PAGE_SIZE, (current + 1) * MEMBER_PAGE_SIZE);
  const change = (setter) => (value) => { setter(value); setPage(0); };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input type="search" value={search} onChange={e => change(setSearch)(e.target.value)} aria-label="Search people in this role" placeholder="Search by name or e-mail…"
          className={inputClass('sm', 'w-56')} />
        <WayFilter counts={counts} way={way} onChange={change(setWay)} reviewCount={reviewCount} />
        <span className="text-xs text-text-muted">{shown.length} of {rows.length}</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-raised">
            <tr>
              <th scope="col" className={TH_CLS}>Name</th>
              <th scope="col" className={TH_CLS}>E-mail</th>
              <th scope="col" className={TH_CLS}>How they got it</th>
              <th scope="col" className={TH_CLS}>Through</th>
              <th scope="col" className={TH_CLS}>Ends</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pageRows.map(r => <MemberRow key={r.principalId} row={r} manualRole={manualRole} onOpenDetail={onOpenDetail} />)}
          </tbody>
        </table>
      </div>
      {shown.length > MEMBER_PAGE_SIZE && (
        <Pagination page={current} setPage={setPage} totalPages={lastPage + 1} total={shown.length} pageSize={MEMBER_PAGE_SIZE} />
      )}
    </div>
  );
}
