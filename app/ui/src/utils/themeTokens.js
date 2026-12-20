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
//   • THE FALLBACK MAP below ships index.css's values. jsdom resolves no
//     custom properties at all (getPropertyValue returns ''), so without it
//     every component test would paint `undefined`;
//     `src/__tests__/themeTokens.guard.test.js` fails when it drifts from
//     index.css, naming the token.
//   • THE CLASS CHECK. A live read is only trusted while `<html>`'s `dark`
//     class agrees with the `isDark` being asked for. React runs a child's
//     effects before its parent's, so a consumer can otherwise re-read in the
//     frame between "isDark flipped" and "the class flipped" and paint the old
//     theme — the charts-flash-the-wrong-theme failure. When the two disagree
//     this returns the committed values for the theme that was asked for,
//     which are the same colours index.css holds.
//   • THE CACHE. The matrix resolves an access-package colour per column per
//     render; getComputedStyle forces style resolution, so the map is read
//     once per theme and kept. `refreshThemeTokens` drops it, and `useTheme`
//     calls that from the same layout effect that toggles the class, so the
//     first painted frame of a new theme is already re-read.
//
// Two entry points, one reader: `readThemeTokens` is a plain function (the
// Excel export and `getAccessPackageColor` are not in a render), and
// `useThemeTokens` in contexts/ThemeContext.jsx wraps it for components.

/** The light step of every painted-in-code token — `:root` in index.css. */
const LIGHT = {
  '--viz-membership-direct': '#166534',
  '--viz-membership-indirect': '#1e40af',
  '--viz-membership-eligible': '#854d0e',
  '--viz-membership-ink': '#fff',
  '--viz-managed-fallback': '#dbeafe',
  '--viz-ap-1': '#fde68a',
  '--viz-ap-2': '#a7f3d0',
  '--viz-ap-3': '#bfdbfe',
  '--viz-ap-4': '#ddd6fe',
  '--viz-ap-5': '#fbcfe8',
  '--viz-ap-6': '#fed7aa',
  '--viz-ap-7': '#99f6e4',
  '--viz-ap-8': '#c7d2fe',
  '--viz-ap-9': '#fecdd3',
  '--viz-ap-10': '#d9f99d',
  '--viz-ap-11': '#fef08a',
  '--viz-ap-12': '#a5f3fc',
  '--viz-ap-13': '#c4b5fd',
  '--viz-ap-14': '#fda4af',
  '--viz-ap-15': '#bef264',
  '--viz-tag-1': '#1d4ed8',
  '--viz-tag-2': '#047857',
  '--viz-tag-3': '#92400e',
  '--viz-tag-4': '#b91c1c',
  '--viz-tag-5': '#6d28d9',
  '--viz-tag-6': '#be185d',
  '--viz-tag-7': '#0f766e',
  '--viz-tag-8': '#9a3412',
  '--viz-tag-9': '#4338ca',
  '--viz-tag-10': '#3f6212',
  '--viz-tag-new': '#3b82f6',
  '--viz-tag-fallback': '#4b5563',
  '--viz-chart-line': '#3b82f6',
  '--viz-chart-grid': '#e5e7eb',
  '--viz-chart-axis': '#4b5563',
  '--viz-chart-dot-ring': '#fff',
  '--viz-series-governed-share': '#10b981',
  '--viz-series-governed-count': '#059669',
  '--viz-series-ungoverned': '#f59e0b',
  '--viz-series-principals': '#3b82f6',
  '--viz-series-resources': '#8b5cf6',
  '--viz-series-assignments': '#f59e0b',
  '--viz-rel-direct': '#475569',
  '--viz-rel-governed': '#1d4ed8',
  '--viz-rel-eligible': '#b45309',
  '--viz-rel-contains': '#7e22ce',
  '--viz-rel-part-of': '#7e22ce',
  '--viz-rel-grants': '#0369a1',
  '--viz-rel-owner': '#0f766e',
  '--viz-rel-account': '#64748b',
  '--viz-rel-in-context': '#4d7c0f',
  '--viz-rel-manager': '#be185d',
  '--viz-rel-accountable': '#9a3412',
  '--viz-rel-responsible': '#a16207',
  '--viz-rel-synced': '#2563eb',
  '--viz-rel-same': '#4d7c0f',
  '--viz-rel-unknown': '#64748b',
  '--viz-brain-backdrop': 'radial-gradient(ellipse at 30% 20%, #ffffff 0%, #f7fee7 50%, #ecfccb 100%)',
  '--viz-brain-edge': '#65a30d',
  '--viz-brain-edge-dim': '#d9f99d',
  '--viz-brain-label': '#365314',
  '--viz-brain-label-dim': '#84cc16',
  '--viz-brain-node-from': '#d9f99d',
  '--viz-brain-node-mid': '#a3e635',
  '--viz-brain-node-to': '#65a30d',
  '--viz-brain-node-dim-from': '#f7fee7',
  '--viz-brain-node-dim-to': '#ecfccb',
  '--viz-brain-halo': '#a3e635',
  '--viz-brain-node-edge': '#4d7c0f',
  '--viz-brain-node-edge-dim': '#bef264',
  '--viz-brain-count': '#1a2e05',
  '--viz-brain-count-dim': '#84cc16',
  '--viz-radial-edge-selected': '#65a30d',
  '--viz-radial-edge-active': '#a3e635',
  '--viz-radial-edge-inactive': '#e5e7eb',
  '--viz-radial-node-dim': '#d1d5db',
  '--viz-radial-node-dim-text': '#9ca3af',
  '--viz-radial-pulse': '#a3e635',
  '--viz-radial-centre-label': '#4d7c0f',
  '--viz-radial-centre-sub': '#365314',
  '--viz-radial-accent-stroke': '#4d7c0f',
  '--viz-radial-accent-text': '#1a2e05',
  '--viz-radial-accent-label': '#365314',
  '--viz-radial-added-stroke': '#a16207',
  '--viz-radial-added-text': '#422006',
  '--viz-radial-added-label': '#854d0e',
  '--viz-radial-added-pulse': '#fde047',
  '--viz-radial-removed-stroke': '#9f1239',
  '--viz-radial-removed-text': '#4c0519',
  '--viz-radial-removed-label': '#881337',
  '--viz-radial-removed-pulse': '#fb7185',
  '--viz-radial-grad-accent-from': '#f7fee7',
  '--viz-radial-grad-accent-mid': '#d9f99d',
  '--viz-radial-grad-accent-to': '#a3e635',
  '--viz-radial-grad-added-from': '#fffbeb',
  '--viz-radial-grad-added-mid': '#fde68a',
  '--viz-radial-grad-added-to': '#fcd34d',
  '--viz-radial-grad-removed-from': '#fff1f2',
  '--viz-radial-grad-removed-mid': '#fecdd3',
  '--viz-radial-grad-removed-to': '#fda4af',
  '--viz-radial-grad-dim-from': '#f7fee7',
  '--viz-radial-grad-dim-to': '#ecfccb',
  '--viz-radial-grad-centre-from': '#f0fdf4',
  '--viz-radial-grad-centre-to': '#dcfce7',
  // Not a --viz- token: the card surface a tag pill's tint is mixed against
  // (utils/colors.js tagPillStyle). Reading the real token is what retired the
  // hand-kept `_DARK_SURFACE` copy the slice-1 guard had to watch (D7).
  '--ia-surface': '#ffffff',
};

/** Only the entries `.dark` re-points — everything else is one colour. */
const DARK_OVERRIDES = {
  '--viz-ap-1': '#92400e',
  '--viz-ap-2': '#065f46',
  '--viz-ap-3': '#1e40af',
  '--viz-ap-4': '#4c1d95',
  '--viz-ap-5': '#9d174d',
  '--viz-ap-6': '#9a3412',
  '--viz-ap-7': '#115e59',
  '--viz-ap-8': '#312e81',
  '--viz-ap-9': '#9f1239',
  '--viz-ap-10': '#3f6212',
  '--viz-ap-11': '#78350f',
  '--viz-ap-12': '#0c4a6e',
  '--viz-ap-13': '#3b0764',
  '--viz-ap-14': '#881337',
  '--viz-ap-15': '#365314',
  '--viz-tag-fallback': '#9ca3af',
  '--viz-chart-grid': '#374151',
  '--viz-chart-axis': '#9ca3af',
  '--viz-chart-dot-ring': '#0f172a',
  '--viz-rel-direct': '#94a3b8',
  '--viz-rel-governed': '#60a5fa',
  '--viz-rel-eligible': '#fbbf24',
  '--viz-rel-contains': '#c084fc',
  '--viz-rel-part-of': '#c084fc',
  '--viz-rel-grants': '#38bdf8',
  '--viz-rel-owner': '#2dd4bf',
  '--viz-rel-account': '#94a3b8',
  '--viz-rel-in-context': '#a3e635',
  '--viz-rel-manager': '#f472b6',
  '--viz-rel-accountable': '#fdba74',
  '--viz-rel-responsible': '#fde047',
  '--viz-rel-synced': '#93c5fd',
  '--viz-rel-same': '#a3e635',
  '--viz-rel-unknown': '#94a3b8',
  '--viz-brain-backdrop': '#1f2937',
  '--viz-brain-edge': '#84cc16',
  '--viz-brain-edge-dim': '#1a4d10',
  '--viz-brain-label': '#a3e635',
  '--viz-brain-label-dim': '#2d5a1a',
  '--viz-brain-node-dim-from': '#1a3a10',
  '--viz-brain-node-dim-to': '#0d2209',
  '--ia-surface': '#1f2937',
};

/**
 * index.css's values per theme, as committed. The fallback when the cascade
 * cannot be read (jsdom, SSR) and when it disagrees with the theme being asked
 * for. `dark` is `:root` with `.dark`'s overrides applied — exactly how the
 * browser resolves a token the dark block does not re-point.
 */
export const THEME_TOKENS = {
  light: LIGHT,
  dark: { ...LIGHT, ...DARK_OVERRIDES },
};

/** The token names the palette declares. */
export const themeTokenNames = () => Object.keys(LIGHT);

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

  const committed = THEME_TOKENS[key];
  const root = typeof document === 'undefined' ? null : document.documentElement;
  // The live cascade is only the right answer while the class agrees with the
  // theme being asked for; mid-toggle it still holds the other theme.
  if (!root || typeof getComputedStyle !== 'function'
      || root.classList.contains('dark') !== Boolean(isDark)) {
    return committed;
  }

  const computed = getComputedStyle(root);
  const resolved = {};
  for (const name of Object.keys(committed)) {
    resolved[name] = computed.getPropertyValue(name).trim() || committed[name];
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
