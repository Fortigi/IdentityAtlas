// @ts-check
//
// The tree pane on the Contexts page is resizable (#1794): a vertical separator
// the user drags, or moves with the arrow keys (Home resets), and the width is
// remembered across sessions in localStorage. Unit tests cover the hook and the
// divider in jsdom, which has no layout; only a browser shows the pane really
// taking the width.
//
// Dataset-independent: the pane renders whatever trees the deployment holds.

import { test, expect } from '@playwright/test';
import { BASE } from './ingestSeed.js';

// useResizablePaneWidth.js: the default width and one arrow-key step.
const DEFAULT_WIDTH = 384;
const STEP = 48;
const STORAGE_KEY = 'iatlas.contexts.treePane';

async function openContexts(page) {
  await page.goto(`${BASE}/#contexts`);
  const divider = page.getByRole('separator', { name: 'Resize the tree' });
  await expect(divider).toBeVisible({ timeout: 30000 });
  return { divider, pane: page.getByTestId('split-pane-side') };
}

const widthOf = async (locator) => Math.round((await locator.boundingBox())?.width ?? 0);

test.describe('Resizable tree pane on the Contexts page (#1794)', () => {
  test.beforeEach(async ({ page }) => {
    // Start from the default, whatever an earlier visit stored.
    await page.addInitScript((key) => {
      if (!sessionStorage.getItem('e2e-pane-reset')) {
        localStorage.removeItem(key);
        sessionStorage.setItem('e2e-pane-reset', '1');
      }
    }, STORAGE_KEY);
  });

  test('arrow keys widen and narrow the pane, Home resets it, and the width is remembered', async ({ page }) => {
    const { divider, pane } = await openContexts(page);
    await expect(divider).toHaveAttribute('aria-valuenow', String(DEFAULT_WIDTH));
    expect(await widthOf(pane)).toBe(DEFAULT_WIDTH);

    await divider.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const wider = DEFAULT_WIDTH + 2 * STEP;
    await expect(divider).toHaveAttribute('aria-valuenow', String(wider));
    expect(await widthOf(pane)).toBe(wider);

    await page.keyboard.press('ArrowLeft');
    await expect(divider).toHaveAttribute('aria-valuenow', String(wider - STEP));

    // Remembered: a reload opens the pane at the width it was left at.
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBe(String(wider - STEP));
    await page.reload();
    const again = await openContexts(page);
    await expect(again.divider).toHaveAttribute('aria-valuenow', String(wider - STEP));
    expect(await widthOf(again.pane)).toBe(wider - STEP);

    await again.divider.focus();
    await page.keyboard.press('Home');
    await expect(again.divider).toHaveAttribute('aria-valuenow', String(DEFAULT_WIDTH));
    expect(await widthOf(again.pane)).toBe(DEFAULT_WIDTH);
  });

  test('dragging the divider resizes the pane by the distance dragged, and a double-click resets it', async ({ page }) => {
    const { divider, pane } = await openContexts(page);
    const box = await divider.boundingBox();
    expect(box).toBeTruthy();
    const y = box.y + box.height / 2;
    const x = box.x + box.width / 2;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y, { steps: 5 });
    await page.mouse.move(x + 120, y, { steps: 5 });
    await page.mouse.up();

    await expect(divider).toHaveAttribute('aria-valuenow', String(DEFAULT_WIDTH + 120));
    expect(await widthOf(pane)).toBe(DEFAULT_WIDTH + 120);

    // The narrowest it goes is 240px, however far it is dragged (here: to the window's edge).
    const now = await divider.boundingBox();
    await page.mouse.move(now.x + now.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(5, y, { steps: 10 });
    await page.mouse.up();
    await expect(divider).toHaveAttribute('aria-valuenow', '240');

    await divider.dblclick();
    await expect(divider).toHaveAttribute('aria-valuenow', String(DEFAULT_WIDTH));
  });
});
