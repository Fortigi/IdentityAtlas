// @ts-check
//
// Shared setup for the visual-baseline screenshot specs (#1893).
//
// The baselines exist to prove that a refactor changed nothing visible: every
// later slice of #1882 migrates raw palette classes to the design tokens and
// must pass this set unchanged. That only means something if a re-run of the
// SAME build is byte-identical, so everything that can drift between two runs
// is pinned here rather than hoped about:
//
//   • one browser (chromium) and one worker, with retries off — a retry would
//     mask exactly the instability the two-run stability proof must surface;
//   • the theme comes from localStorage, not from clicking the toggle;
//   • a fixed clock, so "3d ago" does not become "4d ago" overnight;
//   • SMIL animations are paused at t=0 (Playwright's `animations: 'disabled'`
//     only reaches CSS animations/transitions, and the dashboard's brain graph
//     pulses its edges with an <animate> element);
//   • anything still data-borne — dates, clock times, durations, relative
//     times, GUID run ids, the build version — is replaced by one fixed string
//     and masked. Replaced, not only masked: a mask hides the glyphs but the
//     text still sizes its table column (see pinVolatileText.js).
//
// The rendering environment itself is pinned by running inside the official
// Playwright image; see README.md in this folder.
//
// Not a `*.spec.js`, so Playwright's testMatch never collects it as a suite.

import { expect } from '@playwright/test';
import { htmlThemeClass, pinTheme } from '../designTokens.js';
import { VOLATILE_ATTR, VOLATILE_PLACEHOLDER, pinTextOf } from './pinVolatileText.js';

export const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';
export const API = `${BASE}/api`;

/** Both themes get a baseline — 7 pages × 2 themes = 14. */
export const THEMES = /** @type {const} */ (['light', 'dark']);

/**
 * The instant every screenshot renders at. Any fixed moment will do; it only
 * has to be the same one every run, so relative dates ("just now", "3d ago")
 * and any rendered clock time are stable. Changing it invalidates the
 * baselines — regenerate them (see README.md) if you ever do.
 */
export const FIXED_CLOCK = new Date('2026-06-01T09:00:00.000Z');

/**
 * Text that legitimately differs between two runs of the same build, matched
 * by shape rather than by per-page selectors so a page that starts showing a
 * date is masked without a new entry here. Everything matched gets the same
 * fixed text (pinVolatileText) and is painted over in the screenshot.
 *
 *   • `Jan 2, 2026` / `2 Jan 2026`  — formatDateOnly / formatDate / formatUtcDay
 *   • `1/2/2026`, `2026-01-02`      — toLocaleString / raw ISO attribute values
 *   • `09:00`, `9:00:00 AM`         — any rendered clock time
 *   • `just now`, `3d ago`, `never` — formatRelativeTime
 *   • `1m 20s`, `420ms`             — job durations (wall-clock, never equal)
 *   • `v6.244.20261215.2026`        — the build version, bumped every merge
 *   • a GUID                        — crawler job / run identifiers
 */
export const VOLATILE_TEXT = new RegExp([
  '[A-Z][a-z]{2}\\s\\d{1,2},\\s\\d{4}',
  '\\d{1,2}\\s[A-Z][a-z]{2}\\s\\d{4}',
  '\\d{1,2}/\\d{1,2}/\\d{4}',
  '\\d{4}-\\d{2}-\\d{2}',
  '\\d{1,2}:\\d{2}',
  '\\b(just now|never|in the future)\\b',
  '\\b\\d+(m|h|d|mo|y)(\\s\\d+m)?\\sago\\b',
  '\\b\\d+(ms|s)\\b',
  '\\b\\d+m\\s\\d+s\\b',
  '\\bv\\d+\\.\\d+\\.\\d+',
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
].join('|'), 'i');

/**
 * The display name of the user whose detail page gets a baseline is not pinned
 * — the alphabetically first one is read from the deployment, so the spec runs
 * against the demo dataset or any other without an id in the source.
 *
 * @returns {Promise<string | null>}
 */
export async function firstUserId() {
  const res = await fetch(`${API}/users?sort=displayName&dir=asc&limit=1`);
  if (!res.ok) return null;
  const body = await res.json();
  return body?.data?.[0]?.id ?? null;
}

/**
 * The seven pages the baseline set covers. `ready` is the element that says
 * the page has its data — waiting on it (rather than a timeout) is what keeps
 * a screenshot from catching a half-painted table.
 *
 * @type {Array<{ name: string, route: () => Promise<string>, ready: (page: import('@playwright/test').Page) => import('@playwright/test').Locator }>}
 */
export const PAGES = [
  {
    name: 'dashboard',
    route: async () => '#dashboard',
    ready: page => page.getByRole('heading', { name: 'Loaded data' }),
  },
  {
    name: 'matrix',
    route: async () => '#matrix',
    ready: page => page.getByRole('button', { name: /^(New matrix|Adjust matrix)$/ }).first(),
  },
  {
    name: 'users',
    route: async () => '#principals',
    ready: page => page.locator('table tbody tr').first(),
  },
  {
    name: 'user-detail',
    route: async () => {
      const id = await firstUserId();
      expect(id, 'the deployment must hold at least one principal to screenshot').toBeTruthy();
      return `#user:${id}`;
    },
    ready: page => page.locator('table').first(),
  },
  {
    name: 'contexts',
    route: async () => '#contexts',
    ready: page => page.locator('[data-testid="context-detail-empty"], [data-testid="context-detail-pane"]').first(),
  },
  {
    name: 'reports',
    route: async () => '#reports',
    // Level-scoped: the page title is an <h2>, and an unscoped 'Reports' also
    // matches the "Standard reports" / "Custom reports" section headings.
    ready: page => page.getByRole('heading', { name: 'Reports', level: 2 }),
  },
  {
    name: 'admin-crawlers',
    route: async () => '#admin?sub=crawlers',
    ready: page => page.getByRole('heading', { name: 'Crawlers', level: 1 }),
  },
];

/**
 * Freeze every SVG's SMIL timeline at t=0. Playwright's `animations:
 * 'disabled'` finishes CSS animations and transitions but leaves <animate>
 * running, which is what the dashboard's brain graph uses.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function freezeSvgAnimations(page) {
  await page.evaluate(() => {
    for (const svg of document.querySelectorAll('svg')) {
      // Pause first, then rewind, so the frozen frame is t=0 and not "wherever
      // the timeline had got to between the two calls".
      if (typeof svg.pauseAnimations === 'function') {
        svg.pauseAnimations();
        svg.setCurrentTime(0);
      }
    }
  });
}

/**
 * Open one page in one theme, ready to be captured: clock fixed, theme pinned,
 * data loaded, animations frozen, scrolled to the top, run-dependent text
 * pinned.
 *
 * @param {import('@playwright/test').Page} page
 * @param {typeof PAGES[number]} pageDef
 * @param {'light' | 'dark'} theme
 */
export async function openForScreenshot(page, pageDef, theme) {
  await page.clock.setFixedTime(FIXED_CLOCK);
  await pinTheme(page, theme);

  await page.goto(`${BASE}/${await pageDef.route()}`);
  await page.waitForLoadState('networkidle');
  await expect(pageDef.ready(page)).toBeVisible({ timeout: 60000 });

  // The theme really is the one we asked for — a baseline captured in the
  // wrong theme would "pass" forever against the wrong reference.
  await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));

  await page.evaluate(() => window.scrollTo(0, 0));
  await freezeSvgAnimations(page);
  await pinVolatileText(page);
}

/**
 * Replace every run-dependent text on the page by the same fixed string, so
 * its width cannot move anything, and mark the element for the mask.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function pinVolatileText(page) {
  await page.getByText(VOLATILE_TEXT).evaluateAll(pinTextOf, {
    attr: VOLATILE_ATTR,
    placeholder: VOLATILE_PLACEHOLDER,
  });
}

/**
 * The mask locators for a page: every element whose text is run-dependent.
 *
 * @param {import('@playwright/test').Page} page
 */
export function volatileMasks(page) {
  return [
    // The elements pinVolatileText pinned, by their mark: the whole element is
    // covered, also when the placeholder now sits in one of its children.
    page.locator(`[${VOLATILE_ATTR}]`),
    // And by shape, for text that only arrived after the pinning. Its width
    // is not pinned, so it may still fail the comparison, but a date is never
    // left readable in a baseline.
    page.getByText(VOLATILE_TEXT),
    // Avatars: a photo the demo data may or may not carry, and the initials
    // circle that stands in for it.
    page.locator('img[alt*="photo" i], img[src*="/photo"]'),
  ];
}
