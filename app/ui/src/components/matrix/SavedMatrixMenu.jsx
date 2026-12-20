// The dropdown of org-wide saved matrices (#768/#1202), in two guises.
//
// On the strip above the matrix it is the NAME MENU: its trigger is the name of
// the matrix on screen ("Unsaved matrix" when it is none), it marks that one in
// the list, and it carries the document verbs — New matrix…, and for the current
// saved matrix Rename…, Duplicate… and Delete…. Pass `triggerLabel` for this.
// Inside the wizard it is still a plain "Saved matrices (n)" loader with a Delete
// per row. One component, so the list, the shared markers and the delete warning
// can't differ between the two.
//
// Deleting one is an org-wide act, and deleting a SHARED one also closes the
// link its recipients hold — so the confirmation names them rather than
// mentioning it afterwards.

import { useEffect, useRef, useState } from 'react';
import { useDialog } from '@ui/components/dialogContext';
import Button from '@ui/components/ui/Button';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { confirmDeleteSavedMatrix, sharedWithLabel } from './shareState';

// A menu row: the shared ghost button, laid out as a full-width line rather
// than as a control sitting in a toolbar.
const ITEM = 'block w-full px-3 py-1.5 text-left';

function SavedMatrixRow({ row, isCurrent, onPick, onDelete }) {
  return (
    <li className="flex items-center justify-between gap-2 px-2 py-1.5 hover:bg-surface-raised">
      <button
        type="button"
        onClick={() => onPick(row.id)}
        aria-current={isCurrent ? 'true' : undefined}
        className={buttonClass('ghost', 'sm', 'flex min-w-0 flex-1 items-start gap-1.5 text-left')}
        title={row.description || row.name}
      >
        <span aria-hidden="true" className="w-3 shrink-0 text-info">{isCurrent ? '✓' : ''}</span>
        <span className="min-w-0">
          <span className={`block truncate ${isCurrent ? 'font-semibold' : ''}`}>{row.name}</span>
          {row.shared && (
            <span className="block text-3xs text-info">{sharedWithLabel(row.recipientCount)}</span>
          )}
        </span>
      </button>
      {onDelete && (
        <Button variant="quietDanger" size="sm" onClick={() => onDelete(row)} title="Delete (org-wide)">
          Delete
        </Button>
      )}
    </li>
  );
}

// The name menu's verbs: New matrix… always; the rest act on the current saved
// matrix, so they only appear when there is one.
function DocumentActions({ current, onNew, onRename, onDuplicate, onDelete, onHistory, close }) {
  const act = (fn) => () => { close(); fn(); };
  const plain = buttonClass('ghost', 'sm', ITEM);
  return (
    <div className="border-t border-border py-1">
      <button type="button" className={plain} onClick={act(onNew)}>New matrix…</button>
      {current && (
        <>
          <button type="button" className={plain} onClick={act(() => onRename(current))}>Rename…</button>
          <button type="button" className={plain} onClick={act(() => onDuplicate(current))}>Duplicate…</button>
          <button type="button" className={plain} onClick={act(() => onHistory(current))}>History…</button>
          <button type="button" className={buttonClass('ghostDanger', 'sm', ITEM)} onClick={act(() => onDelete(current))}>Delete…</button>
        </>
      )}
    </div>
  );
}

export default function SavedMatrixMenu({
  savedFilters, onLoad, onDelete, label = 'Load matrix',
  triggerLabel, currentId = null, onNew, onRename, onDuplicate, onHistory,
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const dialog = useDialog();
  const nameMenu = triggerLabel != null;

  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  async function confirmDelete(row) {
    if (await confirmDeleteSavedMatrix(dialog, row)) onDelete(row.id);
  }

  const close = () => setOpen(false);
  const current = savedFilters.find(f => f.id === currentId) || null;

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className={nameMenu
          ? buttonClass('ghost', 'heading', 'inline-flex max-w-[36ch] items-center gap-1 font-semibold')
          : buttonClass('secondary', 'md')}
      >
        <span className="truncate">{nameMenu ? triggerLabel : `${label} (${savedFilters.length})`}</span>
        <span aria-hidden="true"> ▾</span>
      </button>
      {open && (
        // z-50: above the grid's sticky header cells (z-40), which otherwise
        // paint over the list — same layer as the Export menu and legend popover.
        <div className="absolute left-0 top-full z-50 mt-1 w-80 rounded border border-border bg-surface shadow-lg">
          {savedFilters.length === 0 ? (
            <div className="px-3 py-2 text-xs italic text-text-muted">No saved matrices yet</div>
          ) : (
            <ul className="max-h-72 overflow-y-auto" aria-label="Saved matrices">
              {savedFilters.map(f => (
                <SavedMatrixRow
                  key={f.id}
                  row={f}
                  isCurrent={f.id === currentId}
                  onPick={(id) => { onLoad(id); close(); }}
                  onDelete={nameMenu ? null : confirmDelete}
                />
              ))}
            </ul>
          )}
          {nameMenu && (
            <DocumentActions current={current} onNew={onNew} onRename={onRename} onDuplicate={onDuplicate} onDelete={confirmDelete} onHistory={onHistory} close={close} />
          )}
        </div>
      )}
    </div>
  );
}
