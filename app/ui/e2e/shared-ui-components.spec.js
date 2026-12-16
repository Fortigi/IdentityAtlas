// @ts-check
//
// The shared UI component library (#1894, slice 2 of #1882) driven through the
// real screens that use it: components/ui/TableHeader on a list's sortable
// columns, components/ui/Modal + Button on the Columns dialog and on the
// in-app confirmation behind a delete.
//
// What only a running stack can prove: every one of those screens still reaches
// the components through the re-export shims (`contexts/ModalPrimitives`,
// `components/SortableHeader`) after the implementations moved — a broken
// re-export compiles and unit-tests fine per file, and only shows up as a blank
// page here. The colours themselves are pinned by the mount tests (which assert
// the token classes) and by the screenshot baselines; this spec is about the
// behaviour the acceptance criteria name: aria-sort in all three states,
// keyboard activation, dialog semantics, and a danger button that only asks.
//
// The tag it deletes is created by the spec and removed afterwards.

import { test, expect } from '@playwright/test';
import { BASE, API } from './ingestSeed.js';

test.describe.configure({ mode: 'serial' });

const STAMP = `E2E ui ${Date.now()}`;
const json = { 'Content-Type': 'application/json' };
const tagIds = [];

test.afterAll(async () => {
  for (const id of tagIds) await fetch(`${API}/tags/${id}`, { method: 'DELETE' }).catch(() => {});
});

// The sortable column headers of the open list, in render order.
const headers = (page) => page.locator('thead th[aria-sort]');

test.describe('Shared UI components on the live app (#1894)', () => {
  test.setTimeout(120000);

  test('a list sorts from its table headers, saying which way in aria-sort', async ({ page }) => {
    await page.goto(`${BASE}/#users`);
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30000 });

    // Every sortable header is a real <button> inside a <th> that carries
    // aria-sort — the contract TableHeader exists to keep.
    await expect(headers(page).first()).toBeVisible();
    const count = await headers(page).count();
    expect(count, 'the Users list has sortable columns').toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      await expect(headers(page).nth(i).getByRole('button')).toHaveAttribute('type', 'button');
    }

    const first = headers(page).first();
    const second = headers(page).nth(1);
    const firstName = (await first.getByRole('button').textContent())?.replace(/[▲▼]/g, '').trim();

    // Pressed once it sorts ascending, pressed again it flips.
    await first.getByRole('button').click();
    await expect(first).toHaveAttribute('aria-sort', /ascending|descending/, { timeout: 30000 });
    const after = await first.getAttribute('aria-sort');
    await first.getByRole('button').click();
    await expect(first).toHaveAttribute('aria-sort', after === 'ascending' ? 'descending' : 'ascending');

    // Sorting another column releases the first one.
    await second.getByRole('button').click();
    await expect(second).toHaveAttribute('aria-sort', /ascending|descending/);
    await expect(first).toHaveAttribute('aria-sort', 'none');

    // And it is operable from the keyboard: the header button takes focus and
    // Enter presses it.
    await first.getByRole('button').focus();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('aria-sort', /ascending|descending/);
    expect(firstName, 'the header keeps its label').toBeTruthy();
  });

  test('the Columns dialog is a real modal with a primary and a secondary button', async ({ page }) => {
    await page.goto(`${BASE}/#users`);
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30000 });

    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 30000 });
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog.getByRole('heading', { name: 'Columns', exact: true })).toBeVisible();

    // Both buttons of the footer, and the ✕, are real named buttons.
    await expect(dialog.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Reset to default', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeVisible();

    // Escape does what the ✕ does, and the dialog opens again from the same button.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('a delete button only asks — cancelling the confirmation keeps the tag', async ({ page }) => {
    const res = await fetch(`${API}/tags`, {
      method: 'POST', headers: json,
      body: JSON.stringify({ name: `${STAMP} keep me`, entityType: 'user', color: '#3b82f6' }),
    });
    expect(res.ok, `creating the tag → ${res.status}`).toBe(true);
    const tag = await res.json();
    tagIds.push(tag.id);

    await page.goto(`${BASE}/#users`);
    await page.getByRole('button', { name: 'Manage tags', exact: true }).click();
    const manage = page.getByRole('dialog').first();
    await expect(manage.getByRole('heading', { name: 'Manage tags', exact: true })).toBeVisible({ timeout: 30000 });
    await manage.getByRole('textbox', { name: 'Search tags' }).fill(STAMP);

    // The overview's own Delete, not the tag bar's × behind the dialog (same name).
    const remove = manage.getByRole('button', { name: `Delete tag ${tag.name}`, exact: true });
    await expect(remove).toBeVisible({ timeout: 30000 });
    await remove.click();

    // The in-app confirmation (no native dialog), with its own two buttons.
    const confirm = page.getByRole('dialog').last();
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();

    // Nothing was deleted: the row is still there, and so is the tag.
    await expect(remove).toBeVisible();
    const tags = await (await fetch(`${API}/tags?entityType=user`)).json();
    expect(tags.some(t => t.id === tag.id), 'the cancelled delete kept the tag').toBe(true);
  });
});
