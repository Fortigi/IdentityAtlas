// @ts-check
//
// The painted-in-code palette, proven in the running app (#1905).
//
// The colours a component sets as a VALUE — an SVG `stroke=` / `stopColor=`
// attribute, a `style={{ … }}` colour, a chart series — are declared in
// src/index.css as `--viz-*` and read back through utils/themeTokens.js,
// because a presentation attribute does not resolve `var()`.
//
// The Vitest guard (src/__tests__/themeTokens.guard.test.js) holds the
// committed fallback map against index.css as text, and reads it the way jsdom
// does. Only a browser can show the two things that actually matter:
//
//   • the read works against the real cascade — the dashboard's brain graph is
//     painted with the token's value, not with `undefined` or a stale fallback;
//   • flipping the theme repaints it on the same commit as the class, which is
//     the issue's "charts flash the wrong theme on toggle" reject criterion.
//
// Dashboard, because every migrated mechanism meets there: attributes inside
// `<defs>` (the node gradients), a `style={{ background }}` holding a whole
// gradient, and a chart series on the Trends tab.

import { test, expect } from '@playwright/test';
import {
  hexToRgb, htmlThemeClass, normalizeColours, paintedTokens, pinTheme, VIZ_PREFIX,
} from './designTokens.js';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';

/** The live value of one custom property on `<html>`. */
const liveToken = (page, name) => page.evaluate(
  (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

/** The `stop-color` attributes of one gradient's stops, in document order. */
const gradientStops = (page, id) => page.evaluate((id) => (
  [...document.querySelectorAll(`#${id} stop`)].map(s => s.getAttribute('stop-color'))
), id);

/** Load the app with the theme pinned through useTheme's localStorage key. */
async function openDashboard(page, theme) {
  await pinTheme(page, theme);
  await page.goto(`${BASE}/#dashboard`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));
  await expect(page.locator('#node-gradient stop').first()).toBeAttached();
}

for (const theme of /** @type {const} */ (['light', 'dark'])) {
  test(`every painted-in-code token resolves in the ${theme} theme`, async ({ page }) => {
    await openDashboard(page, theme);

    const expected = paintedTokens(theme);
    const names = Object.keys(expected).filter(n => n.startsWith(VIZ_PREFIX));
    expect(names.length, 'index.css must declare the --viz-* palette').toBeGreaterThan(80);

    const resolved = await page.evaluate((names) => {
      const style = getComputedStyle(document.documentElement);
      return Object.fromEntries(names.map(n => [n, style.getPropertyValue(n).trim()]));
    }, names);

    const wrong = names
      .filter(name => normalizeColours(resolved[name]) !== normalizeColours(expected[name]))
      .map(name => `${name}: browser has "${resolved[name]}", index.css declares "${expected[name]}"`);
    expect(wrong, `${theme}: a token the browser cannot resolve is a view painted with nothing`)
      .toEqual([]);
  });

  test(`the brain graph is painted from the tokens in the ${theme} theme`, async ({ page }) => {
    await openDashboard(page, theme);
    const expected = paintedTokens(theme);

    // The node body — the same colour in both themes, so this half proves the
    // read happened at all rather than that the theme was picked.
    expect(await gradientStops(page, 'node-gradient')).toEqual([
      expected['--viz-brain-node-from'],
      expected['--viz-brain-node-mid'],
      expected['--viz-brain-node-to'],
    ]);

    // The empty-node body, which DOES switch — the light pair would be plainly
    // wrong in dark mode, so this is the discriminating half.
    expect(await gradientStops(page, 'node-gradient-dim')).toEqual([
      expected['--viz-brain-node-dim-from'],
      expected['--viz-brain-node-dim-to'],
    ]);

    // One token carrying a whole `background`: a gradient in light mode, a flat
    // panel in dark. Checked through the computed style, so an unresolved
    // `var()` or a dropped value shows up as neither.
    const backdrop = await page.locator('#node-gradient').evaluate((el) => {
      const panel = el.closest('svg')?.parentElement;
      const style = getComputedStyle(/** @type {Element} */ (panel));
      return { image: style.backgroundImage, color: style.backgroundColor };
    });
    if (theme === 'light') {
      expect(backdrop.image, 'the light backdrop is the lime gradient').toContain('gradient');
    } else {
      expect(backdrop.image).toBe('none');
      expect(backdrop.color, 'the dark backdrop is the flat dark panel')
        .toBe(hexToRgb(expected['--viz-brain-backdrop']));
    }
  });
}

// The series token each chart of the Trends tab is handed, in the order
// DashboardTrendsTab lays them out. Asserting the whole ordered list (rather
// than "the headline is green somewhere") is what catches two charts having
// swapped palettes, or one falling back to the generic chart-line token.
const CHART_SERIES = [
  '--viz-series-governed-share',   // headline — % governed
  '--viz-series-principals',
  '--viz-series-resources',
  '--viz-series-assignments',
  '--viz-series-governed-count',   // governed, raw count
];

/**
 * The colour each chart draws its series with, in document order: the line's
 * stroke, or — for a one-point series — the lone dot's fill. Both are the
 * `color` prop, so either proves which token the chart was handed, and a
 * deployment whose snapshot history starts today has exactly one point.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string[]>}
 */
const seriesColours = (page) => page.evaluate(() => (
  [...document.querySelectorAll('svg[role="img"]')]
    .map((svg) => {
      // The axis and grid lines are token-painted too, so match on the series
      // stroke width (2) that only the line path carries.
      const line = svg.querySelector('path[stroke][stroke-width="2"]');
      return line ? line.getAttribute('stroke') : svg.querySelector('circle')?.getAttribute('fill');
    })
    .filter((c) => typeof c === 'string')
));

test('the trend charts draw their series from the shared series palette', async ({ page }) => {
  await openDashboard(page, 'light');
  await page.getByRole('tab', { name: 'Trends', exact: true }).click();
  await expect(page.getByText(/Governed assignments — % of total/i)).toBeVisible({ timeout: 10000 });

  const token = await liveToken(page, '--viz-series-governed-share');
  expect(token, 'the series token must resolve').not.toBe('');

  const light = paintedTokens('light');
  const expected = CHART_SERIES.map(name => normalizeColours(light[name]));
  // Polled: the five charts only carry a mark once the snapshot fetch resolves.
  await expect.poll(
    async () => (await seriesColours(page)).map(normalizeColours),
    { message: 'each trend chart draws its series with its own palette token', timeout: 10000 },
  ).toEqual(expected);
});

test('flipping the theme repaints the graph with no frame of the old colours', async ({ page }) => {
  await openDashboard(page, 'light');
  const light = paintedTokens('light');
  const dark = paintedTokens('dark');
  const lightPair = [light['--viz-brain-node-dim-from'], light['--viz-brain-node-dim-to']];
  const darkPair = [dark['--viz-brain-node-dim-from'], dark['--viz-brain-node-dim-to']];
  expect(lightPair, 'the two steps must differ or this proves nothing').not.toEqual(darkPair);

  expect(await gradientStops(page, 'node-gradient-dim')).toEqual(lightPair);

  // The real control, not localStorage: Settings → Theme → Dark.
  await page.getByTitle('Settings').click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();

  // The class and the paint land together. `toHaveClass` already waits, and
  // the stops are read AFTER it — so a palette re-read that happened a frame
  // late (a plain useEffect instead of a layout effect) would still be showing
  // the light pair here.
  await expect(page.locator('html')).toHaveClass(htmlThemeClass('dark'));
  expect(await gradientStops(page, 'node-gradient-dim')).toEqual(darkPair);

  // And back, so the toggle is not one-way.
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(htmlThemeClass('light'));
  expect(await gradientStops(page, 'node-gradient-dim')).toEqual(lightPair);
});
