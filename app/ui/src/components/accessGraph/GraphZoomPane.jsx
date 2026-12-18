import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clampZoom, stepZoom, fitZoom, anchoredScroll, zoomText } from './graphZoom';

// How much of the window the drawing may take before it scrolls inside itself.
const VIEW_SHARE = 0.75;
// The height the zoom controls take, with their margin: kept free when fitting a drawing in a box it fills.
const CONTROLS_BAND = 48;
const btn = 'w-8 h-8 flex items-center justify-center text-sm font-semibold text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600';

const Icon = ({ d }) => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

function ZoomControls({ zoom, onStep, onFit, onReset }) {
  return (
    <div role="group" aria-label="Zoom" className="absolute top-2 right-2 z-10 flex items-center rounded-lg border border-gray-200 bg-white shadow-sm divide-x divide-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:divide-gray-600">
      <button type="button" aria-label="Zoom out" title="Zoom out (Ctrl + scroll)" className={`${btn} rounded-l-lg`} onClick={() => onStep(-1)}><Icon d="M5 12h14" /></button>
      <button type="button" aria-label={`Zoom to 100%, now ${zoomText(zoom)}`} title="Back to 100%" className="h-8 px-2 min-w-[3.25rem] text-xs font-semibold tabular-nums text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700" onClick={onReset}>{zoomText(zoom)}</button>
      <button type="button" aria-label="Zoom in" title="Zoom in (Ctrl + scroll)" className={btn} onClick={() => onStep(1)}><Icon d="M12 5v14M5 12h14" /></button>
      <button type="button" aria-label="Fit the whole graph" title="Fit the whole graph in view" className={`${btn} rounded-r-lg`} onClick={onFit}><Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></button>
    </div>
  );
}

// Drag on the background to move the drawing around (a node is still a button).
function useDragPan(ref) {
  const drag = useRef(null);
  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const el = ref.current;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    el.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    ref.current.scrollLeft = d.left - (e.clientX - d.x);
    ref.current.scrollTop = d.top - (e.clientY - d.y);
  };
  const end = () => { drag.current = null; };
  return { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end };
}

/**
 * The drawing, zoomable: − / % / + / Fit in the corner, Ctrl (or ⌘) + scroll to
 * zoom around the cursor, and drag the background to pan. The drawing keeps
 * its own size; it is scaled, and the box scrolls over the scaled size.
 * fitOnOpen starts at the level that fits the drawing in the box (a small tile),
 * growing it up to fitMax (100% unless given) when the box is roomier;
 * fill makes the pane as tall as its box (a dashboard tile): the controls sit in
 * the box's top-right corner, the drawing in its middle, and a fit leaves the
 * controls' band free above and below so they never cover a card.
 */
export default function GraphZoomPane({ width, height, fitOnOpen = false, fitMax = 1, fill = false, children }) {
  const ref = useRef(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  // Where to scroll once the new level is drawn, so the anchor stays put.
  const pending = useRef(null);

  const zoomTo = useCallback((next, pointer) => {
    const el = ref.current;
    const from = zoomRef.current;
    const to = clampZoom(next);
    if (to === from || !el) return;
    const at = pointer || { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    pending.current = anchoredScroll(el, at, from, to);
    zoomRef.current = to;
    setZoom(to);
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !pending.current) return;
    el.scrollLeft = pending.current.left;
    el.scrollTop = pending.current.top;
    pending.current = null;
  }, [zoom]);

  // A native listener: React's wheel handler is passive and cannot stop the page scrolling.
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      zoomTo(zoomRef.current * (e.deltaY < 0 ? 1.1 : 1 / 1.1), { x: e.clientX - box.left, y: e.clientY - box.top });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomTo]);

  const fitLevel = useCallback((max = 1) => {
    const el = ref.current;
    const room = fill && el?.clientHeight ? el.clientHeight - 2 * CONTROLS_BAND : Math.round(window.innerHeight * VIEW_SHARE);
    return fitZoom({ width, height }, { width: el?.clientWidth || 0, height: room }, max);
  }, [width, height, fill]);
  const fit = () => zoomTo(fitLevel(fitMax));

  useLayoutEffect(() => {
    if (fitOnOpen) zoomTo(fitLevel(fitMax));
  }, [fitOnOpen, fitMax, fitLevel, zoomTo]);
  const pan = useDragPan(ref);

  return (
    <div className={fill ? 'relative h-full' : 'relative'}>
      <ZoomControls zoom={zoom} onStep={(dir) => zoomTo(stepZoom(zoomRef.current, dir))} onFit={fit} onReset={() => zoomTo(1)} />
      <div ref={ref} data-testid="graph-viewport" className={`overflow-auto cursor-grab active:cursor-grabbing select-none ${fill ? 'h-full min-h-[24rem] flex' : 'max-h-[75vh]'}`} {...pan}>
        <div className={fill ? 'm-auto shrink-0' : undefined} style={{ width: Math.ceil(width * zoom), height: Math.ceil(height * zoom) }}>
          <div style={{ width, height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}>{children}</div>
        </div>
      </div>
    </div>
  );
}
