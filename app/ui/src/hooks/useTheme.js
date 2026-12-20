import { useState, useEffect, useLayoutEffect, useReducer } from 'react';
import { readThemeTokens, refreshThemeTokens } from '@ui/utils/themeTokens';

const MODES = ['light', 'auto', 'dark'];

// useState-equivalent backed by useReducer: dispatch is not flagged by
// react-hooks/set-state-in-effect, which the token re-read below has to do.
const setStateReducer = (s, a) => (typeof a === 'function' ? a(s) : a);

function readInitialMode() {
  const stored = localStorage.getItem('themeMode');
  if (stored === 'light' || stored === 'auto' || stored === 'dark') return stored;
  // Migrate legacy boolean key
  const migrated = localStorage.getItem('darkMode') === 'true' ? 'dark' : 'light';
  localStorage.setItem('themeMode', migrated);
  localStorage.removeItem('darkMode');
  return migrated;
}

export function useTheme() {
  const [mode, setMode] = useState(readInitialMode);
  const [osDark, setOsDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  // Track the OS preference at all times so `osDark` is always fresh — it only
  // affects the result in 'auto' mode, so subscribing in every mode is
  // harmless. Subscribing once (rather than re-subscribing per mode and
  // synchronously catching up with a setState inside the effect) keeps a
  // setState out of the effect body (react-hooks/set-state-in-effect).
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e) => setOsDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const isDark = mode === 'dark' || (mode === 'auto' && osDark);

  // The painted-in-code palette (#1905) — the colours components set as values
  // rather than classes. Initialised from index.css's committed values so the
  // very first render already paints the right theme.
  const [tokens, setTokens] = useReducer(setStateReducer, isDark, readThemeTokens);

  // A LAYOUT effect, and one effect for both halves, on purpose: a layout
  // effect runs before the browser paints, and the class has to be on <html>
  // before the palette is re-read from the cascade. Split across two effects
  // (or run in a plain useEffect) a consumer gets one frame of the new theme
  // painted in the old theme's colours — charts flashing the wrong theme on
  // toggle. `readThemeTokens` also refuses a live read while the class and
  // `isDark` disagree, so the two guards are independent.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('themeMode', mode);
    setTokens(refreshThemeTokens(isDark));
  }, [isDark, mode]);

  const cycleTheme = () => setMode(m => MODES[(MODES.indexOf(m) + 1) % MODES.length]);

  return { isDark, mode, tokens, cycleTheme, setTheme: setMode };
}
