// @ts-check
// The standing proof that a style change is one file (#1906, epic #1882).
//
// For each pinned D9 screen, in light and dark, it flips ONE design token at a
// time — primary colour, dark surface, base font size — on the live app and
// asserts the computed style of the token-bearing elements follows. An element
// painted from a hard-coded value keeps its old style and fails here, which is
// the whole point: the proof fails exactly when a style stops being one edit.
//
// The fourth criterion is the table header: every header on a D9 screen must be
// rendered by components/ui/TableHeader.jsx (it marks what it renders) and must
// compute to the same style as every other one — so editing that single file
// changes them all.
//
// Isolation (AC5): each test gets its own browser context from the `page`
// fixture and flips exactly one token, so no assertion can ride on another
// test's flip. `token flips do not survive a reload` asserts that directly.
//
// Which screen is checked for what — and which is exempt, with its reason —
// lives in tokenProof.screens.js, never here. See
// docs/architecture/design-tokens.md → "The proof".

import { test, expect } from '@playwright/test';
import {
  TOKEN_SOURCE_VARS,
  SENTINELS,
  TABLE_HEADER_MARKER,
  TABLE_HEADER_STYLE_PROPS,
  SURFACE_SELECTOR,
  TOKEN_PROOF_SCREENS,
  D9_SCREEN_KEYS,
} from './tokenProof.screens.js';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';

/** [title suffix, dark?] — every criterion is proven in both themes. */
const THEMES = [['light', false], ['dark', true]];

/**
 * Which source tokens the deployed app actually declares, and whether the shared
 * table header is in use. Both are read from the running app rather than
 * configured, so each criterion arms itself the moment the slice that produces
 * its artifact lands — there is no switch to remember to flip.
 */
let support = { primary: false, surface: false, fontSizeBase: false, tableHeader: false };
/** The style TableHeader gives a header cell, read from the Users list. */
let referenceHeaderStyle = null;

const notDeclared = (token) =>
  `the ${TOKEN_SOURCE_VARS[token]} source token is not declared by src/index.css yet (design-tokens slice 1)`;
const noTableHeader =
  `no table header carries ${TABLE_HEADER_MARKER} yet — components/ui/TableHeader.jsx is not in use (design-tokens slice 2)`;

async function openHash(page, hash) {
  await page.goto(`${BASE}/#${hash}`);
  await page.waitForLoadState('networkidle');
}

/** Open a screen: by hash, or by the named step a hash-less D9 surface needs. */
async function openScreen(page, entry) {
  if (entry.hash) {
    await openHash(page, entry.hash);
    return;
  }
  // 'first-user-from-principals' — the detail page is opened from the list, never
  // from a hard-coded demo id (those are not stable constants).
  await openHash(page, 'principals');
  const rows = page.locator('#main-content table tbody a, #main-content table tbody [role="link"], #main-content table tbody button')
    .filter({ hasText: /[A-Za-z]/ });
  await expect(rows.first()).toBeVisible();
  await rows.first().click();
  await page.waitForLoadState('networkidle');
}

/** Persist dark mode before the app boots, so it never renders light first. */
async function requestDarkMode(page) {
  await page.addInitScript(() => { localStorage.setItem('themeMode', 'dark'); });
}

/** Open a screen in the requested theme, asserting the theme really took. */
async function openScreenInTheme(page, entry, dark) {
  if (dark) await requestDarkMode(page);
  await openScreen(page, entry);
  if (dark) await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator(SURFACE_SELECTOR)).toBeVisible();
}

/** Override one source token for this page only. */
const setToken = (page, property, value) =>
  page.evaluate(([prop, val]) => document.documentElement.style.setProperty(prop, val), [property, value]);

const computed = (locator, property) =>
  locator.evaluate((el, prop) => getComputedStyle(el)[prop], property);

/** The app-shell element that paints the page surface: <main>'s parent. */
const surfaceOf = (page) => page.locator(SURFACE_SELECTOR).locator('xpath=..');

/** Make a primary button that only exists in a transient state appear. */
async function revealPrimaryButton(page, step) {
  if (step === 'select-first-row') {
    await page.locator('#main-content table tbody input[type="checkbox"]').first().check();
  }
}

async function primaryButtonOf(page, entry) {
  if (entry.primaryButton.reveal) await revealPrimaryButton(page, entry.primaryButton.reveal);
  const button = page.getByRole('button', { name: entry.primaryButton.name }).first();
  await expect(button).toBeVisible();
  return button;
}

/** The header-cell style properties a single renderer has to keep identical. */
const headerStyleOf = (locator) =>
  locator.evaluate((el, props) => {
    const style = getComputedStyle(el);
    return Object.fromEntries(props.map(prop => [prop, style[prop]]));
  }, TABLE_HEADER_STYLE_PROPS);

test.describe('Design tokens: a style change is one file', () => {
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    try {
      await openHash(page, 'principals');
      support = {
        ...await page.evaluate((vars) => {
          const style = getComputedStyle(document.documentElement);
          return Object.fromEntries(
            Object.entries(vars).map(([name, prop]) => [name, style.getPropertyValue(prop).trim() !== '']),
          );
        }, TOKEN_SOURCE_VARS),
        tableHeader: false,
      };
      const headers = page.locator(`#main-content table thead [${TABLE_HEADER_MARKER}]`);
      support.tableHeader = await headers.count() > 0;
      if (support.tableHeader) referenceHeaderStyle = await headerStyleOf(headers.first());
    } finally {
      await page.close();
    }
  });

  // ── AC1: primary colour ─────────────────────────────────────────────────────
  for (const key of D9_SCREEN_KEYS) {
    const entry = TOKEN_PROOF_SCREENS[key];
    if (entry.primaryButton.exempt) {
      test.skip(`primary colour — ${entry.label} (exempt: ${entry.primaryButton.exempt})`, () => {});
      continue;
    }
    for (const [theme, dark] of THEMES) {
      test(`primary colour — ${entry.label} (${theme})`, async ({ page }) => {
        test.skip(!support.primary, notDeclared('primary'));
        await openScreenInTheme(page, entry, dark);
        const button = await primaryButtonOf(page, entry);
        expect(await computed(button, 'backgroundColor')).not.toBe(SENTINELS.primaryComputed);
        await setToken(page, TOKEN_SOURCE_VARS.primary, SENTINELS.primaryInput);
        await expect.poll(() => computed(button, 'backgroundColor')).toBe(SENTINELS.primaryComputed);
      });
    }
  }

  // ── AC2: dark surface ───────────────────────────────────────────────────────
  for (const key of D9_SCREEN_KEYS) {
    const entry = TOKEN_PROOF_SCREENS[key];
    test(`dark surface — ${entry.label}`, async ({ page }) => {
      test.skip(!support.surface, notDeclared('surface'));
      await openScreenInTheme(page, entry, true);
      const surface = surfaceOf(page);
      expect(await computed(surface, 'backgroundColor')).not.toBe(SENTINELS.surfaceComputed);
      await setToken(page, TOKEN_SOURCE_VARS.surface, SENTINELS.surfaceInput);
      await expect.poll(() => computed(surface, 'backgroundColor')).toBe(SENTINELS.surfaceComputed);
    });
  }

  // ── AC3: base font size ─────────────────────────────────────────────────────
  // Body text is sized in rem off the base token, so the assertion is the RATIO:
  // text at 0.875rem must land on 0.875 × 17.5px. Text pinned in px keeps its old
  // size and fails — which is the regression this criterion is here to catch.
  for (const key of D9_SCREEN_KEYS) {
    const entry = TOKEN_PROOF_SCREENS[key];
    for (const [theme, dark] of THEMES) {
      test(`base font size — ${entry.label} (${theme})`, async ({ page }) => {
        test.skip(!support.fontSizeBase, notDeclared('fontSizeBase'));
        await openScreenInTheme(page, entry, dark);
        const text = page.locator(entry.bodyText).first();
        await expect(text).toBeVisible();
        const before = await text.evaluate(el => ({
          px: parseFloat(getComputedStyle(el).fontSize),
          rootPx: parseFloat(getComputedStyle(document.documentElement).fontSize),
        }));
        await setToken(page, TOKEN_SOURCE_VARS.fontSizeBase, SENTINELS.fontSizeInput);
        await expect
          .poll(() => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)))
          .toBeCloseTo(SENTINELS.fontSizePx, 1);
        const after = await text.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
        expect(after, `${entry.label} body text did not follow ${TOKEN_SOURCE_VARS.fontSizeBase}`)
          .not.toBeCloseTo(before.px, 1);
        expect(after).toBeCloseTo((before.px / before.rootPx) * SENTINELS.fontSizePx, 1);
      });
    }
  }

  // ── AC4: one table-header renderer ──────────────────────────────────────────
  for (const key of D9_SCREEN_KEYS) {
    const entry = TOKEN_PROOF_SCREENS[key];
    if (entry.table.exempt) {
      test.skip(`table header — ${entry.label} (exempt: ${entry.table.exempt})`, () => {});
      continue;
    }
    test(`table header — ${entry.label}`, async ({ page }) => {
      test.skip(!support.tableHeader, noTableHeader);
      await openScreenInTheme(page, entry, false);
      const tables = page.locator(entry.table.selector);
      const tableCount = await tables.count();
      if (tableCount === 0 && entry.table.optional) {
        test.skip(true, `${entry.label} shows no table on the demo dataset`);
      }
      expect(tableCount, `${entry.label} should render a table`).toBeGreaterThan(0);
      const headerCells = tables.first().locator('thead th');
      const cellCount = await headerCells.count();
      expect(cellCount, `${entry.label} table should have header cells`).toBeGreaterThan(0);
      for (let i = 0; i < cellCount; i++) {
        const cell = headerCells.nth(i);
        await expect(cell, `header cell ${i} on ${entry.label} is not rendered by TableHeader`)
          .toHaveAttribute(TABLE_HEADER_MARKER, /.*/);
        expect(await headerStyleOf(cell), `header cell ${i} on ${entry.label} does not match the style TableHeader defines`)
          .toEqual(referenceHeaderStyle);
      }
    });
  }

  // ── AC5: flips are isolated ─────────────────────────────────────────────────
  test('token flips do not survive a reload', async ({ page }) => {
    test.skip(!support.primary, notDeclared('primary'));
    const entry = TOKEN_PROOF_SCREENS['crawlers'];
    await openScreenInTheme(page, entry, false);
    const button = await primaryButtonOf(page, entry);
    const original = await computed(button, 'backgroundColor');
    await setToken(page, TOKEN_SOURCE_VARS.primary, SENTINELS.primaryInput);
    await expect.poll(() => computed(button, 'backgroundColor')).toBe(SENTINELS.primaryComputed);
    await page.reload();
    await page.waitForLoadState('networkidle');
    const reloaded = await primaryButtonOf(page, entry);
    expect(await computed(reloaded, 'backgroundColor')).toBe(original);
  });
});
