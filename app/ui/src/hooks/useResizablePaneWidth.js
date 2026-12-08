import { useCallback, useEffect, useRef, useState } from 'react';

// How wide a side pane (the Contexts tree) is, and whether it is shown at all.
//
// Three modes:
//   - 'normal'    the pane sits beside the detail at `width`, which the user
//                 drags (or arrow-keys) and which is remembered across sessions;
//   - 'collapsed' the pane folds down to a thin rail, the detail gets the room;
//   - 'expanded'  the pane takes the whole row, the detail is hidden — for a
//                 deep tree whose names don't fit beside it.
//
// Same shape as useResizableGridHeight (the matrix grip), but horizontal and
// with the two extra modes.

export const PANE_DEFAULT_WIDTH = 384;
export const PANE_MIN_WIDTH = 240;
export const PANE_MAX_WIDTH = 1600;
// One arrow-key press.
export const PANE_RESIZE_STEP = 48;
export const PANE_MODES = ['normal', 'collapsed', 'expanded'];

export const clampPaneWidth = (px) =>
  Math.min(PANE_MAX_WIDTH, Math.max(PANE_MIN_WIDTH, Math.round(px)));

export function readStoredPane(storageKey) {
  const fallback = { width: PANE_DEFAULT_WIDTH, mode: 'normal' };
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw == null) return fallback;
    const parsed = JSON.parse(raw);
    const width = Number(parsed?.width);
    return {
      width: Number.isFinite(width) && width > 0 ? clampPaneWidth(width) : PANE_DEFAULT_WIDTH,
      mode: PANE_MODES.includes(parsed?.mode) ? parsed.mode : 'normal',
    };
  } catch {
    return fallback; // corrupt JSON or storage disabled
  }
}

function writeStoredPane(storageKey, value) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch { /* storage disabled — the width still applies for this session */ }
}

/**
 * @param {string} storageKey  where width + mode are remembered (localStorage)
 * @returns {{width:number, mode:'normal'|'collapsed'|'expanded', isCustom:boolean,
 *            startDrag:(clientX:number)=>void, resizeBy:(delta:number)=>void,
 *            reset:()=>void, setMode:(mode:string)=>void}}
 */
export default function useResizablePaneWidth(storageKey) {
  const [state, setState] = useState(() => readStoredPane(storageKey));

  useEffect(() => { writeStoredPane(storageKey, state); }, [storageKey, state]);

  // A drag still in progress must not keep listening after unmount.
  const endDragRef = useRef(null);
  useEffect(() => () => endDragRef.current?.(), []);

  const setWidth = useCallback((px) => {
    setState({ width: clampPaneWidth(px), mode: 'normal' });
  }, []);

  const resizeBy = useCallback((delta) => {
    setState((s) => ({ width: clampPaneWidth(s.width + delta), mode: 'normal' }));
  }, []);

  const reset = useCallback(() => setWidth(PANE_DEFAULT_WIDTH), [setWidth]);

  const setMode = useCallback((mode) => {
    if (!PANE_MODES.includes(mode)) return;
    setState((s) => ({ ...s, mode }));
  }, []);

  const startDrag = useCallback((clientX) => {
    endDragRef.current?.();
    const startWidth = state.width;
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
  }, [state.width, setWidth]);

  return {
    width: state.width,
    mode: state.mode,
    isCustom: state.width !== PANE_DEFAULT_WIDTH,
    startDrag,
    resizeBy,
    reset,
    setMode,
  };
}
