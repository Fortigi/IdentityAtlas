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
//     recoloured dark surface silently breaks every tag/category pill;
//   • a status token whose text no longer clears 4.5:1 on its own 10% tint
//     (`bg-success/10 text-success`, the Badge / status-pill recipe);
//   • a dense grid step (3xs–6xs, #1897) that changed size or grew a
//     line-height — those steps replaced bare `text-[Npx]` values inside
//     fixed-height boxes, so a line-height here re-flows the matrix.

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
  typeTokens,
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

  it('wires the base step through a source variable, so it can be re-pointed', () => {
    // `@theme inline` substitutes a VALUE, so a step written as a literal there
    // compiles to a frozen number: changing it needs a rebuild and nothing can
    // flip it at runtime. The base step therefore goes through `--type-base`
    // (#1906), which is what makes "change the base font size in one file"
    // provable on a running app — e2e/design-token-proof.spec.js asserts the
    // flip reaches body text on every main screen.
    const steps = fontSizeSteps();
    expect(steps.base.source, 'text-base must read --type-base').toBe('base');
    expect(steps.base.size, 'the base step is unchanged at 16px').toBe('1rem');
    expect(typeTokens().base).toBe('1rem');
    expect(
      themeBlock()['--text-base'],
      'the @theme entry must be the var() reference, not a copy of the value',
    ).toBe('var(--type-base)');
    // Its line-height is a unitless ratio, so a re-pointed size carries the
    // leading with it instead of leaving 24px lines around 17.5px text.
    expect(steps.base.lineHeight, 'the base leading must be a ratio').toMatch(/^calc\(/);
    expect(steps.base.lineHeight).not.toMatch(/px|rem/);
  });

  // The dense end of the scale (#1897). The matrix grid's micro-typography —
  // rotated column labels, the D/I/E swatch letters, the marker dots — used to
  // be ~68 bare `text-[Npx]` values across the grid files. Each named step must
  // keep the exact size it replaced, or the grid re-flows.
  const DENSE_STEPS = { '3xs': '0.625rem', '4xs': '0.5625rem', '5xs': '0.5rem', '6xs': '0.4375rem' };

  it('names the dense grid steps at the sizes they replaced', () => {
    const steps = fontSizeSteps();
    for (const [name, size] of Object.entries(DENSE_STEPS)) {
      expect(steps[name], `a text-${name} step must exist`).toBeDefined();
      expect(steps[name].size, `text-${name} must stay at ${size}`).toBe(size);
    }
  });

  it('leaves the dense grid steps without a line-height', () => {
    const steps = fontSizeSteps();
    const withLineHeight = Object.keys(DENSE_STEPS).filter(name => steps[name]?.lineHeight !== undefined);
    expect(
      withLineHeight,
      'the dense steps sit in fixed-height, often rotated boxes that bring their own leading; '
      + 'a line-height here re-flows the matrix grid',
    ).toEqual([]);
  });

  it('keeps the scale strictly descending from 2xs down', () => {
    const steps = fontSizeSteps();
    const rem = (name) => parseFloat(steps[name].size);
    const ladder = ['2xs', '3xs', '4xs', '5xs', '6xs'];
    for (let i = 1; i < ladder.length; i++) {
      expect(rem(ladder[i]), `text-${ladder[i]} must be smaller than text-${ladder[i - 1]}`)
        .toBeLessThan(rem(ladder[i - 1]));
    }
  });
});

// `bg-<status>/10` over a surface: what the browser paints under a status pill.
const tint = (fg, bg, alpha) => ({
  r: Math.round(alpha * fg.r + (1 - alpha) * bg.r),
  g: Math.round(alpha * fg.g + (1 - alpha) * bg.g),
  b: Math.round(alpha * fg.b + (1 - alpha) * bg.b),
});

describe('design tokens — status pill contrast', () => {
  // Badge.jsx and the status pills paint `bg-<status>/10 text-<status>` at
  // 11–12px, so the text must clear the 4.5:1 WCAG AA small-text minimum on
  // that tint — on both surfaces a pill sits on, in both themes.
  it('keeps every status colour readable on its own 10% tint', () => {
    const failures = [];
    for (const theme of /** @type {const} */ (['light', 'dark'])) {
      const t = resolvedTokens(theme);
      for (const status of ['success', 'warning', 'danger', 'info']) {
        for (const surface of ['surface', 'surface-raised']) {
          const fg = rgb(t[status]);
          const ratio = contrastRatio(fg, tint(fg, rgb(t[surface]), 0.1));
          if (ratio < 4.5) failures.push(`${theme} ${status} ${t[status]} on its tint over ${surface}: ${ratio.toFixed(2)}:1`);
        }
      }
    }
    expect(failures, 'status text must clear 4.5:1 on bg-<status>/10').toEqual([]);
  });
});

describe('design tokens — borders stay visible', () => {
  // Table headers paint `bg-surface-raised` with `border-border` dividers. When
  // the dark border was the same gray-700 as the raised surface, every header
  // divider in dark mode vanished (the access matrix, #1897). A border must stand
  // off both surfaces it is drawn on, in both themes.
  it('keeps the border token distinguishable from surface and surface-raised', () => {
    const failures = [];
    for (const theme of /** @type {const} */ (['light', 'dark'])) {
      const t = resolvedTokens(theme);
      for (const surface of ['surface', 'surface-raised']) {
        const ratio = contrastRatio(rgb(t.border), rgb(t[surface]));
        if (ratio < 1.15) failures.push(`${theme} border ${t.border} on ${surface} ${t[surface]}: ${ratio.toFixed(2)}:1`);
      }
    }
    expect(failures, 'border must not blend into the surface it divides').toEqual([]);
  });
});

describe('design tokens — ink on filled blocks', () => {
  // `on-accent` is the label of a filled primary button (and an avatar
  // initial), `terminal-text` the output in a console pane (#1903). Both are
  // body-size text, so both must clear 4.5:1 on what they sit on, in both themes.
  it('keeps on-accent readable on primary and primary-hover, and terminal text on the terminal', () => {
    const failures = [];
    for (const theme of /** @type {const} */ (['light', 'dark'])) {
      const t = resolvedTokens(theme);
      const pairs = [['on-accent', 'primary'], ['on-accent', 'primary-hover'], ['terminal-text', 'terminal']];
      for (const [fg, bg] of pairs) {
        const ratio = contrastRatio(rgb(t[fg]), rgb(t[bg]));
        if (ratio < 4.5) failures.push(`${theme} ${fg} ${t[fg]} on ${bg} ${t[bg]}: ${ratio.toFixed(2)}:1`);
      }
    }
    expect(failures, 'text on a filled block must clear 4.5:1').toEqual([]);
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
