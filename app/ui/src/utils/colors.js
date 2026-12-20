// The colours below are declared in `src/index.css` (the `--viz-*` block) and
// read back through utils/themeTokens.js — this file names the tokens and
// holds the logic that applies them. Recolour a swatch THERE, not here.
//
// Two shapes, for one reason: a palette that is the same in both themes is an
// exported array/object built from the committed values, because its consumers
// read it at MODULE LOAD (the Excel export derives its ARGB fills from
// TYPE_COLORS before anything renders) where no theme and no cascade exist
// yet. A palette that switches per theme is resolved per call instead, so it
// follows the live theme.
import { THEME_TOKENS, readThemeTokens, themeToken } from './themeTokens';

const COMMITTED = THEME_TOKENS.light;
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

// The tag/category colour picker's swatches — WCAG 2.0 AA compliant
// (≥4.5:1 on white), Tailwind 700–800 tier. The colour a tag then CARRIES is
// data on its row, not one of these: `tagPillStyle` takes any hex.
export const TAG_COLORS = range(10).map(i => COMMITTED[`--viz-tag-${i}`]);

// The default colour a newly created tag starts on.
export const NEW_TAG_COLOR = COMMITTED['--viz-tag-new'];

// One colour per access-package / business-role column, in hue order: pastels
// in light mode, saturated darks in dark mode. The token names are the source
// of truth; the two arrays are the resolved steps, for the Excel export (which
// is light-only, a workbook has no theme) and for tests.
const AP_TOKENS = range(15).map(i => `--viz-ap-${i}`);
export const AP_COLORS = AP_TOKENS.map(name => THEME_TOKENS.light[name]);
export const AP_COLORS_DARK = AP_TOKENS.map(name => THEME_TOKENS.dark[name]);

export function getAccessPackageColor(index, isDark) {
  return themeToken(isDark, AP_TOKENS[index % AP_TOKENS.length]);
}

// ── Contrast-safe tag / category pill colours ───────────────────────────────
// Tag and category colours arrive as arbitrary hex (from the TAG_COLORS picker
// or from imported data). The old pills built their look inline as
// `{ backgroundColor: color+'20', borderColor: color, color: color }` — the raw
// colour as *text*. That fails WCAG contrast in two ways: a pale category colour
// on a near-white tint in light mode, and (worse) a dark colour as text on a
// dark tint in dark mode. `tagPillStyle` keeps the coloured look but nudges the
// text toward black (light) / white (dark) until it clears AA (4.5:1) against
// the tinted background, per the active theme.

// Pure white and pure black: the ANCHORS the text is nudged toward until it
// clears AA, and the anchor a dark border is lightened against. Mix maths, not
// palette — the recipe reaches the limit of the channel, not a chosen colour —
// so these stay constants. The backdrop the tint is mixed against is the
// `surface` token itself, read per theme (it used to be a hand-kept
// `_DARK_SURFACE` copy of the dark surface, which needed its own guard, D7).
const _WHITE = { r: 255, g: 255, b: 255 };
const _BLACK = { r: 0, g: 0, b: 0 };

function _hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex == null ? '' : hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function _rgbToHex({ r, g, b }) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}
function _mix(a, b, t) {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}
function _relLuminance({ r, g, b }) {
  const ch = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
// WCAG contrast ratio between two rgb colours.
export function contrastRatio(a, b) {
  const la = _relLuminance(a);
  const lb = _relLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

// Returns inline styles for a tag/category pill whose text is nudged to clear
// WCAG AA (4.5:1) against the tinted background for the active theme.
export function tagPillStyle(hex, isDark = false) {
  const tokens = readThemeTokens(isDark);
  const base = _hexToRgb(hex) || _hexToRgb(tokens['--viz-tag-fallback']);
  // The card the pill sits on, so the tint is mixed against the real backdrop
  // in either theme (white in light mode, the dark surface in dark mode).
  const surface = _hexToRgb(tokens['--ia-surface']) || _WHITE;
  // Round the background once and measure against the *rounded* text, so the AA
  // check reflects the emitted #rrggbb values (rounding can shave ~0.01 off the
  // ratio and would otherwise let a 4.49 slip through).
  const bgHex = _rgbToHex(_mix(base, surface, isDark ? 0.82 : 0.86));
  const bgRounded = _hexToRgb(bgHex);
  const toward = isDark ? _WHITE : _BLACK;
  let text = base;
  // Nudge toward white (dark theme) / black (light theme) until the text clears
  // AA. The bg is a near-white / near-gray-800 tint, so pure white/black always
  // clears eventually; 24 steps is a safe upper bound before that limit.
  for (let i = 0; i < 24 && contrastRatio(_hexToRgb(_rgbToHex(text)), bgRounded) < 4.5; i++) {
    text = _mix(text, toward, 0.12);
  }
  const border = isDark ? _mix(base, _WHITE, 0.25) : base;
  return { backgroundColor: bgHex, borderColor: _rgbToHex(border), color: _rgbToHex(text) };
}

// Matrix cell / legend badge colours, keyed by membershipType. The matrix view
// (vw_ResourceUserPermissionAssignments) collapses every source assignment type
// onto how the access is HELD, so only these three ever render as badges — on
// screen and in the Excel export legend alike. The retired types that used to
// have swatches here (Owner/Governed/OAuth2Grant/AppRole/AppRoleViaGroup) can no
// longer appear in the data; see app/api/src/ingest/assignmentTypes.guard.test.js.
export const TYPE_COLORS = {
  Direct:   { letter: 'D', bg: COMMITTED['--viz-membership-direct'],   text: COMMITTED['--viz-membership-ink'] },
  Indirect: { letter: 'I', bg: COMMITTED['--viz-membership-indirect'], text: COMMITTED['--viz-membership-ink'] },
  Eligible: { letter: 'E', bg: COMMITTED['--viz-membership-eligible'], text: COMMITTED['--viz-membership-ink'] },
};

// The fill of a cell a business role manages when its role has no column of
// its own to take a colour from (matrix/MatrixCell.helpers.js, and the same
// fallback in the Excel export).
export const MANAGED_BG_FALLBACK = COMMITTED['--viz-managed-fallback'];

// The trend-chart series palette: the token each metric's line or bar is drawn
// from. One map, because the Dashboard's Trends tab and the matrix Scope panel
// plot the same metrics — "% governed" must be the same green on both screens,
// which two hand-kept lists of hexes could not promise. Resolve a name through
// `useThemeTokens()` (or readThemeTokens) at render time.
export const SERIES_TOKENS = {
  governedShare: '--viz-series-governed-share',
  governedCount: '--viz-series-governed-count',
  ungoverned:    '--viz-series-ungoverned',
  principals:    '--viz-series-principals',
  resources:     '--viz-series-resources',
  assignments:   '--viz-series-assignments',
};
