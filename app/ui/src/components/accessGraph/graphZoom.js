// Zoom arithmetic for the access graph: the levels it may take, a step in or
// out, the level that fits the whole drawing in view, and where to scroll so
// the point under the cursor stays put while zooming.

export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 2;
const STEP = 1.25;

const round = (z) => Math.round(z * 100) / 100;

export function clampZoom(z) {
  if (!Number.isFinite(z)) return 1;
  return round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)));
}

// One step in (dir > 0) or out (dir < 0).
export function stepZoom(z, dir) {
  return clampZoom(dir > 0 ? z * STEP : z / STEP);
}

// The largest level (never above `max`, 100% unless asked) at which a drawing of `size` fits in `view`.
export function fitZoom(size, view, max = 1) {
  if (!size.width || !size.height || !view.width || !view.height) return 1;
  return clampZoom(Math.min(max, view.width / size.width, view.height / size.height));
}

// The scroll offsets that keep the drawing point under `pointer` (relative to
// the viewport) under it when the level goes from `from` to `to`.
export function anchoredScroll({ scrollLeft, scrollTop }, pointer, from, to) {
  const k = to / from;
  return {
    left: Math.max(0, (scrollLeft + pointer.x) * k - pointer.x),
    top: Math.max(0, (scrollTop + pointer.y) * k - pointer.y),
  };
}

// A percentage for the control in the corner.
export const zoomText = (z) => `${Math.round(z * 100)}%`;
