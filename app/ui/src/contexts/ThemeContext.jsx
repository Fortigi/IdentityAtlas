import { createContext, useContext } from 'react';
import { readThemeTokens } from '@ui/utils/themeTokens';

// Provides isDark, the mode string and the painted-in-code palette to
// components that need them as values. Tailwind dark: classes work
// automatically via the `dark` class on <html>; this context is only needed
// where a colour is set in code rather than as a class (chart series, graph
// edges, AP colors, tier boxes) — see utils/themeTokens.js.
export const ThemeContext = createContext({ isDark: false, mode: 'light' });

export const useIsDark = () => useContext(ThemeContext).isDark;
export const useThemeMode = () => useContext(ThemeContext).mode;

/**
 * The painted-in-code palette for the active theme (#1905): `{ '--viz-…': '#rrggbb' }`.
 *
 * `useTheme` publishes an already-resolved map, re-read in the same layout
 * effect that flips the `dark` class so a consumer never renders the old
 * theme's colours. Outside that provider — a mount test, a component rendered
 * on its own — it falls back to reading the palette for the context's theme,
 * which in jsdom is index.css's committed values.
 */
export function useThemeTokens() {
  const { isDark, tokens } = useContext(ThemeContext);
  return tokens || readThemeTokens(isDark);
}
