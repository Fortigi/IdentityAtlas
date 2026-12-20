import { usePopover } from '@ui/components/matrix/usePopover';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { useDialog } from '@ui/components/dialogContext';
import { AdjustTreeMenuItem } from '@ui/components/adjustTree/AdjustTreeAction';

// The actions on one whole tree, in a ⋯ menu on its root row: Refresh (derived
// trees only — it re-runs the rule; renames, moves and members added by hand
// are kept), Re-import… (a list uploaded here: the file is its source, so it
// changes by uploading it again) and "Delete this tree…" (when `onDelete` is
// given). The page renders the menu on trees the user may change, and on an
// uploaded list with Re-import and "Delete this list…" (when `onDeleteList` is
// given: nothing but a person uploading the file brings such a list back, and
// the page confirms with what the whole list holds). Any other imported tree
// (the next import would bring it back; the API refuses) is never deleted from
// here. "Adjust tree"
// (when `onAdjust` is given) opens the tree's Adjust tree screen, or says why
// this tree cannot be adjusted — the API decides, once the menu is open.

function firstItem(canRefresh, onReimport, onAdjust) {
  if (canRefresh) return 'refresh';
  if (onReimport) return 'reimport';
  return onAdjust ? 'adjust' : 'delete';
}

// A menu row: the shared `ghost` button (no box until the pointer is on it),
// laid out as a full-width row. `focus:bg-surface-raised` is the keyboard
// counterpart of its hover, so arrowing through the menu marks the same row.
const ITEM = 'block w-full text-left focus:bg-surface-raised focus:outline-none';
const ITEM_CLASS = buttonClass('ghost', 'toolbar', ITEM);
const DANGER_ITEM_CLASS = buttonClass('ghostDanger', 'toolbar', ITEM);

// `label` names the tree in the menu's accessible name when its display name
// alone is ambiguous ("Tags · People" beside "Tags · Accounts").
export default function TreeRootMenu({ root, label, onRefresh, refreshing, onDelete, onDeleteList, onReimport, onAdjust }) {
  const { open, toggle, close, triggerRef, panelRef } = usePopover();
  const dialog = useDialog();
  const canRefresh = root.variant === 'generated';
  // The first item takes the focus when the menu opens.
  const first = firstItem(canRefresh, onReimport, onAdjust);
  const name = label || root.displayName;

  async function confirmDelete() {
    close();
    const ok = await dialog.confirm({
      title: 'Delete this tree',
      message: `Delete "${name}" and every unit under it? Its ${root.totalMemberCount ?? 0} members are not deleted, only their place in this tree. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok) onDelete(root.id);
  }

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${name}`}
        title="Actions for this tree"
        className="w-6 h-6 flex items-center justify-center rounded text-text-muted hover:bg-surface-raised focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open && (
        <div ref={panelRef} role="menu" aria-label={`Actions for ${name}`}
          className="absolute right-0 top-full z-50 mt-1 min-w-[11rem] rounded border border-border bg-surface py-1 shadow-lg">
          {canRefresh && (
            <button
              type="button" role="menuitem" data-autofocus={first === 'refresh' || undefined} disabled={refreshing}
              onClick={() => { close(); onRefresh(root.id); }}
              title="Run the rule again to update the tree — renames, moves and members added by hand are kept"
              className={ITEM_CLASS}
            >{refreshing ? 'Refreshing…' : 'Refresh'}</button>
          )}
          {onReimport && (
            <button
              type="button" role="menuitem" data-autofocus={first === 'reimport' || undefined}
              onClick={() => { close(); onReimport(root); }}
              title="Upload a new version of this list: its units are updated in place"
              className={ITEM_CLASS}
            >Re-import…</button>
          )}
          {onAdjust && (
            <AdjustTreeMenuItem contextId={root.id} className={ITEM_CLASS} autoFocus={first === 'adjust'} onDone={close} onOpen={onAdjust} />
          )}
          {onDeleteList && (
            <button
              type="button" role="menuitem"
              onClick={() => { close(); onDeleteList(root); }}
              title="Delete the whole uploaded list: every tree it made"
              className={DANGER_ITEM_CLASS}
            >Delete this list…</button>
          )}
          {onDelete && (
            <button
              type="button" role="menuitem" data-autofocus={first === 'delete' || undefined}
              onClick={confirmDelete}
              className={DANGER_ITEM_CLASS}
            >Delete this tree…</button>
          )}
        </div>
      )}
    </div>
  );
}

// What the tree actions report back, above the trees: a refresh in progress or
// done, and an edit or delete the API refused.
export function TreeStatus({ syncing, syncMsg, errors }) {
  const shown = (errors || []).filter(Boolean);
  if (!syncing && !syncMsg && shown.length === 0) return null;
  return (
    <div className="mx-3 mt-2 space-y-1 text-xs" role="status">
      {syncing && <div className="text-text-muted">Refreshing the tree…</div>}
      {syncMsg && <div className="text-success">{syncMsg === 'Synced' ? 'Refreshed' : syncMsg}</div>}
      {shown.map(e => (
        <div key={e} className="text-danger bg-danger/10 border border-danger/30 rounded px-2 py-1">{e}</div>
      ))}
    </div>
  );
}
