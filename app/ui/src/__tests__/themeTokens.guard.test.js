// @vitest-environment jsdom
//
// Guard for the painted-in-code palette (#1905).
//
// The colours a component sets as a VALUE — an SVG `stroke=` attribute, a
// `style={{ … }}` colour, a chart series, an Excel fill — are declared in
// `src/index.css` as `--viz-*` and read back through `src/utils/themeTokens.js`.
// jsdom resolves no custom properties, so that module also COMMITS index.css's
// values as the fallback every component test paints from. Two copies of one
// palette, which is exactly the drift the Declare-once principle is about
// (CLAUDE.md C2): the fallback can go stale and nothing in the build would say
// a word — the app would keep painting the old colour in every test and in any
// environment where the cascade cannot be read.
//
// So this parses both sides and fails on any difference, naming the token:
//
//   • a `--viz-*` token added to index.css and not to the map (or the reverse);
//   • a value changed on one side only, per theme;
//   • `.dark` re-pointing a token the committed dark map does not re-point;
//   • the `surface` token the tag-pill tints are mixed against drifting from
//     index.css. That last one SUBSUMES the slice-1 `_DARK_SURFACE` guard (D7):
//     `utils/colors.js` no longer keeps a hand-written copy of the dark surface
//     at all, it reads the token, so the thing that guard watched is gone.
//
// It also holds the two properties the reader's correctness rests on: the
// committed map is what a jsdom read returns, and a read for a theme the
// `<html>` class does not match falls back rather than returning the wrong
// theme's colours (the "charts flash the wrong theme on toggle" failure).

import { describe, it, expect, afterEach } from 'vitest';
import {
  INDEX_CSS,
  THEME_TOKENS_JS,
  VIZ_PREFIX,
  committedThemeTokens,
  paintedTokens,
} from '../../e2e/designTokens.js';
import {
  THEME_TOKENS,
  readThemeTokens,
  refreshThemeTokens,
  themeToken,
  themeTokenNames,
} from '@ui/utils/themeTokens';

const THEMES = /** @type {const} */ (['light', 'dark']);

// The reader caches per theme, and these tests move the `dark` class about.
afterEach(() => {
  document.documentElement.classList.remove('dark');
  refreshThemeTokens(false);
});

describe('the committed palette matches index.css', () => {
  it('reads a non-empty palette from both sides', () => {
    // Without this every comparison below could pass on two empty maps.
    expect(themeTokenNames().length).toBeGreaterThan(80);
    expect(Object.keys(paintedTokens('light')).length).toBeGreaterThan(80);
  });

  it.each(THEMES)('declares exactly the same %s token names as index.css', (theme) => {
    const declared = Object.keys(paintedTokens(theme)).sort();
    const committed = Object.keys(THEME_TOKENS[theme]).sort();
    expect(
      committed,
      `the ${theme} map in ${THEME_TOKENS_JS} must hold every ${VIZ_PREFIX}* token ${INDEX_CSS} declares`,
    ).toEqual(declared);
  });

  it.each(THEMES)('holds index.css\'s exact %s value for every token', (theme) => {
    const declared = paintedTokens(theme);
    const committed = THEME_TOKENS[theme];
    const drifted = Object.keys(declared)
      .filter(name => declared[name] !== committed[name])
      .map(name => `${name}: index.css has "${declared[name]}", themeTokens.js has "${committed[name]}"`);
    expect(
      drifted,
      `the committed ${theme} fallback drifted from ${INDEX_CSS} — every component test and every `
      + 'environment that cannot read the cascade would keep painting the stale colour',
    ).toEqual([]);
  });

  it('keeps the two themes apart where index.css re-points a token', () => {
    // The dark map is the light one with .dark's overrides applied, so a token
    // index.css re-points must differ here too — otherwise a dark override was
    // added to the CSS and never carried across.
    const changed = Object.keys(paintedTokens('dark'))
      .filter(name => paintedTokens('dark')[name] !== paintedTokens('light')[name]);
    expect(changed.length, 'index.css gives several tokens a dark step').toBeGreaterThan(20);
    for (const name of changed) {
      expect(THEME_TOKENS.dark[name], `${name} must carry its dark step`)
        .not.toBe(THEME_TOKENS.light[name]);
    }
  });
});

describe('reading the palette', () => {
  it('falls back to the committed values where the cascade is unreadable (jsdom)', () => {
    // jsdom implements getComputedStyle but resolves no custom property, so
    // this is the path every mount test takes.
    expect(readThemeTokens(false)).toEqual(THEME_TOKENS.light);
    document.documentElement.classList.add('dark');
    refreshThemeTokens(true);
    expect(readThemeTokens(true)).toEqual(THEME_TOKENS.dark);
  });

  it('refuses a live read while the dark class disagrees with the theme asked for', () => {
    // The flash-the-wrong-theme failure: between "isDark flipped" and "the
    // class flipped" the cascade still holds the other theme. Proven by making
    // a live read return a sentinel and showing it is not used mid-toggle.
    const name = '--viz-brain-edge';
    const original = window.getComputedStyle;
    window.getComputedStyle = () => ({ getPropertyValue: () => '#abcdef' });
    try {
      // Class says light, caller asks for dark → committed dark, not the live read.
      expect(refreshThemeTokens(true)[name]).toBe(THEME_TOKENS.dark[name]);
      // Class and caller agree → the live value wins.
      document.documentElement.classList.add('dark');
      expect(refreshThemeTokens(true)[name]).toBe('#abcdef');
    } finally {
      window.getComputedStyle = original;
    }
  });

  it('keeps a token that resolves to an empty string on the committed value', () => {
    // A browser returns '' for a custom property index.css does not declare.
    const original = window.getComputedStyle;
    window.getComputedStyle = () => ({ getPropertyValue: () => '  ' });
    try {
      expect(refreshThemeTokens(false)).toEqual(THEME_TOKENS.light);
    } finally {
      window.getComputedStyle = original;
    }
  });

  it('hands out one token by name, per theme', () => {
    expect(themeToken(false, '--ia-surface')).toBe(THEME_TOKENS.light['--ia-surface']);
    document.documentElement.classList.add('dark');
    refreshThemeTokens(true);
    expect(themeToken(true, '--ia-surface')).toBe(THEME_TOKENS.dark['--ia-surface']);
    expect(themeToken(false, '--viz-not-a-token')).toBeUndefined();
  });

  it('serves a repeated read from the cache rather than the cascade', () => {
    // The matrix resolves an AP colour per column per render; getComputedStyle
    // forces style resolution, so a cache miss per cell would be felt.
    document.documentElement.classList.add('dark');
    refreshThemeTokens(true);
    let reads = 0;
    const original = window.getComputedStyle;
    window.getComputedStyle = (...args) => { reads++; return original(...args); };
    try {
      readThemeTokens(true);
      readThemeTokens(true);
      expect(reads).toBe(0);
      refreshThemeTokens(true);
      readThemeTokens(true);
      expect(reads).toBe(1);
    } finally {
      window.getComputedStyle = original;
    }
  });
});
