// @ts-check
//
// Reports and Ask, painted from the design tokens (#1900).
//
// Slice 4e moved `components/reports/**` (including `ask/`) and `ReportsPage`
// onto `components/ui/` and the tokens in `src/index.css`. The screenshot
// baselines prove nothing MOVED; this spec proves the colours and the controls
// now come from where they are supposed to come from — which a screenshot
// cannot distinguish from a hand-written class that happens to resolve to the
// same pixel, and which a mount test cannot show at all (jsdom computes no
// Tailwind).
//
// Every expected colour is derived from `index.css` through `designTokens.js`,
// so recolouring a token moves this spec with it rather than failing it. What
// only a running stack can show:
//
//   • the rendered element really resolves to the token's value, in BOTH
//     themes, from one class with no `dark:` counterpart;
//   • the page's actions are `components/ui/Button`s at one shared size step —
//     "New report" on the list and "Refresh" on a report tab were two separate
//     hand-written strings, and now share a box;
//   • the download split button is still ONE control: its two halves meet on
//     squared corners, which is the only part of the migration that depends on
//     a utility overriding the size's own corner;
//   • the report builder is built from the shared Card / Badge / Button, with
//     the remove mark in the muted-until-hovered recipe.
//
// Report-agnostic like the feature itself: which report is opened is read from
// GET /api/reports, never named here.

import { test, expect } from '@playwright/test';
import { hexToRgb, htmlThemeClass, pinTheme, resolvedTokens } from './designTokens.js';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';
const API = `${BASE}/api`;

/** One computed property of the first element matching `locator`. */
const computed = (locator, property) =>
  locator.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property);

/** The box a button draws: the size step, shared by every control at that step. */
const boxOf = (locator) => locator.evaluate((el) => {
  const s = getComputedStyle(el);
  return { padding: `${s.paddingTop} ${s.paddingRight}`, size: s.fontSize };
});

/** Open the Reports list with the theme pinned, and wait for its heading. */
async function openReports(page, theme = 'light') {
  await pinTheme(page, theme);
  await page.goto(`${BASE}/#reports`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));
  // Level-scoped: an unscoped 'Reports' also matches the section headings.
  await expect(page.getByRole('heading', { name: 'Reports', level: 2 })).toBeVisible({ timeout: 60000 });
}

/**
 * A report this deployment serves that actually returns rows, so the table
 * assertions have something to measure. Null when every report is empty.
 */
async function reportWithRows() {
  const res = await fetch(`${API}/reports`);
  expect(res.ok, 'GET /api/reports should succeed').toBe(true);
  const { data } = await res.json();
  for (const report of data) {
    const rows = await fetch(`${API}/reports/${encodeURIComponent(report.name)}/rows`);
    if (!rows.ok) continue;
    const body = await rows.json();
    if (body.total > 0 && body.form === 'list') return body;
  }
  return null;
}

for (const theme of /** @type {const} */ (['light', 'dark'])) {
  test(`the Reports list paints its headings and report cards from the tokens in ${theme}`, async ({ page }) => {
    await openReports(page, theme);
    const tokens = resolvedTokens(theme);

    // The page title is `text`, the line under it `text-muted` — one class
    // each, no `dark:` counterpart anywhere in the file.
    const title = page.getByRole('heading', { name: 'Reports', level: 2 });
    expect(await computed(title, 'color')).toBe(hexToRgb(tokens.text));
    expect(await computed(page.getByText(/Open a report to run it/), 'color'))
      .toBe(hexToRgb(tokens['text-muted']));

    // Each report is a card on `surface` inside `border`, with its name in the
    // interactive colour — it is a link to the report's own tab.
    const card = page.locator('a[href^="#report:"]').first();
    await expect(card).toBeVisible();
    expect(await computed(card, 'background-color')).toBe(hexToRgb(tokens.surface));
    expect(await computed(card, 'border-top-color')).toBe(hexToRgb(tokens.border));
    expect(await computed(card.getByRole('heading'), 'color')).toBe(hexToRgb(tokens.info));
  });

  test(`a report tab paints its table and its heading from the tokens in ${theme}`, async ({ page }) => {
    const report = await reportWithRows();
    test.skip(!report, 'no report in this dataset returns rows');

    await pinTheme(page, theme);
    await page.goto(`${BASE}/#report:${encodeURIComponent(report.name)}`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));
    await expect(page.getByRole('heading', { name: report.displayName, level: 2 }))
      .toBeVisible({ timeout: 60000 });
    const tokens = resolvedTokens(theme);

    const heading = page.getByRole('heading', { name: report.displayName, level: 2 });
    expect(await computed(heading, 'color')).toBe(hexToRgb(tokens.text));
    // "N rows · generated …" is secondary text. Scoped to the heading block, so
    // the row count is not confused with a value in the table below it.
    const meta = heading.locator('xpath=..').getByText(new RegExp(`^(First )?${report.total} rows?`));
    expect(await computed(meta, 'color')).toBe(hexToRgb(tokens['text-muted']));

    // The table sits on `surface` inside `border`, with a `surface-raised`
    // header row — the same recipe the entity lists use since slice 4d.
    const panel = page.locator('div.overflow-x-auto').filter({ has: page.locator('table') }).first();
    expect(await computed(panel, 'background-color')).toBe(hexToRgb(tokens.surface));
    expect(await computed(panel, 'border-top-color')).toBe(hexToRgb(tokens.border));
    await expect
      .poll(() => computed(page.locator('table thead tr').first(), 'background-color'))
      .toBe(hexToRgb(tokens['surface-raised']));
  });
}

test('the list and a report tab share one button box, and the download stays one control', async ({ page }) => {
  const report = await reportWithRows();
  test.skip(!report, 'no report in this dataset returns rows');
  const tokens = resolvedTokens('light');

  await openReports(page);
  const newReport = page.getByRole('button', { name: 'New report' });
  test.skip(!(await newReport.isVisible()), 'custom reports are switched off in this deployment');
  const listBox = await boxOf(newReport);

  await page.goto(`${BASE}/#report:${encodeURIComponent(report.name)}`);
  await expect(page.getByRole('heading', { name: report.displayName, level: 2 }))
    .toBeVisible({ timeout: 60000 });

  // One box for both: "New report" and "Refresh" were two hand-written class
  // strings at the same geometry, and are now one size step of one Button.
  const refresh = page.getByRole('button', { name: 'Refresh' });
  expect(await boxOf(refresh)).toEqual(listBox);
  expect(await computed(refresh, 'background-color')).toBe(hexToRgb(tokens['surface-raised']));

  // The download is the page's primary action, and its menu half is the same
  // fill — one control with a seam, not two buttons that happen to touch.
  const download = page.getByRole('button', { name: /^Download / }).first();
  const more = page.getByRole('button', { name: 'Other download formats' });
  await expect(download).toBeVisible();
  expect(await computed(download, 'background-color')).toBe(hexToRgb(tokens.primary));
  expect(await computed(more, 'background-color')).toBe(hexToRgb(tokens.primary));
  // The halves meet on squared corners: the only place in this slice where a
  // class has to beat the size's own `rounded`, so it is asserted rather than
  // assumed.
  expect(await computed(download, 'border-top-right-radius')).toBe('0px');
  expect(await computed(more, 'border-top-left-radius')).toBe('0px');
  expect(await computed(download, 'border-top-left-radius')).not.toBe('0px');

  // The menu it opens is a panel on `surface` inside `border`.
  await more.click();
  const menu = page.getByRole('menu', { name: 'Other download formats' });
  await expect(menu).toBeVisible();
  expect(await computed(menu, 'background-color')).toBe(hexToRgb(tokens.surface));
  expect(await computed(menu, 'border-top-color')).toBe(hexToRgb(tokens.border));
});

test('the report builder is built from the shared Card, Badge and Button', async ({ page }) => {
  await openReports(page);
  const newReport = page.getByRole('button', { name: 'New report' });
  test.skip(!(await newReport.isVisible()), 'custom reports are switched off in this deployment');
  const tokens = resolvedTokens('light');

  await newReport.click();
  await expect(page).toHaveURL(/#report-builder:new-/);
  await expect(page.getByRole('heading', { name: /New report/ })).toBeVisible({ timeout: 60000 });

  // "prototype" beside the heading is the shared Badge in the warning token.
  const badge = page.getByText('prototype', { exact: true });
  expect(await computed(badge, 'color')).toBe(hexToRgb(tokens.warning));

  // The name/description panel is a `Card`: `surface` inside `border`.
  const card = page.getByLabel('Name', { exact: true }).locator('xpath=ancestor::section[1]');
  expect(await computed(card, 'background-color')).toBe(hexToRgb(tokens.surface));
  expect(await computed(card, 'border-top-color')).toBe(hexToRgb(tokens.border));

  // No model server in the CI stack: the assistant says so in secondary text
  // rather than as an error (nothing has gone wrong — the editor below works).
  const unavailable = page.getByText(/report generator is not available/i);
  await expect(unavailable).toBeVisible();
  expect(await computed(unavailable, 'color')).toBe(hexToRgb(tokens['text-muted']));

  // Save is the primary action; Preview beside the definition is the same box.
  const save = page.getByRole('button', { name: 'Save' });
  expect(await computed(save, 'background-color')).toBe(hexToRgb(tokens.primary));
  expect(await boxOf(page.getByRole('button', { name: 'Preview' }))).toEqual(await boxOf(save));

  // A condition's ✕ is the "mark that removes something" recipe: muted at
  // rest, danger only under the pointer — never a red button sitting in a row
  // of fields.
  await page.getByRole('button', { name: '+ condition' }).first().click();
  const remove = page.getByRole('button', { name: 'Remove condition' }).first();
  await expect(remove).toBeVisible();
  expect(await computed(remove, 'color')).toBe(hexToRgb(tokens['text-muted']));
  await remove.hover();
  await expect.poll(() => computed(remove, 'color')).toBe(hexToRgb(tokens.danger));
});
