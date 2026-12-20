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
 * The categorical-palette colours one class string names:
 * `bg-target-principal-soft text-target-principal-ink` →
 * `[{ property, name, alpha }, …]`. The palette tokens are theme-aware (one
 * class covers both themes), so there is no light/dark split; the palette
 * families are the ones index.css declares, and anything else in the string
 * (layout, a theme token like `text-on-accent`) is not this spec's subject.
 */
export function paletteColoursOf(className) {
  const families = /^(tier|variant|target|category|kind|edited|policy|review|pill)-/;
  const out = [];
  for (const cls of String(className).split(/\s+/).filter(Boolean)) {
    const m = /^(bg|text|border)-([a-z0-9-]+?)(?:\/(\d{1,3}))?$/.exec(cls);
    if (!m || !families.test(m[2])) continue;
    out.push({ property: PROPERTY[m[1]], name: m[2], alpha: m[3] ? Number(m[3]) : null });
  }
  return out;
}

/**
 * The CSS variable a palette class actually reads in the live document: a
 * theme-aware entry is `--cat-<name>` (re-pointed under .dark, and inlined by
 * `@theme inline`), a constant mark is Tailwind's `--color-<name>`.
 */
const tokenVar = (page, name) => page.evaluate((name) => (
  getComputedStyle(document.documentElement).getPropertyValue(`--cat-${name}`).trim()
    ? `--cat-${name}` : `--color-${name}`
), name);

/** What `var(--token)` (optionally at `alpha`%) resolves to in the live document. */
const resolveToken = (page, name, alpha) => tokenVar(page, name).then(token => page.evaluate(({ token, alpha }) => {
  const probe = document.createElement('span');
  // The exact expression Tailwind compiles an opacity modifier to.
  probe.style.color = alpha == null
    ? `var(${token})`
    : `color-mix(in oklab, var(${token}) ${alpha}%, transparent)`;
  document.body.appendChild(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}, { token, alpha }));

const cssValue = (locator, property) =>
  locator.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property);

/** Open a page with the theme pinned before the app boots. */
async function open(page, hash, theme) {
  await pinTheme(page, theme);
  await page.goto(`${BASE}/${hash}`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));
}

/** The palette families, and the utilities a badge map applies them with. */
const FAMILIES = ['tier', 'variant', 'target', 'category', 'kind', 'edited', 'policy', 'review', 'pill'];
const PALETTE_SELECTOR = FAMILIES
  .flatMap(family => ['bg', 'text', 'border'].map(utility => `[class*="${utility}-${family}-"]`))
  .join(', ');

/**
 * The pages that paint a categorical badge, with what each one draws. Tried in
 * order until one yields a badge, rather than asserting on a single page: which
 * badges a deployment shows depends on its data (a tenant with no risk scores
 * renders no tier badge at all), while "a badge somewhere takes its colour from
 * the token" does not. Naming more than one page is what keeps the spec from
 * being a data check dressed as a wiring check.
 */
const BADGE_PAGES = [
  { hash: '#matrix', what: 'the context chips on a resource row (`target-*`)' },
  { hash: '#contexts', what: 'the member-kind marks in the tree (`kind-*`)' },
  { hash: '#risk-scores', what: 'a risk-tier badge (`tier-*`)' },
];

/** A fill the recolouring test can set to a flat colour and read straight back. */
const isOpaqueFill = (c) => c.property === 'background-color' && c.alpha == null;

/**
 * The first visible element on the page the browser is already on that is
 * painted by `selector` out of the categorical palette, with the colours its
 * class string names — or null when the page has none. (`theme` only labels
 * the search: the same classes paint both themes.)
 *
 * `needsFill` restricts the search to a badge carrying an opaque `bg-` of its
 * own: a `text-`-only mark, or a fill behind an opacity modifier, proves
 * nothing about setting a fill token to a flat colour.
 */
async function badgeOnThisPage(page, selector, theme, { needsFill = false } = {}) {
  // The rows arrive after the page's fetches settle; wait for a first candidate
  // rather than reading an empty list and declaring the page badge-less.
  await page.locator(selector).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

  for (const candidate of await page.locator(selector).all()) {
    if (!(await candidate.isVisible().catch(() => false))) continue;
    const colours = paletteColoursOf(await candidate.getAttribute('class'));
    if (!colours.length) continue;
    if (needsFill && !colours.some(isOpaqueFill)) continue;
    return { badge: candidate, colours };
  }
  return null;
}

/**
 * The first badge across `BADGE_PAGES`. Leaves the browser on whichever page it
 * was found, so the caller can go on measuring and recolouring it.
 */
async function firstBadge(page, theme, options = {}) {
  for (const { hash } of BADGE_PAGES) {
    await open(page, hash, theme);
    const found = await badgeOnThisPage(page, PALETTE_SELECTOR, theme, options);
    if (found) return found;
  }
  throw new Error(
    `no ${theme}-theme palette badge${options.needsFill ? ' with an opaque fill' : ''} on any of: `
    + BADGE_PAGES.map(p => `${p.hash} — ${p.what}`).join('; '),
  );
}

test.describe('Badge colours come from the categorical palette (#1904)', () => {
  test.setTimeout(120000);

  for (const theme of /** @type {const} */ (['light', 'dark'])) {
    test(`a categorical badge is painted by its palette tokens in the ${theme} theme`, async ({ page }) => {
      const { badge, colours } = await firstBadge(page, theme);

      for (const { property, name, alpha } of colours) {
        expect(await cssValue(badge, property), `${theme} ${property} from ${name}`)
          .toBe(await resolveToken(page, name, alpha));
      }
    });
  }

  test('recolouring a palette token repaints the badge that uses it', async ({ page }) => {
    const { badge, colours } = await firstBadge(page, 'light', { needsFill: true });
    const fill = colours.find(isOpaqueFill);
    expect(fill, 'the badge must paint a fill from the palette').toBeTruthy();

    const before = await cssValue(badge, 'background-color');
    const token = await tokenVar(page, fill.name);
    await page.evaluate(
      ({ token }) => document.documentElement.style.setProperty(token, 'rgb(1, 2, 3)'),
      { token },
    );
    // One token moved, the badge moved with it — nothing in the component had
    // to be touched, which is what "change badge colours through tokens" means.
    expect(await cssValue(badge, 'background-color')).toBe('rgb(1, 2, 3)');
    expect(before).not.toBe('rgb(1, 2, 3)');
  });

  test('a risk-tier badge is painted by its tier tokens', async ({ page }) => {
    await open(page, '#risk-scores', 'light');
    const found = await badgeOnThisPage(page, '[class*="bg-tier-"], [class*="text-tier-"]', 'light');

    // A deployment without identity risk scores shows the empty state and no
    // tier badge at all; the colours are then proven by the badges above and by
    // src/utils/tierStyles.test.js.
    if (!found) test.skip(true, 'this deployment has no risk scores, so no tier badge is rendered');

    for (const { property, name, alpha } of found.colours) {
      expect(await cssValue(found.badge, property), `${property} from ${name}`)
        .toBe(await resolveToken(page, name, alpha));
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
