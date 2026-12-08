// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, act } from '@ui/test-utils/renderWithProviders';
import useResizablePaneWidth, {
  PANE_DEFAULT_WIDTH, PANE_MIN_WIDTH, PANE_MAX_WIDTH, clampPaneWidth, readStoredPane,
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

describe('clampPaneWidth / readStoredPane', () => {
  it('keeps a width between a usable pane and an unreachable one, in whole pixels', () => {
    expect(clampPaneWidth(10)).toBe(PANE_MIN_WIDTH);
    expect(clampPaneWidth(PANE_MAX_WIDTH + 900)).toBe(PANE_MAX_WIDTH);
    expect(clampPaneWidth(501.6)).toBe(502);
  });

  it('falls back to the default width and the split mode on nothing, garbage or unknown values', () => {
    const fallback = { width: PANE_DEFAULT_WIDTH, mode: 'normal' };
    expect(readStoredPane(KEY)).toEqual(fallback);
    localStorage.setItem(KEY, '{not json');
    expect(readStoredPane(KEY)).toEqual(fallback);
    localStorage.setItem(KEY, JSON.stringify({ width: 'wide', mode: 'sideways' }));
    expect(readStoredPane(KEY)).toEqual(fallback);
    localStorage.setItem(KEY, JSON.stringify({ width: -40, mode: 'collapsed' }));
    expect(readStoredPane(KEY)).toEqual({ width: PANE_DEFAULT_WIDTH, mode: 'collapsed' });
  });

  it('reads back a stored width and mode, clamping a width out of range', () => {
    localStorage.setItem(KEY, JSON.stringify({ width: 9999, mode: 'expanded' }));
    expect(readStoredPane(KEY)).toEqual({ width: PANE_MAX_WIDTH, mode: 'expanded' });
  });
});

describe('useResizablePaneWidth', () => {
  it('starts from what was remembered, and remembers every change', () => {
    localStorage.setItem(KEY, JSON.stringify({ width: 600, mode: 'collapsed' }));
    const { result } = renderHook(() => useResizablePaneWidth(KEY));
    expect(result.current).toMatchObject({ width: 600, mode: 'collapsed', isCustom: true });

    act(() => result.current.setMode('expanded'));
    expect(JSON.parse(localStorage.getItem(KEY))).toEqual({ width: 600, mode: 'expanded' });
  });

  it('ignores a mode it does not know', () => {
    const { result } = renderHook(() => useResizablePaneWidth(KEY));
    act(() => result.current.setMode('sideways'));
    expect(result.current.mode).toBe('normal');
  });

  it('resizeBy grows and shrinks within the bounds, and brings a folded pane back beside the detail', () => {
    const { result } = renderHook(() => useResizablePaneWidth(KEY));
    act(() => result.current.setMode('collapsed'));
    act(() => result.current.resizeBy(100));
    expect(result.current).toMatchObject({ width: PANE_DEFAULT_WIDTH + 100, mode: 'normal', isCustom: true });
    act(() => result.current.resizeBy(-5000));
    expect(result.current.width).toBe(PANE_MIN_WIDTH);
  });

  it('reset goes back to the default width', () => {
    localStorage.setItem(KEY, JSON.stringify({ width: 700, mode: 'expanded' }));
    const { result } = renderHook(() => useResizablePaneWidth(KEY));
    act(() => result.current.reset());
    expect(result.current).toMatchObject({ width: PANE_DEFAULT_WIDTH, mode: 'normal', isCustom: false });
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
