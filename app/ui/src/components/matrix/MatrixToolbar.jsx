import { useCanExportUi } from '@ui/auth/usePermissions';
import { useIsSharedView } from '@ui/contexts/SharedViewContext';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { usePopover } from './usePopover';

// The toolbar row above the matrix grid ("a matrix is a document", #1202).
//
// It carries only what changes the view of the whole document: the lens —
// All / Governed / Non-governed / Gaps, the "+ Proposed roles" toggle where offered, and Export. Controls that act on one
// axis of the grid (fold columns, expand/fold rows, reset row order, the
// legend) live in the grid's own header corner (GridCornerControls). Saving,
// loading and sharing live in the Load / Save / Share bar above. There is no
// "Copy link": sharing replaced it, and the URL still carries the matrix.

// Export ▾ — a small menu, so further formats have somewhere to go.
function ExportMenu({ onExportExcel }) {
  const { open, toggle, close, triggerRef, panelRef } = usePopover();
  return (
    <div className="relative">
      {/* buttonClass, not <Button>: the popover anchors to this trigger's ref
          and it carries the aria-haspopup / aria-expanded of a menu button,
          neither of which <Button> takes. */}
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        className={buttonClass('secondary', 'md')}
      >
        Export <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div ref={panelRef} role="menu" aria-label="Export"
          className="absolute right-0 top-full z-50 mt-1 min-w-[10rem] rounded border border-border bg-surface py-1 shadow-lg">
          <button
            type="button"
            role="menuitem"
            data-autofocus
            onClick={() => { close(); onExportExcel(); }}
            title="Export matrix to Excel (.xlsx)"
            className="block w-full px-3 py-1.5 text-left text-xs text-text hover:bg-surface-raised focus:bg-surface-raised focus:outline-none"
          >
            Export Excel
          </button>
        </div>
      )}
    </div>
  );
}

// showProposed: offer the "+ Proposed roles" toggle (an analyst, organisation
// knowledge on, not a shared view — app/MatrixArea). It adds the saved workbench
// proposals on top of whichever lens is chosen; it is not a lens of its own.
export default function MatrixToolbar({ managedFilter, setManagedFilter, onExportExcel, hideGaps = false, showProposed = false, proposedOn = false, onToggleProposed }) {
  // A recipient of a share link gets the matrix, not the analyst's tooling: no
  // export (#1166).
  const isSharedView = useIsSharedView();
  const canExport = useCanExportUi() && !isSharedView;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      {/* The lens: All / Governed / Non-governed / Gaps. A joined segmented
          control, so the segments carry no corner of their own — the wrapper
          rounds and clips them. The chosen segment is the primary fill; the
          rest are the page surface with muted text. */}
      <div className="inline-flex rounded border border-border overflow-hidden">
        {[
          { key: 'all',       label: 'All' },
          { key: 'managed',   label: 'Governed' },
          { key: 'unmanaged', label: 'Non-governed' },
          ...(hideGaps ? [] : [{ key: 'gaps', label: 'Gaps' }]),
        ].map(opt => (
          <button
            key={opt.key}
            onClick={() => setManagedFilter(opt.key)}
            aria-pressed={managedFilter === opt.key}
            className={`px-2 py-1 text-xs font-medium transition-colors ${
              managedFilter === opt.key
                ? 'bg-primary text-on-accent'
                : 'bg-surface text-text-muted hover:bg-surface-raised'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* The proposals are hypotheses, so the ON state wears the `warning`
          token rather than the primary one: it must not read as a saved lens. */}
      {showProposed && (
        <button type="button" onClick={() => onToggleProposed?.(!proposedOn)} aria-pressed={proposedOn}
          title="Add the proposed roles saved in workbench investigations on top of this view — nothing here changes access"
          className={buttonClass(proposedOn ? 'warning' : 'secondary', 'md', 'mr-auto')}>
          + Proposed roles
        </button>
      )}
      {canExport && <ExportMenu onExportExcel={onExportExcel} />}
    </div>
  );
}
