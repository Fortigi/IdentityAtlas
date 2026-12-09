// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, act } from '@ui/test-utils/renderWithProviders';
import useResizablePaneWidth, {
  PANE_DEFAULT_WIDTH, PANE_MIN_WIDTH, PANE_MAX_WIDTH, clampPaneWidth, readStoredWidth,
} from './useResizablePaneWidth';

const KEY = 'test.pane';

const pointer = (type, clientX) => {
  const e = new Event(type);
  e.clientX = clientX;
  window.dispatchEvent(e);
};

afterEach(() => {
  localStorage.clear();
  document.body.style.userSelect = '';
});

describe('clampPaneWidth / readStoredWidth', () => {
  it('keeps a width between a usable pane and an unreachable one, in whole pixels', () => {
    expect(clampPaneWidth(10)).toBe(PANE_MIN_WIDTH);
    expect(clampPaneWidth(PANE_MAX_WIDTH + 900)).toBe(PANE_MAX_WIDTH);
    expect(clampPaneWidth(501.6)).toBe(502);
  });

  it('falls back to the default width on nothing, garbage or a non-positive value', () => {
    expect(readStoredWidth(KEY)).toBe(PANE_DEFAULT_WIDTH);
    localStorage.setItem(KEY, 'wide');
    expect(readStoredWidth(KEY)).toBe(PANE_DEFAULT_WIDTH);
    localStorage.setItem(KEY, '-40');
    expect(readStoredWidth(KEY)).toBe(PANE_DEFAULT_WIDTH);
  });

  it('reads back a stored width, clamping one out of range', () => {
    localStorage.setItem(KEY, '612');
    expect(readStoredWidth(KEY)).toBe(612);
    localStorage.setItem(KEY, '9999');
    expect(readStoredWidth(KEY)).toBe(PANE_MAX_WIDTH);
  });
});

describe('useResizablePaneWidth', () => {
  it('starts from what was remembered, and remembers every change', () => {
    localStorage.setItem(KEY, '600');
    const { result } = renderHook(() => useResizablePaneWidth(KEY));
    expect(result.current.width).toBe(600);
    act(() => result.current.resizeBy(48));
    expect(localStorage.getItem(KEY)).toBe('648');
  });

  it('resizeBy grows and shrinks within the bounds', () => {
    const { result } = renderHook(() => useResizablePaneWidth(KEY));
    act(() => result.current.resizeBy(100));
    expect(result.current.width).toBe(PANE_DEFAULT_WIDTH + 100);
    act(() => result.current.resizeBy(-5000));
    expect(result.current.width).toBe(PANE_MIN_WIDTH);
  });

  it('reset goes back to the default width', () => {
    localStorage.setItem(KEY, '700');
    const { result } = renderHook(() => useResizablePaneWidth(KEY));
    act(() => result.current.reset());
    expect(result.current.width).toBe(PANE_DEFAULT_WIDTH);
  });

  it('a drag follows the pointer from where it started, and stops listening on pointerup', () => {
    const { result } = renderHook(() => useResizablePaneWidth(KEY));
    act(() => result.current.startDrag(400));
    expect(document.body.style.userSelect).toBe('none');
    act(() => pointer('pointermove', 650));
    expect(result.current.width).toBe(PANE_DEFAULT_WIDTH + 250);
    act(() => pointer('pointermove', 300));
    expect(result.current.width).toBe(PANE_DEFAULT_WIDTH - 100);
    act(() => pointer('pointerup', 300));
    expect(document.body.style.userSelect).toBe('');
    act(() => pointer('pointermove', 900));
    expect(result.current.width).toBe(PANE_DEFAULT_WIDTH - 100);
  });

  it('a new drag ends the previous one, and unmounting ends a drag in progress', () => {
    const { result, unmount } = renderHook(() => useResizablePaneWidth(KEY));
    act(() => result.current.startDrag(0));
    act(() => result.current.startDrag(0));
    act(() => pointer('pointermove', 50));
    expect(result.current.width).toBe(PANE_DEFAULT_WIDTH + 50);
    unmount();
    expect(document.body.style.userSelect).toBe('');
  });
});
