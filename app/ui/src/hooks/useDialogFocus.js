// Keyboard and focus behaviour of a modal dialog (WAI-ARIA dialog pattern):
//   - on open, focus moves into the dialog (a child that already took focus,
//     e.g. an autoFocus input, keeps it);
//   - Tab / Shift+Tab wrap around inside the dialog instead of escaping to the
//     page behind it;
//   - Escape calls onClose, unless something inside already handled it
//     (a dropdown that closes itself calls preventDefault);
//   - on close, focus goes back to the element that opened the dialog.
//
// Returns the onKeyDown handler to put on the dialog element.
import { useCallback, useEffect, useState } from 'react';

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

export function focusableIn(root) {
  if (!root) return [];
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(el => !el.closest('[hidden], [inert]'));
}

// The first control a keyboard user should land on: the first one in the
// content, not the ✕ in the header (marked data-dialog-close).
function initialTarget(root) {
  const items = focusableIn(root);
  return items.find(el => !el.hasAttribute('data-dialog-close')) || items[0] || root;
}

export function useDialogFocus(ref, onClose) {
  // Captured during the first render, before any autoFocus child takes focus.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement));

  useEffect(() => {
    const root = ref.current;
    if (root && !root.contains(document.activeElement)) initialTarget(root).focus();
    return () => {
      if (opener && opener !== document.body && opener.isConnected) opener.focus();
    };
  }, [ref, opener]);

  return useCallback((e) => {
    if (e.key === 'Escape') {
      if (e.defaultPrevented) return;
      e.stopPropagation();
      onClose?.();
      return;
    }
    if (e.key !== 'Tab') return;
    // A dialog opened inside another one owns Tab; the outer one stays out of it.
    e.stopPropagation();
    const items = focusableIn(ref.current);
    if (items.length === 0) { e.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === ref.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }, [ref, onClose]);
}
