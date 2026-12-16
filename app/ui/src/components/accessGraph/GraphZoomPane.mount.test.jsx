// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { fireEvent, cleanup as cleanupAll } from '@testing-library/react';
import GraphZoomPane from './GraphZoomPane';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';

// jsdom has no layout: give the viewport a size and a place on the page.
function mount({ width = 2000, height = 1500, viewWidth = 1000 } = {}) {
  renderWithProviders(h(GraphZoomPane, { width, height }, h('button', { type: 'button' }, 'A node')));
  const viewport = screen.getByTestId('graph-viewport');
  Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: viewWidth });
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 600 });
  viewport.getBoundingClientRect = () => ({ left: 100, top: 50, right: 100 + viewWidth, bottom: 650, width: viewWidth, height: 600 });
  return viewport;
}
const level = () => screen.getByRole('button', { name: /^Zoom to 100%, now/ }).textContent;
const sizer = (viewport) => viewport.firstElementChild;
const drawing = (viewport) => sizer(viewport).firstElementChild;

describe('GraphZoomPane', () => {
  it('starts at 100%, with the drawing at its own size', () => {
    const viewport = mount();
    expect(level()).toBe('100%');
    expect(sizer(viewport).style.width).toBe('2000px');
    expect(drawing(viewport).style.transform).toBe('scale(1)');
  });

  it('zooms out and in by steps, and the scroll area follows the scaled size', async () => {
    const viewport = mount();
    await userEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(level()).toBe('80%');
    expect(sizer(viewport).style.width).toBe('1600px');
    expect(sizer(viewport).style.height).toBe('1200px');
    expect(drawing(viewport).style.transform).toBe('scale(0.8)');
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(level()).toBe('125%');
  });

  it('fits the whole graph in view, and the percentage takes it back to 100%', async () => {
    // Window 768 high → 576 of view; 576/1500 = 0.38 is tighter than 1000/2000 = 0.5.
    window.innerHeight = 768;
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Fit the whole graph' }));
    expect(level()).toBe('38%');
    await userEvent.click(screen.getByRole('button', { name: /^Zoom to 100%/ }));
    expect(level()).toBe('100%');
  });

  it('Ctrl + scroll zooms around the cursor; a plain scroll leaves the level alone', () => {
    const viewport = mount();
    fireEvent.wheel(viewport, { deltaY: 100, clientX: 300, clientY: 250 });
    expect(level()).toBe('100%');
    viewport.scrollLeft = 400;
    viewport.scrollTop = 100;
    fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true, clientX: 300, clientY: 250 });
    expect(level()).toBe('110%');
    // Cursor at (200, 200) in the viewport: drawing point (600, 300) → (660, 330).
    expect(viewport.scrollLeft).toBe(460);
    expect(viewport.scrollTop).toBe(130);
    fireEvent.wheel(viewport, { deltaY: 100, metaKey: true, clientX: 300, clientY: 250 });
    expect(level()).toBe('100%');
  });

  it('dragging the background pans; pressing on a node does not', () => {
    const viewport = mount();
    viewport.scrollLeft = 300;
    viewport.scrollTop = 200;
    fireEvent.pointerDown(screen.getByRole('button', { name: 'A node' }), { button: 0, clientX: 500, clientY: 400 });
    fireEvent.pointerMove(viewport, { clientX: 400, clientY: 300 });
    expect(viewport.scrollLeft).toBe(300);
    fireEvent.pointerDown(viewport, { button: 0, clientX: 500, clientY: 400 });
    fireEvent.pointerMove(viewport, { clientX: 400, clientY: 350 });
    expect(viewport.scrollLeft).toBe(400);
    expect(viewport.scrollTop).toBe(250);
    fireEvent.pointerUp(viewport);
    fireEvent.pointerMove(viewport, { clientX: 0, clientY: 0 });
    expect(viewport.scrollLeft).toBe(400);
    // A right-button press does not start a drag either.
    fireEvent.pointerDown(viewport, { button: 2, clientX: 500, clientY: 400 });
    fireEvent.pointerMove(viewport, { clientX: 0, clientY: 0 });
    expect(viewport.scrollLeft).toBe(400);
  });

  it('fitOnOpen starts at the level that fits the box; without it the drawing opens at 100%', () => {
    // The box must have its width before the first layout pass, so stub it on every element.
    const spy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    window.innerHeight = 768;
    try {
      const { unmount } = renderWithProviders(h(GraphZoomPane, { width: 2000, height: 400, fitOnOpen: true }, h('span', null, 'drawing')));
      expect(level()).toBe('50%');
      expect(drawing(screen.getByTestId('graph-viewport')).style.transform).toBe('scale(0.5)');
      unmount();
      renderWithProviders(h(GraphZoomPane, { width: 2000, height: 400 }, h('span', null, 'drawing')));
      expect(level()).toBe('100%');
      cleanupAll();
      // A drawing smaller than the box grows to fit it, up to fitMax; without fitMax it stays at 100%.
      renderWithProviders(h(GraphZoomPane, { width: 800, height: 300, fitOnOpen: true, fitMax: 1.4 }, h('span', null, 'drawing')));
      expect(level()).toBe('125%');
      cleanupAll();
      renderWithProviders(h(GraphZoomPane, { width: 800, height: 300, fitOnOpen: true }, h('span', null, 'drawing')));
      expect(level()).toBe('100%');
    } finally {
      spy.mockRestore();
    }
  });

  it('fill makes the pane as tall as its box, the drawing in its middle; by default it sits top left', () => {
    const { unmount, container } = renderWithProviders(h(GraphZoomPane, { width: 400, height: 200, fill: true }, h('span', null, 'drawing')));
    const viewport = screen.getByTestId('graph-viewport');
    expect(container.firstElementChild.className).toBe('relative h-full');
    expect(viewport.className).toMatch(/\bh-full\b.*\bflex\b/);
    expect(viewport.className).not.toMatch(/max-h-/);
    expect(sizer(viewport).className).toBe('m-auto shrink-0');
    unmount();
    renderWithProviders(h(GraphZoomPane, { width: 400, height: 200 }, h('span', null, 'drawing')));
    expect(screen.getByTestId('graph-viewport').className).toMatch(/max-h-\[75vh\]/);
    expect(sizer(screen.getByTestId('graph-viewport')).className).toBe('');
  });

  it('filling a box, a fit keeps the controls\' band free above and below the drawing', () => {
    const w = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(2000);
    const hgt = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(596);
    try {
      // 596 - 2 × 48 = 500 of room for a 1000 px tall drawing: 50%, though the width allows 200%.
      renderWithProviders(h(GraphZoomPane, { width: 1000, height: 1000, fill: true, fitOnOpen: true, fitMax: 2 }, h('span', null, 'drawing')));
      expect(level()).toBe('50%');
    } finally {
      w.mockRestore();
      hgt.mockRestore();
    }
  });});
