// Guard for the design-token layer (#1893).
//
// `src/index.css` is the single declaration of the UI's colours and type scale.
// Nothing in the build checks that it stays complete, that both themes resolve,
// or that a hand-kept copy of one of its values still agrees with it — so this
// does, by parsing the CSS (the assignmentTypes.guard.test.js pattern: no
// production code has to be exported or reshaped to be testable).
//
// What it catches:
//   • a token deleted from, or never added to, one of the two themes;
//   • a token that is not exposed to Tailwind through `@theme inline`;
//   • the light focus ring quietly turning back into a copied `#2563eb`
//     instead of deriving from the primary token (#1893 approval condition);
//   • a dark focus ring that fails the 3:1 WCAG non-text contrast minimum
//     against the dark surface (the reason the dark ring does NOT derive);
//   • `_DARK_SURFACE` in utils/colors.js drifting from the dark `surface`
//     token (D7) — the pill tints are mixed against that constant, so a
//     recoloured dark surface silently breaks every tag/category pill.

import { describe, it, expect } from 'vitest';
import { contrastRatio } from '@ui/utils/colors.js';
import {
  COLORS_JS,
  INDEX_CSS,
  RAW_PREFIX,
  darkSurfaceFromColorsJs,
  focusVisibleRule,
  fontSizeSteps,
  lightTokens,
  darkTokens,
  resolvedTokens,
  themeBlock,
  tokenNames,
} from '../../e2e/designTokens.js';

// The token set the approved register pins (D1's twelve + the focus-ring token
// ratified with the approval). Pinned HERE on purpose: the rest of this file
// derives names from index.css, so without this list deleting a token would
// shrink the derived set and pass unnoticed. Extra tokens may be added to
// index.css without touching this list — they are still held to every other
// rule below.
const REQUIRED_TOKENS = [
  'primary', 'primary-hover',
  'surface', 'surface-raised', 'border', 'text', 'text-muted',
  'brand',
  'success', 'warning', 'danger', 'info',
  'focus-ring',
];

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const rgb = (hex) => {
  const full = hex.length === 4 ? hex.slice(1).replace(/./g, c => c + c) : hex.slice(1);
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};

describe('design tokens — completeness', () => {
  it('declares every required token in both themes', () => {
    const light = lightTokens();
    const dark = darkTokens();
    const missing = REQUIRED_TOKENS.flatMap(name => [
      light[name] === undefined ? `:root is missing ${RAW_PREFIX}${name}` : null,
      dark[name] === undefined ? `.dark is missing ${RAW_PREFIX}${name}` : null,
    ]).filter(Boolean);
    expect(missing, `${INDEX_CSS} must declare all ${REQUIRED_TOKENS.length} tokens per theme`).toEqual([]);
  });

  it('declares the same token names in both themes', () => {
    expect(Object.keys(darkTokens()).sort()).toEqual(tokenNames().sort());
  });

  it('resolves every token to a literal colour in both themes', () => {
    for (const theme of /** @type {const} */ (['light', 'dark'])) {
      for (const [name, value] of Object.entries(resolvedTokens(theme))) {
        expect(value, `${theme} ${name} should resolve to a hex colour, got "${value}"`).toMatch(HEX);
      }
    }
  });

  it('exposes every token to Tailwind through @theme inline', () => {
    const theme = themeBlock();
    const unexposed = tokenNames().filter(
      name => theme[`--color-${name}`] !== `var(${RAW_PREFIX}${name})`,
    );
    expect(unexposed, 'each token needs a --color-<token>: var(--ia-<token>) entry in @theme inline').toEqual([]);
  });
});

describe('design tokens — focus ring', () => {
  it('derives the light focus ring from the primary token, not a copied hex', () => {
    expect(
      lightTokens()['focus-ring'],
      'light --ia-focus-ring must REFERENCE --ia-primary so recolouring primary moves the ring too',
    ).toBe(`var(${RAW_PREFIX}primary)`);
    expect(resolvedTokens('light')['focus-ring']).toBe(resolvedTokens('light').primary);
  });

  it('keeps a dark focus ring that clears 3:1 against the dark surface', () => {
    const dark = resolvedTokens('dark');
    const ratio = contrastRatio(rgb(dark['focus-ring']), rgb(dark.surface));
    expect(ratio, `dark focus ring ${dark['focus-ring']} on ${dark.surface} is ${ratio.toFixed(2)}:1`)
      .toBeGreaterThanOrEqual(3);
  });

  it('paints the global :focus-visible outline from the token', () => {
    const rule = focusVisibleRule();
    expect(rule.outline, ':focus-visible must paint its outline from var(--ia-focus-ring)')
      .toContain(`var(${RAW_PREFIX}focus-ring)`);
    expect(
      JSON.stringify(rule),
      ':focus-visible must not hardcode a hex colour — the token already switches per theme',
    ).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});

describe('design tokens — type scale (D8)', () => {
  it('ships an 11px 2xs step plus the standard steps', () => {
    const steps = fontSizeSteps();
    expect(steps['2xs'], 'a text-2xs step must exist').toBeDefined();
    expect(steps['2xs'].size).toBe('0.6875rem');           // 11px at the 16px root
    expect(steps['2xs'].lineHeight).toBeDefined();
    for (const step of ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl']) {
      expect(steps[step], `the ${step} step must be declared in index.css`).toBeDefined();
    }
  });
});

describe('dark surface guard (D7)', () => {
  it('keeps _DARK_SURFACE in utils/colors.js in step with the dark surface token', () => {
    const token = resolvedTokens('dark').surface.toLowerCase();
    const constant = darkSurfaceFromColorsJs().toLowerCase();
    expect(
      constant,
      `_DARK_SURFACE in ${COLORS_JS} is ${constant} but the dark "surface" token in ${INDEX_CSS} is ${token} — `
      + 'the tag/category pill tints are mixed against that constant, so they must be the same colour',
    ).toBe(token);
  });
});
