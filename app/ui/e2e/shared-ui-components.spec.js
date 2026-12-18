// @ts-check
//
// The shared UI components, proven in the running app (#1894).
//
// The components moved into app/ui/src/components/ui/ and the old paths
// (contexts/ModalPrimitives.jsx, components/SortableHeader.jsx) became
// re-export shims. The mount tests assert the markup; only the live stack can
// show that the ~30 screens importing through those shims still render, and
// that the browser resolves the components' token classes to the colours
// index.css declares — a `bg-primary` that Tailwind never generated would look
// exactly like a transparent button here, and like a passing unit test there.
//
// The Users list is the one page that exercises both shims at once: its
// sortable column headers are TableHeader, and its Columns dialog is the shared
// Modal with the primary and secondary buttons inside it.

import { test, expect } from '@playwright/test';
import { BASE } from './ingestSeed.js';
import { hexToRgb, htmlThemeClass, pinTheme, resolvedTokens } from './designTokens.js';

/** Open the Users list and wait until its table really has rows. */
async function openUsersList(page) {
  await page.goto(`${BASE}/#principals`);
  await expect(page.getByRole('textbox', { name: /Search by name or UPN/i })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30000 });
}

/** The resolved colour of one CSS property of `locator`, as `rgb(r, g, b)`. */
const cssColour = (locator, property) =>
  locator.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property);

test.describe('The shared UI components (#1894)', () => {
  test.setTimeout(120000);

  test('a sortable column header still sorts the list through the moved component', async ({ page }) => {
    await openUsersList(page);

    // Every sortable header is a real button inside its <th> — never an
    // onClick on the <th> itself.
    const nameHeader = page.getByRole('columnheader', { name: /Display Name/i }).first();
    await expect(nameHeader).toBeVisible();
    const sortButton = nameHeader.getByRole('button').first();
    await expect(sortButton).toBeVisible();

    const before = await nameHeader.getAttribute('aria-sort');
    await sortButton.click();
    await expect(nameHeader).not.toHaveAttribute('aria-sort', before ?? 'none');
    const sorted = await nameHeader.getAttribute('aria-sort');
    expect(['ascending', 'descending']).toContain(sorted);

    // Pressed from the keyboard too: it flips the direction, not just the
    // column, so the header is operable without a mouse.
    await sortButton.focus();
    await page.keyboard.press('Enter');
    await expect(nameHeader).not.toHaveAttribute('aria-sort', sorted ?? 'none');

    // The arrow is painted from the `info` token, which is what proves the
    // class survived the move into components/ui/ as a real utility.
    const arrow = sortButton.locator('span[aria-hidden="true"]');
    expect(await cssColour(arrow, 'color')).toBe(hexToRgb(resolvedTokens('light').info));
  });

  test('the Columns dialog is the shared Modal, with the shared buttons in it', async ({ page }) => {
    await openUsersList(page);
    await page.getByRole('button', { name: 'Columns', exact: true }).click();

    // A real modal dialog, named by its title — the dialog semantics the
    // moved Modal keeps (role, aria-modal, aria-labelledby).
    const dialog = page.getByRole('dialog', { name: 'Columns' });
    await expect(dialog).toBeVisible({ timeout: 30000 });
    await expect(dialog).toHaveAttribute('aria-modal', 'true');

    // Both button variants render through the ModalPrimitives shim, and the
    // primary one is actually filled with the primary token (a class Tailwind
    // failed to generate would leave it transparent).
    const done = dialog.getByRole('button', { name: 'Done', exact: true });
    const reset = dialog.getByRole('button', { name: 'Reset to default', exact: true });
    await expect(done).toBeVisible();
    await expect(reset).toBeVisible();
    expect(await cssColour(done, 'background-color')).toBe(hexToRgb(resolvedTokens('light').primary));
    expect(await cssColour(done, 'color')).toBe('rgb(255, 255, 255)');
    expect(await cssColour(reset, 'background-color')).toBe(hexToRgb(resolvedTokens('light').surface));

    // Escape closes it, like the ✕ — the focus behaviour came along with the
    // component.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // And the primary button still works: reopen, press Done, dialog gone.
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Columns' })).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Columns' })).toBeHidden();
  });

  test('the components follow the dark theme without a dark: counterpart', async ({ page }) => {
    // The point of the `@theme inline` tokens: one class, both themes. If a
    // component had kept a hand-written `dark:` pair, this is where a stale
    // light colour would show up.
    await pinTheme(page, 'dark');
    await openUsersList(page);
    await expect(page.locator('html')).toHaveClass(htmlThemeClass('dark'));

    const dark = resolvedTokens('dark');
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Columns' });
    await expect(dialog).toBeVisible({ timeout: 30000 });
    expect(await cssColour(dialog, 'background-color')).toBe(hexToRgb(dark.surface));
    expect(await cssColour(dialog.getByRole('button', { name: 'Done', exact: true }), 'background-color'))
      .toBe(hexToRgb(dark.primary));
  });
});
