// @ts-check
//
// "A style change is one file", proven on the running app and kept proven (#1906,
// closing #1882).
//
// `design-tokens.spec.js` already shows that every token RESOLVES in both
// themes. What it cannot show is that the tokens actually REACH the screens: a
// component that hard-codes `bg-blue-600` resolves every token in the document
// and still ignores all of them. This spec answers the other half, per screen:
//
//   AC1  re-point the primary colour      → the primary button follows
//   AC2  re-point the dark page surface   → the surface panel follows
//   AC3  re-point the base type step      → body text follows
//   AC4  every sortable header is drawn by components/ui/TableHeader.jsx, and
//        computes the style that component defines
//   AC5  each flip is applied on its own, in a fresh context, and removed with it
//
// How the flip works (P2, as corrected by the requestor): `@theme inline`
// substitutes a VALUE, so `bg-primary` compiles to `background-color:
// var(--ia-primary)` — the per-theme source property `index.css` declares under
// `:root` / `.dark`, not the `--color-primary` name. Setting that property as
// an inline style on `<html>` outranks both selectors, so one mechanism serves
// light and dark alike. The sentinels cannot occur in the real palette
// (`rgb(1, 2, 3)`, `17.5px`), so a passing assertion cannot be a coincidence.
//
// Which screens are covered, and which element on each, is NOT decided here: it
// is `tokenProof.screens.js`, with `src/__tests__/tokenProof.screens.guard.test.js`
// asserting that every page route is classified. A screen with no element of a
// given kind is reported as exempt, with its reason, instead of failing — the
// issue's own clause.
//
// AC10, the painted-in-code flip, measures the Dashboard's brain graph rather
// than the Matrix membership swatch the amended spec named: the swatch colours
// (utils/colors.js TYPE_COLORS) are theme-constant and resolved from index.css's
// text when the bundle loads, so an index.css edit reaches them but a runtime
// flip cannot. The brain's edges are read from the live cascade through
// useThemeTokens(), which is the path the pre-load injection proves.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { RAW_PREFIX, TYPE_PREFIX, htmlThemeClass, pinTheme } from './designTokens.js';
import { CRITERIA, SCREENS, d9Screens, isExempt, selectorFor } from './tokenProof.screens.js';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';
const THEMES = /** @type {const} */ (['light', 'dark']);

/** A colour no palette step resolves to, so a pass cannot be a coincidence (D7). */
const SENTINEL_COLOUR = 'rgb(1, 2, 3)';
/** A size no step of the type scale declares. */
const SENTINEL_SIZE = '17.5px';

/**
 * The flips, each naming the SOURCE property `index.css` declares per theme.
 * `themes` is which themes the flip is asserted in: the dark surface is a dark
 * step, so it is only meaningful there.
 */
const FLIPS = {
  primary: {
    ac: 'AC1',
    criterion: 'primary',
    property: `${RAW_PREFIX}primary`,
    value: SENTINEL_COLOUR,
    cssProperty: 'background-color',
    expected: SENTINEL_COLOUR,
    themes: THEMES,
  },
  surface: {
    ac: 'AC2',
    criterion: 'surface',
    property: `${RAW_PREFIX}surface`,
    value: SENTINEL_COLOUR,
    cssProperty: 'background-color',
    expected: SENTINEL_COLOUR,
    themes: /** @type {const} */ (['dark']),
  },
  baseType: {
    ac: 'AC3',
    criterion: 'body',
    property: `${TYPE_PREFIX}base`,
    value: SENTINEL_SIZE,
    cssProperty: 'font-size',
    expected: SENTINEL_SIZE,
    themes: THEMES,
  },
};

/**
 * Re-point one source property before the app boots (D8). An init script runs
 * once the document exists but, in Chromium, before the parser has created
 * <html> — `document.documentElement` is still null there, so an inline style
 * cannot be set yet. An adopted stylesheet hangs off the document itself, and
 * an `!important` declaration in it outranks both the `:root` and the `.dark`
 * rule, so the override is in place for the first paint and for whichever theme
 * is pinned. Pre-load timing also matters for anything that reads the cascade
 * once and caches it (utils/themeTokens.js).
 */
async function flipBeforeLoad(page, property, value) {
  await page.addInitScript(({ property, value }) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`:root { ${property}: ${value} !important; }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, { property, value });
}

/** Open one registry screen with the theme pinned and the flip (if any) already in place. */
async function openScreen(page, key, theme) {
  const screen = SCREENS[key];
  await pinTheme(page, theme);
  const entry = screen.openBy === 'firstRow' ? SCREENS[screen.from] : screen;
  await page.goto(`${BASE}/#${entry.hash}`);
  // Moving between screens only changes the hash, which is a same-document
  // navigation: no init script re-runs, so a newly pinned theme would never
  // apply. A reload makes every screen a real load.
  await page.reload();
  await page.waitForLoadState('networkidle');
  // Asserted, not assumed: a spec that silently measured the light theme while
  // claiming to test dark would pass every flip below for the wrong reason (D5).
  await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));
  if (entry.ready) await expect(page.locator(entry.ready).first()).toBeVisible();

  if (screen.openBy === 'firstRow') {
    // D4: the first row of the list it comes from, never a demo-data id.
    const row = page.locator('#main-content table tbody tr').first();
    await expect(row).toBeVisible();
    await row.click();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#main-content')).toBeVisible();
  }
  return screen;
}

/**
 * Make sure one column is sorted, so a header carries the active arrow. A list
 * opens unsorted unless the user sorted it before (useEntityPage starts with no
 * sort column), so press the first sortable header when none is active.
 */
async function sortOneColumn(page, selector) {
  const sorted = page.locator(`${selector}[aria-sort="ascending"], ${selector}[aria-sort="descending"]`);
  if (await sorted.count() > 0) return;
  await page.locator(`${selector} button`).first().click();
  await expect(sorted.first()).toBeVisible();
}

/** The computed value of one CSS property on the first match of `selector`. */
async function computed(page, selector, cssProperty) {
  const locator = page.locator(selector).first();
  await expect(
    locator,
    `${selector} must be on screen for the proof to measure anything`,
  ).toBeVisible({ timeout: 15000 });
  return locator.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), cssProperty);
}

test.describe('a style change is one file (#1906)', () => {
  test.setTimeout(180000);

  // AC1–AC3, AC5. One test per (flip, theme): a fresh browser context per test
  // is what makes the flips independent by construction — nothing to reset, and
  // no assertion can depend on a previous flip.
  for (const flip of Object.values(FLIPS)) {
    for (const theme of flip.themes) {
      test(`${flip.ac}: re-pointing ${flip.property} reaches every covered screen (${theme})`, async ({ page }) => {
        await flipBeforeLoad(page, flip.property, flip.value);

        const exempted = [];
        let measured = 0;
        for (const [key, screen] of d9Screens()) {
          const selector = selectorFor(screen, flip.criterion);
          if (selector === null) {
            exempted.push(`${screen.label}: ${screen[flip.criterion].exempt}`);
            continue;
          }
          await openScreen(page, key, theme);
          expect(
            await computed(page, selector, flip.cssProperty),
            `${screen.label} (${theme}): ${selector} must follow ${flip.property}`,
          ).toBe(flip.expected);
          measured++;
        }

        // The exemptions are REPORTED, not hidden — the issue asks for a screen
        // without such an element to be listed with its reason.
        console.log(`[${flip.ac}/${theme}] measured ${measured} screen(s); exempt:\n  ${exempted.join('\n  ') || 'none'}`);
        expect(measured, `${flip.ac} must measure at least one screen`).toBeGreaterThan(0);
      });
    }
  }

  // The control for all of the above: without the flip the same elements show a
  // real colour. A selector that matched nothing, or an element the browser
  // reports as transparent, would otherwise let every flip "pass" by comparing
  // two values that are both wrong.
  test('the covered elements carry a real value when nothing is flipped', async ({ page }) => {
    for (const [key, screen] of d9Screens()) {
      for (const flip of Object.values(FLIPS)) {
        const selector = selectorFor(screen, flip.criterion);
        if (selector === null) continue;
        // The dark surface only exists in dark mode; everything else reads the
        // same either way, so one theme is enough for a control.
        await openScreen(page, key, flip.themes.includes('light') ? 'light' : 'dark');
        const value = await computed(page, selector, flip.cssProperty);
        const where = `${screen.label} ${flip.criterion} unflipped`;
        expect(value, where).not.toBe(SENTINEL_COLOUR);
        expect(value, where).not.toBe(SENTINEL_SIZE);
        expect(value, `${where} must paint something`).toBeTruthy();
        expect(value, `${where} must not be transparent`).not.toContain('rgba(0, 0, 0, 0)');
      }
    }
  });

  // AC4 — one renderer for every sortable header. Two halves: no D9 screen
  // draws a sortable header by hand (so editing TableHeader.jsx reaches them
  // all), and the headers that ARE drawn by it compute the style it defines.
  for (const theme of THEMES) {
    test(`AC4: every sortable header is drawn by TableHeader (${theme})`, async ({ page }) => {
      const uiSrc = path.resolve(fileURLToPath(import.meta.url), '../..', 'src/components/ui');
      const tableHeader = readFileSync(path.join(uiSrc, 'TableHeader.jsx'), 'utf8');
      // Read out of the component rather than restated here: the whole claim is
      // that this file is the one place the look is decided.
      const activeArrow = /\$\{active \? '([\w-]+)'/.exec(tableHeader)?.[1];
      const arrowStep = /inline-block w-2 (text-[\w-]+)/.exec(tableHeader)?.[1];
      expect(activeArrow, 'TableHeader must paint the sorted arrow from a token').toBe('text-info');
      expect(arrowStep, 'TableHeader must size the arrow from a named step').toBe('text-3xs');

      const exempted = [];
      let measured = 0;
      for (const [key, screen] of d9Screens()) {
        const selector = selectorFor(screen, 'table');
        if (selector === null) {
          exempted.push(`${screen.label}: ${screen.table.exempt}`);
          continue;
        }
        await openScreen(page, key, theme);

        // Every <th> carrying aria-sort — the attribute that makes a header a
        // SORTABLE one — must also carry TableHeader's marker. A page that drew
        // its own sortable header would show up here as the difference.
        const sortable = await page.locator('#main-content th[aria-sort]').count();
        const rendered = await page.locator(selector).count();
        expect(rendered, `${screen.label} must render sortable headers`).toBeGreaterThan(0);
        expect(
          rendered,
          `${screen.label} draws ${sortable - rendered} sortable header(s) outside TableHeader.jsx, `
          + 'so editing that file would not reach them',
        ).toBe(sortable);

        // And the look really comes from the component: its arrow is the one
        // element whose colour and size TableHeader itself sets.
        await sortOneColumn(page, selector);
        const arrow = page.locator(`${selector}[aria-sort="ascending"], ${selector}[aria-sort="descending"]`)
          .first().locator('span[aria-hidden="true"]');
        await expect(arrow, `${screen.label} must mark its sorted column`).toBeVisible();
        const [fontSize, color, infoToken] = await Promise.all([
          arrow.evaluate(el => getComputedStyle(el).fontSize),
          arrow.evaluate(el => getComputedStyle(el).color),
          page.evaluate(prefix => getComputedStyle(document.documentElement).getPropertyValue(`${prefix}info`).trim(), RAW_PREFIX),
        ]);
        expect(fontSize, `${screen.label} sorted arrow is the 3xs step (10px)`).toBe('10px');
        const expectedColor = await page.evaluate((hex) => {
          const probe = document.createElement('span');
          probe.style.color = hex;
          document.body.appendChild(probe);
          const value = getComputedStyle(probe).color;
          probe.remove();
          return value;
        }, infoToken);
        expect(color, `${screen.label} sorted arrow is the info token`).toBe(expectedColor);
        measured++;
      }
      console.log(`[AC4/${theme}] measured ${measured} screen(s); exempt:\n  ${exempted.join('\n  ') || 'none'}`);
      expect(measured, 'AC4 must measure at least one screen').toBeGreaterThan(0);
    });
  }

  // AC4's second half, from the other direction: changing the component really
  // does change every header. Proven by re-pointing the token the arrow is
  // painted from — one edit in index.css — and watching it move on the live
  // header, which is only possible because the component names a token.
  test('AC4: re-pointing the token TableHeader names moves every sorted arrow', async ({ page }) => {
    await flipBeforeLoad(page, `${RAW_PREFIX}info`, SENTINEL_COLOUR);
    for (const [key, screen] of d9Screens()) {
      const selector = selectorFor(screen, 'table');
      if (selector === null) continue;
      await openScreen(page, key, 'light');
      await sortOneColumn(page, selector);
      const arrows = page.locator(`${selector}[aria-sort="ascending"], ${selector}[aria-sort="descending"]`)
        .locator('span[aria-hidden="true"]');
      await expect(arrows.first()).toBeVisible();
      for (const arrow of await arrows.all()) {
        expect(
          await arrow.evaluate(el => getComputedStyle(el).color),
          `${screen.label}: the sorted arrow must follow --ia-info`,
        ).toBe(SENTINEL_COLOUR);
      }
    }
  });

  // AC5 — the flips are isolated. Each test above gets its own context, so this
  // asserts the property that makes that true rather than re-running them: a
  // page opened with no init script shows no sentinel anywhere, which is what a
  // leaked override would break.
  // AC10 — a colour set in code (an SVG `stroke=` attribute, which cannot
  // resolve var()) follows its `--viz-*` token. utils/themeTokens.js reads the
  // cascade once per theme and caches it, so the flip must be in place before
  // the app boots; that is exactly what flipBeforeLoad does (D8).
  for (const theme of THEMES) {
    test(`AC10: re-pointing --viz-brain-edge reaches the Dashboard graph (${theme})`, async ({ page }) => {
      const strokes = () => page.locator('#main-content svg path[stroke]')
        .evaluateAll(paths => paths.map(p => p.getAttribute('stroke')));

      // Control first, in its own context's page: unflipped, the edges carry
      // index.css's value and never the sentinel.
      await openScreen(page, 'dashboard', theme);
      const before = await strokes();
      expect(before.length, 'the Dashboard must draw its graph edges').toBeGreaterThan(0);
      expect(before).not.toContain(SENTINEL_COLOUR);

      await flipBeforeLoad(page, '--viz-brain-edge', SENTINEL_COLOUR);
      await openScreen(page, 'dashboard', theme);
      expect(
        (await strokes()).filter(v => v === SENTINEL_COLOUR).length,
        `Dashboard (${theme}): the active graph edges must follow --viz-brain-edge`,
      ).toBeGreaterThan(0);
    });
  }

  test('AC5: a page opened without a flip carries no sentinel', async ({ page }) => {
    await pinTheme(page, 'dark');
    await page.goto(`${BASE}/#dashboard`);
    await page.waitForLoadState('networkidle');
    const inline = await page.locator('html').getAttribute('style');
    expect(inline ?? '', 'nothing may re-point a token outside a flip test').not.toMatch(/--(ia|type)-/);
    for (const property of Object.values(FLIPS).map(f => f.property)) {
      const value = await page.evaluate(
        p => getComputedStyle(document.documentElement).getPropertyValue(p).trim(), property,
      );
      expect(value, `${property} must come from index.css, not from a leaked override`).toBeTruthy();
      expect(value).not.toBe(SENTINEL_COLOUR);
      expect(value).not.toBe(SENTINEL_SIZE);
    }
  });

  // The registry is the contract the Vitest guard enforces; this is the live
  // half — every covered screen really opens, in both themes, on the demo data.
  test('every covered screen opens in both themes', async ({ page }) => {
    for (const theme of THEMES) {
      for (const [key, screen] of d9Screens()) {
        await openScreen(page, key, theme);
        await expect(page.locator('#main-content'), `${screen.label} (${theme})`).toBeVisible();
        // Not a blank shell: the screen put something on the page.
        expect(
          (await page.locator('#main-content').innerText()).trim().length,
          `${screen.label} (${theme}) rendered nothing`,
        ).toBeGreaterThan(0);
      }
    }
  });

  test('the proof covers the D9 set and nothing it has not classified', async () => {
    // A cheap echo of the Vitest guard, so a reader of the e2e output can see
    // which screens the run actually walked and which it exempted, per criterion.
    for (const { key, ac, label } of CRITERIA) {
      const covered = d9Screens().filter(([, s]) => !isExempt(s[key])).map(([, s]) => s.label);
      const exempt = d9Screens().filter(([, s]) => isExempt(s[key]))
        .map(([, s]) => `${s.label} (${s[key].exempt})`);
      console.log(`[${ac}] ${label}: covered ${covered.join(', ') || 'none'}; exempt ${exempt.join('; ') || 'none'}`);
      expect(covered.length, `${ac} must cover at least one screen`).toBeGreaterThan(0);
    }
  });
});
