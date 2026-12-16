// The one modal dialog: the overlay, the panel on the surface token, the
// title/subtitle header and the ✕. Moved here from
// contexts/ModalPrimitives.jsx (#1894), which now re-exports it — every dialog
// in the app comes through here, so the overlay and the close-on-backdrop logic
// exist once.
//
// dismissOnBackdrop — when false, clicking the dark overlay does NOT close the
// modal (only the ✕ / explicit Cancel / Escape do). Use it for multi-step forms
// where an accidental outside click would discard half-entered input.
//
// The panel is a real modal dialog for assistive tech (role="dialog",
// aria-modal, named by the title): focus moves in on open, Tab stays inside,
// Escape does what the ✕ does, and focus returns to the opener on close.

import { useId, useRef } from 'react';
import { useDialogFocus } from '@ui/hooks/useDialogFocus';

export default function Modal({ title, subtitle, onClose, children, width = 480, dismissOnBackdrop = true }) {
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useRef(null);
  const onKeyDown = useDialogFocus(panelRef, onClose);
  return (
    <div
      // The scrim is deliberately not a token: it is black at an opacity, not
      // one of the themed surfaces.
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-black/70"
      onClick={dismissOnBackdrop ? onClose : undefined}
      // A click on the overlay must not pull focus out of the dialog.
      onMouseDown={e => { if (e.target === e.currentTarget) e.preventDefault(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="bg-surface border border-border rounded-lg shadow-xl p-5 max-w-full max-h-[90vh] overflow-auto outline-none"
        style={{ width }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-3">
          <div className="min-w-0">
            <h3 id={titleId} className="text-sm font-semibold text-text truncate">{title}</h3>
            {subtitle && <p id={subtitleId} className="text-xs text-text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" data-dialog-close onClick={onClose} className="text-text-muted hover:text-text ml-4" aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
