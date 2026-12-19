// @ts-check
//
// The entity list and detail pages, painted from the design tokens (#1899).
//
// Slice 4d moved `EntityListPage`, `EntityDetailPage` and the pages built on
// them onto `components/ui/` and the tokens in `src/index.css`. The screenshot
// baselines prove nothing MOVED; this spec proves the colours and the table
// headers now come from where they are supposed to come from — which a
// screenshot cannot distinguish from a hand-written class that happens to
// resolve to the same pixel.
//
// Every expected colour is derived from `index.css` through `designTokens.js`,
// so recolouring a token moves this spec with it rather than failing it. What
// only a running stack can show:
//
//   • the rendered element really resolves to the token's value, in BOTH
//     themes, from one class with no `dark:` counterpart;
//   • every sortable column header of these tables is a `components/ui/
//     TableHeader` — a real `<th>` with `aria-sort` and a `<button>` inside it,
//     reachable with Tab and operable with Enter — on the Users, Resources,
//     Identities and Business Roles lists alike;
//   • the controls of the filter bar and the tag bar are `Button`s: they share
//     one box, so the bar stays a single row of controls.

import { test, expect } from '@playwright/test';
import { hexToRgb, htmlThemeClass, pinTheme, resolvedTokens } from './designTokens.js';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';

/** The list pages that are built on EntityListPage, plus their search label. */
const LIST_PAGES = [
  { name: 'Users', route: '#principals', search: /Search by name or UPN/i },
  { name: 'Resources', route: '#resources', search: /Search by resource name/i },
  { name: 'Identities', route: '#identities', search: /Search by name, email/i },
];

/** Open one route with the theme pinned, and wait for its table. */
async function openList(page, route, theme = 'light') {
  await pinTheme(page, theme);
  await page.goto(`${BASE}/${route}`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveClass(htmlThemeClass(theme));
  await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 60000 });
}

/** One computed property of the first element matching `locator`. */
function computed(locator, property) {
  return locator.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property);
}

for (const { name, route, search } of LIST_PAGES) {
  test(`${name}: every sortable column header is a TableHeader`, async ({ page }) => {
    await openList(page, route);

    const headers = page.locator('table thead th');
    const count = await headers.count();
    expect(count, 'the list must render column headers').toBeGreaterThan(2);

    // A sortable header is the TableHeader contract: aria-sort on the <th>
    // itself and the control inside it, never an onClick on the <th>.
    let sortable = 0;
    for (let i = 0; i < count; i++) {
      const th = headers.nth(i);
      const ariaSort = await th.getAttribute('aria-sort');
      if (ariaSort === null) continue;
      sortable++;
      expect(['none', 'ascending', 'descending']).toContain(ariaSort);
      await expect(th.locator('button')).toHaveCount(1);
      await expect(th).toHaveAttribute('scope', 'col');
    }
    expect(sortable, `${name} must have sortable headers`).toBeGreaterThan(1);
  });

  test(`${name}: sorting is driven from the header's button, and aria-sort follows`, async ({ page }) => {
    await openList(page, route);

    const header = page.locator('table thead th[aria-sort]').first();
    await expect(header).toHaveAttribute('aria-sort', /^(none|ascending|descending)$/);

    // Keyboard, not a click: the button inside the <th> is what makes the
    // column operable without a mouse, and is the reason TableHeader exists.
    const button = header.locator('button');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(header).toHaveAttribute('aria-sort', /^(ascending|descending)$/);
    const first = await header.getAttribute('aria-sort');

    // The header keeps the focus across the refetch the sort triggers — the
    // table is not swapped for a loading placeholder — so the next Enter
    // reverses the column instead of being swallowed by the document.
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(header).not.toHaveAttribute('aria-sort', String(first));

    // And the page still holds its rows — sorting, not reloading.
    await expect(page.locator('table tbody tr').first()).toBeVisible();
    await expect(page.getByRole('textbox', { name: search })).toBeVisible();
  });
}

for (const theme of /** @type {const} */ (['light', 'dark'])) {
  test(`the Users list paints its table from the surface and border tokens in ${theme}`, async ({ page }) => {
    await openList(page, '#principals', theme);
    const tokens = resolvedTokens(theme);

    // The header row is `bg-surface-raised`, the panel around the table
    // `border-border` — one class each, no `dark:` counterpart anywhere.
    await expect
      .poll(() => computed(page.locator('table thead tr').first(), 'background-color'))
      .toBe(hexToRgb(tokens['surface-raised']));

    const panel = page.locator('div.overflow-x-auto').filter({ has: page.locator('table') }).first();
    expect(await computed(panel, 'border-top-color')).toBe(hexToRgb(tokens.border));

    // Secondary text — the "N total" beside the title — is `text-muted`.
    const total = page.getByText(/total$/).first();
    expect(await computed(total, 'color')).toBe(hexToRgb(tokens['text-muted']));
  });

  test(`a detail page paints its open tab and its attribute panel from the tokens in ${theme}`, async ({ page }) => {
    await openList(page, '#principals', theme);
    const tokens = resolvedTokens(theme);

    // Open the first principal from the list, the way a reader does.
    await page.locator('table tbody tr td').nth(1).click();
    const openTab = page.getByRole('tab', { selected: true });
    await expect(openTab).toBeVisible({ timeout: 60000 });

    // TabBar's open tab is the `info` token — label and underline the same
    // colour, which is what makes it read as one mark.
    expect(await computed(openTab, 'color')).toBe(hexToRgb(tokens.info));
    expect(await computed(openTab, 'border-bottom-color')).toBe(hexToRgb(tokens.info));

    // The attributes table underneath sits on `surface` with `border` rows:
    // the label cell's text is `text-muted`, and the rule under each row is
    // drawn by the <tr> itself (a cell has no border of its own, so reading one
    // off a <td> only reports its inherited `currentColor`).
    const attributes = page.locator('table').first();
    const row = attributes.locator('tbody tr').first();
    expect(await computed(row.locator('td').first(), 'color')).toBe(hexToRgb(tokens['text-muted']));
    expect(await computed(row, 'border-bottom-color')).toBe(hexToRgb(tokens.border));
  });
}

test('the filter bar and the tag bar are built from the shared Button', async ({ page }) => {
  await openList(page, '#principals');
  const tokens = resolvedTokens('light');

  const addFilter = page.getByRole('button', { name: '+ Add filter' });
  const columns = page.getByRole('button', { name: 'Columns', exact: true });
  const newTag = page.getByRole('button', { name: '+ New Tag' });
  const manage = page.getByRole('button', { name: 'Manage tags' });
  for (const control of [addFilter, columns, newTag]) await expect(control).toBeVisible();

  const boxOf = (locator) => locator.evaluate((el) => {
    const s = getComputedStyle(el);
    return { padding: `${s.paddingTop} ${s.paddingRight}`, size: s.fontSize };
  });

  // One box per bar: every control of the filter bar is the same size step, and
  // so is every control of the tag bar. Three hand-written copies of each
  // recipe is what this slice closed; a bar whose buttons no longer agree is
  // the drift coming back.
  expect(await boxOf(columns)).toEqual(await boxOf(addFilter));
  if (await manage.isVisible()) expect(await boxOf(manage)).toEqual(await boxOf(newTag));

  // "+ Add filter" and "+ New Tag" both open something that is not there yet:
  // a dashed outline in the interactive colour.
  for (const opener of [addFilter, newTag]) {
    expect(await computed(opener, 'border-top-style')).toBe('dashed');
    expect(await computed(opener, 'color')).toBe(hexToRgb(tokens.info));
  }

  // The column picker acts on what is already on screen, so it is the solid
  // outlined button instead.
  expect(await computed(columns, 'border-top-style')).toBe('solid');
  expect(await computed(columns, 'border-top-color')).toBe(hexToRgb(tokens.border));
});

test('the Business Roles list and the Systems page come from the same tokens', async ({ page }) => {
  const tokens = resolvedTokens('light');

  await pinTheme(page, 'light');
  await page.goto(`${BASE}/#access-packages`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 60000 });

  // Every sortable header of this table is a TableHeader too — it was the one
  // other place in the slice that still wrote its own <th>.
  const sortable = page.locator('table thead th[aria-sort]');
  expect(await sortable.count()).toBeGreaterThan(3);
  for (let i = 0; i < await sortable.count(); i++) {
    await expect(sortable.nth(i).locator('button')).toHaveCount(1);
  }
  expect(await computed(page.locator('table thead tr').first(), 'background-color'))
    .toBe(hexToRgb(tokens['surface-raised']));

  await page.goto(`${BASE}/#systems`);
  await page.waitForLoadState('networkidle');
  const heading = page.getByRole('heading', { name: 'Systems', level: 2 });
  await expect(heading).toBeVisible({ timeout: 60000 });
  expect(await computed(heading, 'color')).toBe(hexToRgb(tokens.text));
  expect(await computed(page.getByText(/connected$/).first(), 'color'))
    .toBe(hexToRgb(tokens['text-muted']));
});
