// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createElement as h, useContext, useEffect } from 'react';
import { renderHook, act, renderWithProviders, screen, fireEvent, cleanup } from '@ui/test-utils/renderWithProviders';
import { ThemeContext, useThemeTokens } from '@ui/contexts/ThemeContext';
import { THEME_TOKENS } from '@ui/utils/themeTokens';
import { useTheme } from './useTheme';

// jsdom here has no origin (no window.localStorage) and does not implement
// matchMedia, so both are stubbed.
function makeLocalStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

// Controllable matchMedia: tests flip the OS preference and fire the listeners.
function makeMatchMedia(initialMatches = false) {
  let matches = initialMatches;
  const listeners = new Set();
  const mql = {
    get matches() { return matches; },
    addEventListener: (_e, h) => listeners.add(h),
    removeEventListener: (_e, h) => listeners.delete(h),
  };
  const fn = vi.fn(() => mql);
  fn.setMatches = (v) => { matches = v; listeners.forEach((h) => h({ matches: v })); };
  return fn;
}

function setup({ storage = {}, osDark = false } = {}) {
  vi.stubGlobal('localStorage', makeLocalStorage(storage));
  const mm = makeMatchMedia(osDark);
  vi.stubGlobal('matchMedia', mm);
  return mm;
}

describe('useTheme', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.classList.remove('dark');
  });

  it('defaults to light mode with an empty store', () => {
    setup();
    const { result } = renderHook(() => useTheme());
    expect(result.current.mode).toBe('light');
    expect(result.current.isDark).toBe(false);
    expect(localStorage.getItem('themeMode')).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('migrates the legacy darkMode boolean key to themeMode', () => {
    setup({ storage: { darkMode: 'true' } });
    const { result } = renderHook(() => useTheme());
    expect(result.current.mode).toBe('dark');
    expect(localStorage.getItem('themeMode')).toBe('dark');
    expect(localStorage.getItem('darkMode')).toBeNull();
  });

  it('applies the dark class when mode is dark', () => {
    setup({ storage: { themeMode: 'dark' } });
    const { result } = renderHook(() => useTheme());
    expect(result.current.isDark).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('follows the OS preference in auto mode', () => {
    setup({ storage: { themeMode: 'auto' }, osDark: true });
    const { result } = renderHook(() => useTheme());
    expect(result.current.mode).toBe('auto');
    expect(result.current.isDark).toBe(true);
  });

  it('reacts to an OS preference change while in auto mode', () => {
    const mm = setup({ storage: { themeMode: 'auto' }, osDark: false });
    const { result } = renderHook(() => useTheme());
    expect(result.current.isDark).toBe(false);

    act(() => mm.setMatches(true)); // OS flips to dark
    expect(result.current.isDark).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('publishes the painted-in-code palette for the active theme', () => {
    setup({ storage: { themeMode: 'dark' } });
    const { result } = renderHook(() => useTheme());
    expect(result.current.tokens).toEqual(THEME_TOKENS.dark);
  });

  it('has the class on <html> before any child effect reads the palette', () => {
    setup();
    const seen = [];
    // The hazard the register pins (S6-3): React runs a CHILD's effects before
    // its parent's, so a consumer that touches the document in an effect of its
    // own — measuring, drawing to a canvas, re-reading a token — runs in the
    // window between "the app says dark" and "the class says dark". Toggling in
    // a layout effect closes it: layout effects run before any passive effect,
    // child ones included.
    function Probe() {
      const { isDark } = useContext(ThemeContext);
      const edge = useThemeTokens()['--viz-brain-edge'];
      useEffect(() => {
        seen.push({ isDark, classIsDark: document.documentElement.classList.contains('dark'), edge });
      }, [isDark, edge]);
      return h('span', { 'data-testid': 'edge' }, edge);
    }
    function Harness() {
      const { isDark, mode, tokens, setTheme } = useTheme();
      return h(ThemeContext.Provider, { value: { isDark, mode, tokens } },
        h('button', { onClick: () => setTheme('dark') }, 'dark'),
        h(Probe));
    }

    // renderWithProviders wraps its own ThemeContext; the Harness's provider is
    // nested inside it, so the Probe reads the live one.
    renderWithProviders(h(Harness));
    const light = THEME_TOKENS.light['--viz-brain-edge'];
    const dark = THEME_TOKENS.dark['--viz-brain-edge'];
    expect(light, 'the two steps must differ or this proves nothing').not.toBe(dark);
    expect(screen.getByTestId('edge').textContent).toBe(light);

    act(() => { fireEvent.click(screen.getByText('dark')); });
    expect(screen.getByTestId('edge').textContent).toBe(dark);

    expect(seen.some(s => s.isDark), 'the toggle must actually have happened').toBe(true);
    const disagreed = seen.filter(s => s.isDark !== s.classIsDark);
    expect(
      disagreed,
      `a child effect saw the theme and the document disagree: ${JSON.stringify(seen)}`,
    ).toEqual([]);
    // The palette settles on the dark step, and no commit is left holding a
    // colour for the wrong theme. (The toggle does produce one commit with the
    // new class and the previous palette — React flushes the layout effect's
    // state update before the browser paints, so that commit is never drawn;
    // what the layout effect buys is that the DOCUMENT is already in the new
    // theme by the time anything downstream looks at it.)
    expect(seen.at(-1).edge).toBe(dark);
    expect(seen.map(s => s.edge).filter(e => e !== light && e !== dark)).toEqual([]);
    cleanup();
  });

  it('cycles light → auto → dark → light and persists each mode', () => {
    setup();
    const { result } = renderHook(() => useTheme());
    expect(result.current.mode).toBe('light');

    act(() => result.current.cycleTheme());
    expect(result.current.mode).toBe('auto');
    expect(localStorage.getItem('themeMode')).toBe('auto');

    act(() => result.current.cycleTheme());
    expect(result.current.mode).toBe('dark');

    act(() => result.current.cycleTheme());
    expect(result.current.mode).toBe('light');
  });
});
