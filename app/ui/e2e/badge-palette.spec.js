// @ts-check
//
// The badge maps on the categorical palette, proven in the running app (#1904).
//
// `utils/tierStyles.js`, `contextStyles.js`, `accessPackageStyles.js` and
// `pillStyles.js` name palette entries declared in src/index.css instead of
// Tailwind palette tiers. The Vitest guard
// (src/__tests__/badgePalette.guard.test.js) reads both sides as text; what only
// a browser can show is that Tailwind actually GENERATED those utilities and
// that the badge takes its colour from the token — a class Tailwind never
// generated leaves an unpainted badge on screen and a green unit test behind.
//
// Each test therefore does two things with one badge: it checks the painted
// colour against the token the class names, and then changes that token at
// runtime and watches the badge follow. The second half is the acceptance
// criterion itself — "change status and badge colours through tokens".

import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { htmlThemeClass, pinTheme } from './designTokens.js';

/** A command's stdout, with a non-zero exit (grep's "no match") treated as empty. */
const run = (cmd, args) => {
  try { return execFileSync(cmd, args, { encoding: 'utf8' }); } catch { return ''; }
};

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';

/** Utilities a badge map paints with, mapped to the CSS property they set. */
const PROPERTY = { bg: 'background-color', text: 'color', border: 'border-top-color' };

/**
 * The categorical-palette colours one class string names, per theme half:
 * `bg-target-system-soft dark:bg-target-system-soft-dark/30` →
 * `{ light: [{ property, token, alpha }], dark: [...] }`. The palette families
 * are the ones index.css declares; anything else in the string (layout, a theme
 * token like `text-on-accent`) is not this spec's subject.
 */
export function paletteColoursOf(className) {
  const families = /^(tier|variant|target|category|kind|edited|policy|review|pill)-/;
  const out = { light: [], dark: [] };
  for (const cls of String(className).split(/\s+/).filter(Boolean)) {
    const m = /^(dark:)?(bg|text|border)-([a-z0-9-]+?)(?:\/(\d{1,3}))?$/.exec(cls);
    if (!m || !families.test(m[3])) continue;
    out[m[1] ? 'dark' : 'light'].push({
      property: PROPERTY[m[2]],
      token: `--color-${m[3]}`,
      alpha: m[4] ? Number(m[4]) : null,
    });
  }
  return out;
}

/** What `var(--token)` (optionally at `alpha`%) resolves to in the live document. */
const resolveToken = (page, token, alpha) => page.evaluate(({ token, alpha }) => {
  const probe = document.createElement('span');
  // The exact expression Tailwind compiles an opacity modifier to.
  probe.style.color = alpha == null
    ? `var(${token})`
    : `color-mix(in oklab, var(${token}) ${alpha}%, transparent)`;
  document.body.appendChild(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}, { token, alpha });

const cssValue = (locator, property) =>
  locator.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property);

/** Open a page with the theme pinned before the app boots. */
async function open(page, hash, theme) {
  await pinTheme(page, theme);
  await page.goto(`${BASE}/${hash}`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));
}

/**
 * The first element on the page painted by one of the given palette families,
 * with the colours its class string names for `theme`.
 */
async function firstBadge(page, families, theme) {
  const selector = families.map(f => `[class*="bg-${f}-"]`).join(', ');
  const badge = page.locator(selector).first();
  await expect(badge, `no ${families.join('/')} badge on this page`).toBeVisible({ timeout: 30000 });
  const colours = paletteColoursOf(await badge.getAttribute('class'));
  expect(colours[theme].length, `the badge names no ${theme} palette colour`).toBeGreaterThan(0);
  return { badge, colours: colours[theme] };
}

test.describe('Badge colours come from the categorical palette (#1904)', () => {
  test.setTimeout(120000);

  for (const theme of /** @type {const} */ (['light', 'dark'])) {
    test(`a context badge is painted by its palette tokens in the ${theme} theme`, async ({ page }) => {
      await open(page, '#contexts', theme);
      const { badge, colours } = await firstBadge(page, ['target', 'category', 'variant', 'kind'], theme);

      for (const { property, token, alpha } of colours) {
        expect(await cssValue(badge, property), `${theme} ${property} from ${token}`)
          .toBe(await resolveToken(page, token, alpha));
      }
    });
  }

  test('recolouring a palette token repaints the badge that uses it', async ({ page }) => {
    await open(page, '#contexts', 'light');
    const { badge, colours } = await firstBadge(page, ['target', 'category', 'variant', 'kind'], 'light');
    const fill = colours.find(c => c.property === 'background-color');
    expect(fill, 'the badge must paint a fill from the palette').toBeTruthy();

    const before = await cssValue(badge, 'background-color');
    await page.evaluate(
      ({ token }) => document.documentElement.style.setProperty(token, 'rgb(1, 2, 3)'),
      { token: fill.token },
    );
    // One token moved, the badge moved with it — nothing in the component had
    // to be touched, which is what "change badge colours through tokens" means.
    expect(await cssValue(badge, 'background-color')).toBe('rgb(1, 2, 3)');
    expect(before).not.toBe('rgb(1, 2, 3)');
  });

  test('a risk-tier badge is painted by its tier tokens', async ({ page }) => {
    await open(page, '#risk-scores', 'light');

    // A deployment without identity risk scores shows the empty state and no
    // tier badge at all; the colours are then proven by the context badges
    // above and by src/utils/tierStyles.test.js.
    const anyTier = page.locator('[class*="bg-tier-"]').first();
    if (!(await anyTier.isVisible().catch(() => false))) {
      test.skip(true, 'this deployment has no risk scores, so no tier badge is rendered');
    }

    const { badge, colours } = await firstBadge(page, ['tier'], 'light');
    for (const { property, token, alpha } of colours) {
      expect(await cssValue(badge, property), `${property} from ${token}`)
        .toBe(await resolveToken(page, token, alpha));
    }
  });

  test('the ModalPrimitives shim is gone from the tree the app was built from', async ({ page }) => {
    // Checked against the deployed checkout, the way palette-enforcement.spec.js
    // checks the raw-palette gate: the file is deleted and nothing imports it.
    // A stale importer would not fail a unit test — it would fail the build, so
    // the running app below is the other half of the proof.
    const uiSrc = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
    expect(existsSync(join(uiSrc, 'components', 'contexts', 'ModalPrimitives.jsx'))).toBe(false);
    expect(existsSync(join(uiSrc, 'components', 'SortableHeader.jsx'))).toBe(false);

    // Imports, not mentions: the components that moved out of the shim still
    // say where they came from in a comment, which is provenance, not a
    // dependency.
    const importers = run('grep', ['-rlE', "from '[^']*(ModalPrimitives|components/SortableHeader)'", uiSrc]);
    expect(importers.trim(), 'no file under app/ui/src may still import the deleted shims').toBe('');

    // CrawlersPage was one of its two last importers (DialogProvider, driven by
    // the dialogs in the other specs, was the other). Its Modal and the page
    // around it now come from components/ui/ — so the page has to still render.
    await open(page, '#admin?sub=crawlers', 'light');
    await expect(page.getByRole('heading', { name: 'Crawlers', level: 1 })).toBeVisible({ timeout: 30000 });
  });
});
