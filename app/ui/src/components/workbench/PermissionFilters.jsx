import { useState } from 'react';
import { HeaderControls } from './PeopleCells';
import Button from '@ui/components/ui/Button';
import { PERMISSION_COLUMNS, distinctPermissionValues } from './workbench.permissions';

// ─── Filtering the permissions shown ─────────────────────────────────────
// The same Excel-like filter and sort the people have, on Resource name, Contexts
// (only these / hide resources in these — a context takes its sub-contexts), Type,
// System and Held by (workbench.permissions.js). With people as columns they head
// the access rows (PermissionHeaderCells); with people as rows they sit behind a
// "Permissions" menu in the toolbar (PermissionsMenu). `perms` is
// { allAccess, ctx, filters, sort, onSort, onFilter } from the page.

function Controls({ pcol, perms, open, onOpenChange }) {
  return (
    <HeaderControls column={pcol} values={distinctPermissionValues(perms.allAccess, pcol, perms.ctx)} filter={perms.filters[pcol.key]}
      sort={perms.sort} onSort={perms.onSort} onFilter={perms.onFilter} open={open} onOpenChange={onOpenChange} />
  );
}

/** One header cell per permission column, above the access rows (people as columns). */
export function PermissionHeaderCells({ perms, widths }) {
  const [open, setOpen] = useState(null);
  return PERMISSION_COLUMNS.map((pcol, i) => (
    <th key={pcol.key} scope="col" data-sticky-left style={{ width: widths[i], zIndex: open === pcol.key ? 50 : 30, left: i === 0 ? 0 : undefined }}
      className={`${i === 0 ? 'sticky' : 'relative'} border-b border-r border-border bg-surface-raised px-1 py-1 text-left text-2xs font-semibold text-text`}>
      <Controls pcol={pcol} perms={perms} open={open === pcol.key} onOpenChange={(v) => setOpen(v ? pcol.key : null)} />
    </th>
  ));
}

/** "Permissions ▾": the same filters as a menu (people as rows, where the permissions are columns). */
export function PermissionsMenu({ perms }) {
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(null);
  const active = Object.values(perms.filters || {}).filter(Boolean).length;
  return (
    <div className="relative">
      <Button variant={active ? 'primary' : 'secondary'} size="sm" onClick={() => setShown(s => !s)} ariaExpanded={shown}>
        {`Permissions${active ? ` (${active})` : ''} ▾`}
      </Button>
      {shown && (
        <div role="dialog" aria-label="Filter the permissions" className="absolute left-0 top-full z-50 mt-1 w-72 rounded-md border border-border bg-surface p-2 text-xs shadow-lg">
          <ul className="space-y-1">
            {PERMISSION_COLUMNS.map(pcol => (
              <li key={pcol.key} className="text-text">
                <Controls pcol={pcol} perms={perms} open={open === pcol.key} onOpenChange={(v) => setOpen(v ? pcol.key : null)} />
              </li>
            ))}
          </ul>
          <Button variant="link" size="sm" className="mt-1" onClick={() => setShown(false)}>Done</Button>
        </div>
      )}
    </div>
  );
}

/** "12 of 251 permissions shown", the active permission filters (× each), and Clear. Nothing without a filter. */
export function PermissionStrip({ shown, total, summary, onClear, onClearAll }) {
  if (summary.length === 0 && shown === total) return null;
  return (
    <div role="region" aria-label="Permission filters" className="flex flex-wrap items-center gap-2 text-xs text-text">
      <span className="font-semibold text-text">{shown} of {total} permissions shown</span>
      {summary.map(s => (
        <span key={s.key} className="inline-flex items-center gap-1 rounded bg-info/10 px-1.5 py-0.5 text-info">
          {s.text}
          <Button variant="quietDanger" size="glyph" onClick={() => onClear(s.key)} ariaLabel={`Clear the ${s.text.split(':')[0]} filter`}>✕</Button>
        </span>
      ))}
      {summary.length > 0 && <Button variant="link" size="sm" onClick={onClearAll}>Clear permission filters</Button>}
    </div>
  );
}
