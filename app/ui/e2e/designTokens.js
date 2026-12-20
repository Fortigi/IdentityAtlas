// @ts-check
//
// The design tokens, read straight out of `src/index.css`.
//
// `index.css` is the single declaration of the token set (#1893), so neither
// the Vitest guard (`src/__tests__/designTokens.guard.test.js`) nor the e2e
// specs keep a second copy of the names or the values — both derive them from
// here. Adding a token to `index.css` therefore automatically brings it under
// the guard and under the "both themes resolve every token" e2e check; nothing
// to remember to update.
//
// Not a `*.spec.js`, so Playwright's testMatch never collects it as a suite.

import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ruleBody, declarations } from '../src/utils/cssTokens.js';

const uiRoot = path.resolve(fileURLToPath(import.meta.url), '../..');   // app/ui/

export const INDEX_CSS = path.join(uiRoot, 'src', 'index.css');

/** Prefix of the raw, per-theme custom properties `@theme inline` maps from. */
export const RAW_PREFIX = '--ia-';
/** Prefix of the type-scale source variables (`--type-base`). */
export const TYPE_PREFIX = '--type-';

/** Prefix of the painted-in-code palette — the colours read back in JS (#1905). */
export const VIZ_PREFIX = '--viz-';

// The parser is the app's own (src/utils/cssTokens.js), so the guards read
// index.css exactly the way utils/themeTokens.js does at runtime.
export { ruleBody, declarations };

/** Raw `--ia-*` declarations of one theme, keyed by token name (prefix stripped). */
function rawTokens(selector) {
  const css = readFileSync(INDEX_CSS, 'utf8');
  /** @type {Record<string, string>} */
  const out = {};
  for (const [name, value] of Object.entries(declarations(ruleBody(css, selector)))) {
    if (name.startsWith(RAW_PREFIX)) out[name.slice(RAW_PREFIX.length)] = value;
  }
  return out;
}

/** Light-theme token values exactly as written (a `var(…)` stays a reference). */
export const lightTokens = () => rawTokens(':root');
/** Dark-theme token values exactly as written. */
export const darkTokens = () => rawTokens('.dark');

/** Token names, in `:root` declaration order. */
export const tokenNames = () => Object.keys(lightTokens());

/**
 * One theme's token values with every `var(--ia-…)` reference followed, so a
 * derived token (light `focus-ring` → `primary`) yields its literal colour.
 *
 * @param {'light' | 'dark'} theme
 * @returns {Record<string, string>}
 */
export function resolvedTokens(theme) {
  const raw = theme === 'dark' ? darkTokens() : lightTokens();
  const resolve = (value, seen) => {
    const m = /^var\(\s*--ia-([\w-]+)\s*\)$/.exec(value);
    if (!m) return value;
    if (seen.has(m[1])) throw new Error(`index.css: token "${m[1]}" references itself`);
    seen.add(m[1]);
    // A dark token may derive from a light-only chain; fall back to light.
    const next = raw[m[1]] ?? lightTokens()[m[1]];
    if (next === undefined) throw new Error(`index.css: token references missing --ia-${m[1]}`);
    return resolve(next, seen);
  };
  return Object.fromEntries(
    Object.entries(raw).map(([name, value]) => [name, resolve(value, new Set([name]))]),
  );
}

/** `@theme inline` declarations — the Tailwind-facing side of the tokens. */
export const themeBlock = () => declarations(ruleBody(readFileSync(INDEX_CSS, 'utf8'), '@theme inline'));

/**
 * The categorical palette (#1904), keyed by token name with `--color-` stripped
 * — the badge hues the `utils/` style maps paint from. A theme-aware entry is a
 * `--cat-<name>` pair in `:root` / `.dark`, exposed through `@theme inline` as
 * `--color-<name>: var(--cat-<name>)`; a constant one (a thin mark, the same in
 * both themes) sits in the plain `@theme` block. `ruleBody` matches a selector
 * exactly, so `@theme` reaches that block and `@theme inline` the other.
 *
 * Values are the light step; `catTokens('dark')` has the dark one.
 *
 * @returns {Record<string, string>}
 */
export function paletteTokens() {
  const css = readFileSync(INDEX_CSS, 'utf8');
  const out = /** @type {Record<string, string>} */ ({});
  for (const [name, value] of Object.entries(declarations(ruleBody(css, '@theme')))) {
    if (name.startsWith('--color-')) out[name.slice('--color-'.length)] = value;
  }
  const light = catTokens('light');
  for (const [name, value] of Object.entries(declarations(ruleBody(css, '@theme inline')))) {
    const m = /^var\(\s*--cat-([\w-]+)\s*\)$/.exec(value);
    if (name.startsWith('--color-') && m) out[name.slice('--color-'.length)] = light[m[1]];
  }
  return out;
}

/**
 * The `--cat-*` declarations of one theme, keyed by name with the prefix
 * stripped — the theme-aware half of the categorical palette.
 *
 * @param {'light' | 'dark'} theme
 * @returns {Record<string, string>}
 */
export function catTokens(theme) {
  const css = readFileSync(INDEX_CSS, 'utf8');
  const out = /** @type {Record<string, string>} */ ({});
  for (const [name, value] of Object.entries(declarations(ruleBody(css, theme === 'dark' ? '.dark' : ':root')))) {
    if (name.startsWith('--cat-')) out[name.slice('--cat-'.length)] = value;
  }
  return out;
}

/**
 * The `--type-*` source variables of the type scale, keyed with the prefix
 * stripped. Only the base step has one today (#1906): `@theme inline`
 * substitutes a value rather than a `var()`, so a step that is written as a
 * literal there compiles to a frozen number and cannot be re-pointed at
 * runtime, while `--text-base: var(--type-base)` compiles to a var reference
 * and can.
 *
 * @returns {Record<string, string>}
 */
export function typeTokens() {
  const css = readFileSync(INDEX_CSS, 'utf8');
  /** @type {Record<string, string>} */
  const out = {};
  for (const [name, value] of Object.entries(declarations(ruleBody(css, ':root')))) {
    if (name.startsWith(TYPE_PREFIX)) out[name.slice(TYPE_PREFIX.length)] = value;
  }
  return out;
}

/**
 * `{ '<step>': { size, lineHeight, source } }` from the `@theme inline` type
 * scale. A step declared as `var(--type-x)` reports the resolved size and names
 * `x` as its `source`, so a caller sees the same number whichever way the step
 * is wired.
 */
export function fontSizeSteps() {
  const theme = themeBlock();
  const types = typeTokens();
  /** @type {Record<string, { size: string, lineHeight: string | undefined, source: string | undefined }>} */
  const steps = {};
  for (const [name, value] of Object.entries(theme)) {
    const m = /^--text-([\w-]+)$/.exec(name);
    if (!m) continue;
    const ref = new RegExp(`^var\\(\\s*${TYPE_PREFIX}([\\w-]+)\\s*\\)$`).exec(value)?.[1];
    if (ref !== undefined && types[ref] === undefined) {
      throw new Error(`index.css: --text-${m[1]} references missing ${TYPE_PREFIX}${ref}`);
    }
    steps[m[1]] = {
      size: ref === undefined ? value : types[ref],
      lineHeight: theme[`--text-${m[1]}--line-height`],
      source: ref,
    };
  }
  return steps;
}

/** The global `:focus-visible` rule's declarations. */
export const focusVisibleRule = () => declarations(ruleBody(readFileSync(INDEX_CSS, 'utf8'), ':focus-visible'));

/**
 * The painted-in-code palette of one theme (#1905), exactly as the browser
 * resolves it: every `--viz-*` declared in `:root`, with `.dark`'s overrides
 * applied for the dark theme, plus the `surface` token a tag pill's tint is
 * mixed against. This is the map `src/utils/themeTokens.js` commits for jsdom,
 * so the guard can compare the two key for key.
 *
 * @param {'light' | 'dark'} theme
 * @returns {Record<string, string>}
 */
export function paintedTokens(theme) {
  const css = readFileSync(INDEX_CSS, 'utf8');
  const of = (selector) => Object.fromEntries(
    Object.entries(declarations(ruleBody(css, selector)))
      .filter(([name]) => name.startsWith(VIZ_PREFIX)),
  );
  const viz = theme === 'dark' ? { ...of(':root'), ...of('.dark') } : of(':root');
  return { ...viz, [`${RAW_PREFIX}surface`]: resolvedTokens(theme).surface };
}

/**
 * Pin the theme before the app boots: `useTheme` reads `localStorage.themeMode`
 * on its first render, so seeding it is a deterministic substitute for clicking
 * the Light/Auto/Dark control (which would itself end up in a screenshot).
 * Must be called before `page.goto`.
 *
 * @param {import('@playwright/test').Page} page
 * @param {'light' | 'dark'} theme
 */
export async function pinTheme(page, theme) {
  await page.addInitScript((mode) => {
    window.localStorage.setItem('themeMode', mode);
  }, theme);
}

/**
 * The `<html>` class a pinned theme must produce — asserting it is what stops a
 * spec from silently measuring (or capturing) the wrong theme.
 *
 * @param {'light' | 'dark'} theme
 * @returns {RegExp}
 */
export function htmlThemeClass(theme) {
  return theme === 'dark' ? /(^|\s)dark(\s|$)/ : /^(?!.*\bdark\b).*$/;
}

/**
 * A `#rgb` / `#rrggbb` token value as the `rgb(r, g, b)` string a browser
 * reports for a resolved colour, so an e2e can compare computed styles.
 *
 * @param {string} hex
 * @returns {string}
 */
export function hexToRgb(hex) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`not a hex colour: ${hex}`);
  const full = m[1].length === 3 ? m[1].replace(/./g, c => c + c) : m[1];
  const n = parseInt(full, 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

// One parse of a colour-bearing utility class, shared by the two readers below
// so "which token does this class name" is answered in a single place: an
// optional variant, a colour-carrying prefix, an optional side segment
// (`border-l-…`, `ring-offset-…`) and an optional `/opacity` tail.
const COLOUR_CLASS =
  /^(?:hover:|group-hover:|focus:|focus-visible:)?(?:bg|text|border|ring|outline|divide|fill|stroke|decoration)-(?:[lrtbxy]-|offset-)?([\w-]+?)(?:\/\d+)?$/;
// Utilities that share a colour prefix but name no colour: a size or weight
// (`text-xs`, `border-2`), an alignment (`text-left`), a bare side or axis
// (`border-b`, `divide-y`), a line style (`decoration-dotted`,
// `border-collapse`) or a CSS-wide keyword.
const NOT_COLOUR = new RegExp('^(?:'
  + String.raw`\d|xs$|sm$|base$|lg$|xl$|\dxl$|2xs$|3xs$|left$|right$|center$|transparent$|current$|inherit$|white$`
  + '|' + ['[lrtbxyse]', 'collapse', 'separate', 'solid', 'dashed', 'dotted', 'double', 'wavy',
    'none', 'auto', 'hidden', 'nowrap', 'ellipsis', 'clip'].map(k => `${k}$`).join('|')
  + ')');

/**
 * The token a colour class names (`bg-tier-low-soft` → `tier-low-soft`,
 * `border-l-rollup-edge` → `rollup-edge`), or null when the class carries no
 * colour. A `dark:` prefix is stripped, so both forms answer the same.
 *
 * @param {string} cls
 * @returns {string | null}
 */
export function colourTokenOf(cls) {
  const m = COLOUR_CLASS.exec(cls.startsWith('dark:') ? cls.slice('dark:'.length) : cls);
  return m && !NOT_COLOUR.test(m[1]) ? m[1] : null;
}

/** Every token name index.css declares — theme tokens and categorical palette alike. */
export const declaredColourTokens = () => new Set([
  ...Object.keys(darkTokens()), ...Object.keys(catTokens('dark')), ...Object.keys(paletteTokens()),
]);

/**
 * A declared token value with every hex colour inside it rewritten to the
 * `rgb(r, g, b)` form, so a value as written in `index.css` and the value the
 * browser reports for it compare equal.
 *
 * The production bundle's CSS is minified, and the minifier re-serializes a
 * colour it can shorten: `--viz-brain-backdrop`'s gradient is declared with
 * `#ffffff` and served as `#fff`. Same paint, different bytes — and because a
 * compound value (a gradient) carries its colours inline, there is no way to
 * compare it as a colour rather than as a string without normalising first.
 * Comparing the normalised forms keeps the check on the paint, which is what a
 * token resolving wrongly would actually change.
 *
 * @param {string} value
 * @returns {string}
 */
export function normalizeColours(value) {
  return value.replace(/#(?:[0-9a-f]{3}|[0-9a-f]{6})\b/gi, hexToRgb);
}

/**
 * The classes in a style-map string that would NOT follow the theme: any
 * `dark:` class (the maps paint from theme-aware tokens, so one is a leftover
 * of the two-step palette), and any colour class naming neither a theme token
 * (`--ia-*`), a theme-aware categorical token (`--cat-*` in both themes) nor a
 * declared constant mark. Layout utilities (`px-2`, `text-xs`, `ring-1`) are
 * skipped. An empty result is the "covers both themes" property the maps'
 * dark-mode tests used to assert as "has a dark: twin".
 *
 * @param {string} classString
 * @returns {string[]}
 */
export function unthemedColours(classString) {
  const ok = declaredColourTokens();
  return classString.split(/\s+/).filter(Boolean).filter((cls) => {
    if (cls.startsWith('dark:')) return true;
    const token = colourTokenOf(cls);
    return token !== null && !ok.has(token);
  });
}

/**
 * The DECLARED palette / theme tokens a class string names — the other
 * direction of the same parse, for asking which tokens a file actually paints
 * with (the orphan half of badgePalette.guard.test.js).
 *
 * @param {string} classString
 * @returns {string[]}
 */
export function themedColours(classString) {
  const ok = declaredColourTokens();
  return classString.split(/\s+/).filter(Boolean)
    .map(colourTokenOf).filter(token => token !== null && ok.has(token));
}
