// The painted-in-code palette, read back out of the design tokens (#1905).
//
// Most of the UI paints from a Tailwind class, and a class resolves its token
// by itself. The views in this map's scope cannot: a chart line, a graph edge
// or a matrix swatch is set as a VALUE — an SVG `stroke=` / `fill=` /
// `stopColor=` presentation attribute, a `style={{ … }}` colour, a series
// handed to TimeSeriesChart, an Excel fill. A presentation attribute does not
// resolve `var(--x)` (that syntax is only valid in a CSS property value), and
// an .xlsx has no CSS at all, so those places need the token's literal value.
//
// So the colours are declared once in `src/index.css` (the `--viz-*` block) and
// read back here, from `getComputedStyle(document.documentElement)` — the same
// cascade the classes resolve against, so a `.dark` override applies with no
// second palette in JS. Three things make that safe:
//
//   • ONE SOURCE. The fallback below is index.css itself, parsed at load
//     (`index.css?raw` through utils/cssTokens.js), not a copy of it. jsdom
//     resolves no custom properties at all (getPropertyValue returns ''), so
//     every component test paints from this parse; and a colour changed in
//     index.css reaches it with no second file to edit.
//   • THE CLASS CHECK. A live read is only trusted while `<html>`'s `dark`
//     class agrees with the `isDark` being asked for. React runs a child's
//     effects before its parent's, so a consumer can otherwise re-read in the
//     frame between "isDark flipped" and "the class flipped" and paint the old
//     theme — the charts-flash-the-wrong-theme failure. When the two disagree
//     this returns the parsed values for the theme that was asked for,
//     which are index.css's own values.
//   • THE CACHE. The matrix resolves an access-package colour per column per
//     render; getComputedStyle forces style resolution, so the map is read
//     once per theme and kept. `refreshThemeTokens` drops it, and `useTheme`
//     calls that from the same layout effect that toggles the class, so the
//     first painted frame of a new theme is already re-read.
//
// Two entry points, one reader: `readThemeTokens` is a plain function (the
// Excel export and `getAccessPackageColor` are not in a render), and
// `useThemeTokens` in contexts/ThemeContext.jsx wraps it for components.

import indexCss from '@ui/index.css?raw';
import { themeCustomProperties } from './cssTokens.js';

// The painted-in-code palette: the `--viz-*` block, plus the card surface a
// tag pill's tint is mixed against (utils/colors.js tagPillStyle). Reading the
// real surface token is what retired the hand-kept `_DARK_SURFACE` copy the
// slice-1 guard had to watch (D7).
const isPainted = (name) => name.startsWith('--viz-') || name === '--ia-surface';
const painted = (props) => Object.fromEntries(Object.entries(props).filter(([name]) => isPainted(name)));
const declared = themeCustomProperties(indexCss);

/**
 * index.css's values per theme, resolved to literals. The fallback when the
 * cascade cannot be read (jsdom, SSR) and when it disagrees with the theme
 * being asked for. `dark` is `:root` with `.dark`'s overrides applied —
 * exactly how the browser resolves a token the dark block does not re-point.
 */
export const THEME_TOKENS = {
  light: painted(declared.light),
  dark: painted(declared.dark),
};

/** The token names the palette declares. */
export const themeTokenNames = () => Object.keys(THEME_TOKENS.light);

// One resolved map per theme. Dropped by refreshThemeTokens on a theme change.
const cache = { light: null, dark: null };

/**
 * Read one theme's painted-in-code palette.
 *
 * @param {boolean} isDark which theme's values are wanted
 * @returns {Record<string, string>} token name (with its `--` prefix) → value
 */
export function readThemeTokens(isDark) {
  const key = isDark ? 'dark' : 'light';
  if (cache[key]) return cache[key];

  const parsed = THEME_TOKENS[key];
  const root = typeof document === 'undefined' ? null : document.documentElement;
  // The live cascade is only the right answer while the class agrees with the
  // theme being asked for; mid-toggle it still holds the other theme.
  if (!root || typeof getComputedStyle !== 'function'
      || root.classList.contains('dark') !== Boolean(isDark)) {
    return parsed;
  }

  const computed = getComputedStyle(root);
  const resolved = {};
  for (const name of Object.keys(parsed)) {
    resolved[name] = computed.getPropertyValue(name).trim() || parsed[name];
  }
  cache[key] = resolved;
  return resolved;
}

/**
 * Drop the cache and read `isDark`'s palette afresh. Called from the layout
 * effect that toggles the `dark` class, so the re-read happens after the class
 * lands and before the browser paints.
 *
 * @param {boolean} isDark
 * @returns {Record<string, string>}
 */
export function refreshThemeTokens(isDark) {
  cache.light = null;
  cache.dark = null;
  return readThemeTokens(isDark);
}

/**
 * One token's value in one theme — the single-colour form of readThemeTokens,
 * for a caller that wants exactly one (`getAccessPackageColor`).
 *
 * @param {boolean} isDark
 * @param {string} name token name, with its `--` prefix
 * @returns {string | undefined}
 */
export function themeToken(isDark, name) {
  return readThemeTokens(isDark)[name];
}
