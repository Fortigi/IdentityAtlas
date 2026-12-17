// @ts-check
//
// Design tokens, proven in the running app (#1893).
//
// The Vitest guard (src/__tests__/designTokens.guard.test.js) reads index.css
// as text; this checks that the browser actually resolves what it declares —
// both themes, every token — and that the global focus ring is painted from
// the focus-ring token. The ring is deliberately checked here rather than in
// the screenshot baselines: nothing holds focus in a screenshot, so its colour
// is never captured there.

import { test, expect } from '@playwright/test';
import {
  RAW_PREFIX,
  hexToRgb,
  htmlThemeClass,
  pinTheme,
  resolvedTokens,
  tokenNames,
} from './designTokens.js';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';

/** Load the app with the theme pinned through useTheme's localStorage key. */
async function openInTheme(page, theme) {
  await pinTheme(page, theme);
  await page.goto(`${BASE}/#dashboard`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));
}

for (const theme of /** @type {const} */ (['light', 'dark'])) {
  test(`every design token resolves in the ${theme} theme`, async ({ page }) => {
    await openInTheme(page, theme);

    const names = tokenNames();
    expect(names.length, 'index.css must declare design tokens').toBeGreaterThan(0);

    const resolved = await page.evaluate((args) => {
      const style = getComputedStyle(document.documentElement);
      return Object.fromEntries(
        args.names.map(n => [n, style.getPropertyValue(args.prefix + n).trim()]),
      );
    }, { names, prefix: RAW_PREFIX });

    const expected = resolvedTokens(theme);
    for (const name of names) {
      // Compared as rgb(): a token that derives from another (light focus-ring
      // → primary) is substituted by the browser, so the literal colour is
      // what comes back — never an unresolved `var(…)`.
      expect(resolved[name], `${theme} ${RAW_PREFIX}${name} must resolve in the browser`).not.toBe('');
      expect(hexToRgb(resolved[name]), `${theme} ${RAW_PREFIX}${name}`).toBe(hexToRgb(expected[name]));
    }
  });

  test(`the focus ring uses the focus-ring token in the ${theme} theme`, async ({ page }) => {
    await openInTheme(page, theme);

    // Keyboard focus, not element.focus(): :focus-visible is what carries the
    // ring, and only a real Tab reliably matches it. The first stop is the
    // skip-to-content link (App.jsx), which sets no outline of its own.
    await page.keyboard.press('Tab');

    const outline = await page.evaluate(() => {
      const el = document.activeElement;
      const style = el ? getComputedStyle(el) : null;
      return {
        tag: el?.tagName ?? null,
        color: style?.outlineColor ?? null,
        width: style?.outlineWidth ?? null,
      };
    });

    expect(outline.tag, 'Tab should move focus into the page').not.toBeNull();
    expect(outline.width, 'the global focus ring is 2px').toBe('2px');
    expect(outline.color, `${theme} focus ring`).toBe(hexToRgb(resolvedTokens(theme)['focus-ring']));
  });
}

test('the light focus ring tracks the primary token', async ({ page }) => {
  // The approval condition on PD-2: light `--ia-focus-ring` references
  // `--ia-primary` rather than repeating its hex, so recolouring the primary
  // moves the ring too. Proven against the live cascade, not just the source.
  await openInTheme(page, 'light');
  const [ring, primary] = await page.evaluate((prefix) => {
    const style = getComputedStyle(document.documentElement);
    return [style.getPropertyValue(`${prefix}focus-ring`).trim(), style.getPropertyValue(`${prefix}primary`).trim()];
  }, RAW_PREFIX);
  expect(hexToRgb(ring)).toBe(hexToRgb(primary));
});
