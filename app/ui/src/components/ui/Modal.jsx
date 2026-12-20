// The app's modal dialog. Moved here from
// components/contexts/ModalPrimitives.jsx (#1894) with its API unchanged;
// colours are the slice-1 tokens (#1893). Keeping the overlay /
// close-on-backdrop-click logic in one place is why it exists.
//
// dismissOnBackdrop — when false, clicking the dark overlay does NOT close the
// modal (only the ✕ / explicit Cancel / Escape do). Use it for multi-step forms
// where an accidental outside click would discard half-entered input.
//
// The panel is a real modal dialog for assistive tech (role="dialog",
// aria-modal, named by the title): focus moves in on open, Tab stays inside,
// Escape does what the ✕ does, and focus returns to the opener on close.
//
// bare — for content that already is a card with its own heading and Cancel
// (a wizard): the same centred overlay, focus handling and Escape, but no panel
// frame, title row or ✕. `title` then only names the dialog for assistive tech.

import { useId, useRef } from 'react';
import { useDialogFocus } from '@ui/hooks/useDialogFocus';
import { OVERLAY_CLS } from './overlayStyles';

const PANEL_FRAME_CLS = 'bg-surface border border-border rounded-lg shadow-xl p-5';
// The card inside brings its own page margin; in a centred popup it would sit off-centre.
const PANEL_BARE_CLS = '*:mb-0';

export default function Modal({ title, subtitle, onClose, children, width = 480, dismissOnBackdrop = true, bare = false }) {
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useRef(null);
  const onKeyDown = useDialogFocus(panelRef, onClose);
  return (
    <div
      className={`${OVERLAY_CLS} z-50 flex items-center justify-center`}
      onClick={dismissOnBackdrop ? onClose : undefined}
      // A click on the overlay must not pull focus out of the dialog.
      onMouseDown={e => { if (e.target === e.currentTarget) e.preventDefault(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={bare ? undefined : titleId}
        aria-label={bare ? title : undefined}
        aria-describedby={subtitle && !bare ? subtitleId : undefined}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`${bare ? PANEL_BARE_CLS : PANEL_FRAME_CLS} max-w-full max-h-[90vh] overflow-auto outline-none`}
        style={{ width }}
        onClick={e => e.stopPropagation()}
      >
        {!bare && <div className="flex items-start justify-between mb-3">
          <div className="min-w-0">
            <h3 id={titleId} className="text-sm font-semibold text-text truncate">{title}</h3>
            {subtitle && <p id={subtitleId} className="text-xs text-text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" data-dialog-close onClick={onClose} className="text-text-muted hover:text-text ml-4" aria-label="Close">✕</button>
        </div>}
        {children}
      </div>
    </div>
  );
}
