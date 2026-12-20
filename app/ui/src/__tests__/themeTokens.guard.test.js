// @vitest-environment jsdom
//
// Guard for the painted-in-code palette (#1905).
//
// The colours a component sets as a VALUE — an SVG `stroke=` attribute, a
// `style={{ … }}` colour, a chart series, an Excel fill — are declared in
// `src/index.css` as `--viz-*` and read back through `src/utils/themeTokens.js`.
// jsdom resolves no custom properties, so that module also needs index.css's
// values as a fallback every component test paints from. It gets them by
// parsing index.css itself (`index.css?raw`), not from a committed copy — one
// source, so a colour change is one edit and nothing can drift (CLAUDE.md C2).
//
// This holds:
//
//   • the runtime parse agrees with the guards' reading of index.css, per
//     theme and per token, including `--ia-surface`, the card surface the
//     tag-pill tints are mixed against. Reading that token SUBSUMES the
//     slice-1 `_DARK_SURFACE` guard (D7): `utils/colors.js` keeps no
//     hand-written copy of the dark surface at all;
//   • `.dark` re-pointing a token reaches the dark map;
//   • the two properties the reader's correctness rests on: the parsed map is
//     what a jsdom read returns, and a read for a theme the `<html>` class
//     does not match falls back rather than returning the wrong theme's
//     colours (the "charts flash the wrong theme on toggle" failure).

import { describe, it, expect, afterEach } from 'vitest';
import { INDEX_CSS, VIZ_PREFIX, paintedTokens } from '../../e2e/designTokens.js';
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

describe('the palette is index.css\'s own', () => {
  it('reads a non-empty palette from both sides', () => {
    // Without this every comparison below could pass on two empty maps.
    expect(themeTokenNames().length).toBeGreaterThan(80);
    expect(Object.keys(paintedTokens('light')).length).toBeGreaterThan(80);
  });

  it.each(THEMES)('resolves exactly the %s tokens and values index.css declares', (theme) => {
    expect(
      THEME_TOKENS[theme],
      `utils/themeTokens.js must read every ${VIZ_PREFIX}* token of ${INDEX_CSS}, resolved to its literal`,
    ).toEqual(paintedTokens(theme));
  });

  it('keeps the two themes apart where index.css re-points a token', () => {
    const changed = Object.keys(paintedTokens('dark'))
      .filter(name => paintedTokens('dark')[name] !== paintedTokens('light')[name]);
    expect(changed.length, 'index.css gives several tokens a dark step').toBeGreaterThan(20);
    for (const name of changed) {
      expect(THEME_TOKENS.dark[name], `${name} must carry its dark step`)
        .not.toBe(THEME_TOKENS.light[name]);
    }
  });

  it('hands out literal colours, never a var() reference an SVG attribute cannot resolve', () => {
    for (const theme of THEMES) {
      const refs = Object.entries(THEME_TOKENS[theme]).filter(([, v]) => /\bvar\(/.test(v));
      expect(refs, `${theme}: a presentation attribute does not resolve var()`).toEqual([]);
    }
  });
});

describe('reading the palette', () => {
  it('falls back to the parsed values where the cascade is unreadable (jsdom)', () => {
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
      // Class says light, caller asks for dark → parsed dark, not the live read.
      expect(refreshThemeTokens(true)[name]).toBe(THEME_TOKENS.dark[name]);
      // Class and caller agree → the live value wins.
      document.documentElement.classList.add('dark');
      expect(refreshThemeTokens(true)[name]).toBe('#abcdef');
    } finally {
      window.getComputedStyle = original;
    }
  });

  it('keeps a token that resolves to an empty string on the parsed value', () => {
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
