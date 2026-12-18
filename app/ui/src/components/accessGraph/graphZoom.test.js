import { describe, it, expect } from 'vitest';
import { clampZoom, stepZoom, fitZoom, anchoredScroll, zoomText, ZOOM_MIN, ZOOM_MAX } from './graphZoom';

describe('clampZoom', () => {
  it('keeps a level inside the range, rounded to whole percents', () => {
    expect(clampZoom(0.05)).toBe(ZOOM_MIN);
    expect(clampZoom(7)).toBe(ZOOM_MAX);
    expect(clampZoom(0.6666)).toBe(0.67);
  });

  it('falls back to 100% for something that is not a number', () => {
    expect(clampZoom(NaN)).toBe(1);
    expect(clampZoom(Infinity)).toBe(1);
  });
});

describe('stepZoom', () => {
  it('steps in by a quarter and back out to the same level', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1.25, -1)).toBe(1);
    expect(stepZoom(1, -1)).toBe(0.8);
  });

  it('stops at the ends of the range', () => {
    expect(stepZoom(1.9, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(0.22, -1)).toBe(ZOOM_MIN);
  });
});

describe('fitZoom', () => {
  it('shrinks by the tighter of width and height', () => {
    // Height is the tighter one here: 600/1500 = 0.4, width 900/1200 = 0.75.
    expect(fitZoom({ width: 1200, height: 1500 }, { width: 900, height: 600 })).toBe(0.4);
    // And width here: 500/2000 = 0.25.
    expect(fitZoom({ width: 2000, height: 400 }, { width: 500, height: 600 })).toBe(0.25);
  });

  it('never blows a small drawing up past 100%', () => {
    expect(fitZoom({ width: 300, height: 200 }, { width: 900, height: 600 })).toBe(1);
    // Asked to, it grows a small drawing, up to the cap and no further than the box allows.
    expect(fitZoom({ width: 300, height: 200 }, { width: 900, height: 600 }, 1.4)).toBe(1.4);
    expect(fitZoom({ width: 800, height: 200 }, { width: 1000, height: 600 }, 1.4)).toBe(1.25);
    expect(fitZoom({ width: 800, height: 200 }, { width: 600, height: 600 }, 1.4)).toBe(0.75);
  });

  it('never goes below the smallest level for a huge drawing', () => {
    expect(fitZoom({ width: 20000, height: 400 }, { width: 500, height: 600 })).toBe(ZOOM_MIN);
  });

  it('is 100% while a size is still unknown', () => {
    expect(fitZoom({ width: 0, height: 400 }, { width: 500, height: 600 })).toBe(1);
    expect(fitZoom({ width: 400, height: 400 }, { width: 500, height: 0 })).toBe(1);
  });
});

describe('anchoredScroll', () => {
  it('keeps the point under the cursor in place when zooming in', () => {
    // Drawing point (100+50)/1 = 150 sits under the cursor at x=50; at 2× it is
    // at 300, so scroll to 250. Vertically (20+30) = 50 → 100 - 30 = 70.
    expect(anchoredScroll({ scrollLeft: 100, scrollTop: 20 }, { x: 50, y: 30 }, 1, 2)).toEqual({ left: 250, top: 70 });
  });

  it('never scrolls before the start when zooming out', () => {
    expect(anchoredScroll({ scrollLeft: 10, scrollTop: 0 }, { x: 200, y: 100 }, 1, 0.5)).toEqual({ left: 0, top: 0 });
  });
});

describe('zoomText', () => {
  it('reads as a whole percentage', () => {
    expect(zoomText(0.67)).toBe('67%');
    expect(zoomText(1.25)).toBe('125%');
  });
});
