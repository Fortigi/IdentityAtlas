import { useCallback, useEffect, useRef, useState } from 'react';

// How wide a side pane (the Contexts tree) is: the user drags (or arrow-keys)
// the divider beside it, and the width is remembered across sessions.
//
// Same shape as useResizableGridHeight (the matrix grip), but horizontal.

export const PANE_DEFAULT_WIDTH = 384;
export const PANE_MIN_WIDTH = 240;
export const PANE_MAX_WIDTH = 1600;
// One arrow-key press.
export const PANE_RESIZE_STEP = 48;

export const clampPaneWidth = (px) =>
  Math.min(PANE_MAX_WIDTH, Math.max(PANE_MIN_WIDTH, Math.round(px)));

export function readStoredWidth(storageKey) {
  try {
    const n = Number(localStorage.getItem(storageKey));
    return Number.isFinite(n) && n > 0 ? clampPaneWidth(n) : PANE_DEFAULT_WIDTH;
  } catch {
    return PANE_DEFAULT_WIDTH; // storage disabled
  }
}

/**
 * @param {string} storageKey  where the width is remembered (localStorage)
 * @returns {{width:number, startDrag:(clientX:number)=>void,
 *            resizeBy:(delta:number)=>void, reset:()=>void}}
 */
export default function useResizablePaneWidth(storageKey) {
  const [width, setWidthState] = useState(() => readStoredWidth(storageKey));

  useEffect(() => {
    try { localStorage.setItem(storageKey, String(width)); } catch { /* storage disabled — the width still applies for this session */ }
  }, [storageKey, width]);

  // A drag still in progress must not keep listening after unmount.
  const endDragRef = useRef(null);
  useEffect(() => () => endDragRef.current?.(), []);

  const setWidth = useCallback((px) => setWidthState(clampPaneWidth(px)), []);
  const resizeBy = useCallback((delta) => setWidthState((w) => clampPaneWidth(w + delta)), []);
  const reset = useCallback(() => setWidthState(PANE_DEFAULT_WIDTH), []);

  const startDrag = useCallback((clientX) => {
    endDragRef.current?.();
    const startWidth = width;
    const onMove = (e) => setWidth(startWidth + (e.clientX - clientX));
    const end = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      document.body.style.userSelect = '';
      endDragRef.current = null;
    };
    endDragRef.current = end;
    // No text selection while dragging across the tree and detail.
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }, [width, setWidth]);

  return { width, startDrag, resizeBy, reset };
}
