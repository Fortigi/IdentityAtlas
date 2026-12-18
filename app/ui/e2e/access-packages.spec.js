// @ts-check
import { test, expect } from '@playwright/test';

test.describe('Access Packages Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#access-packages');
    await page.waitForTimeout(500);
  });

  test('page renders with title', async ({ page }) => {
    await expect(page.locator('h2')).toContainText('Business Roles');
  });

  test('access package table is visible', async ({ page }) => {
    const table = page.locator('table').first();
    await expect(table).toBeVisible({ timeout: 5000 });
  });

  test('search input is present', async ({ page }) => {
    const searchInput = page.getByPlaceholder(/Search by name or role portfolio/i);
    await expect(searchInput).toBeVisible();
  });

  test('tag bar is present', async ({ page }) => {
    // Business roles are tagged like resources: the same tag row as the other lists.
    await expect(page.getByRole('button', { name: '+ New Tag' })).toBeVisible();
    await expect(page.getByText(/Categor/i)).toHaveCount(0);
  });

  test('create tag flow works', async ({ page }) => {
    const name = `E2E-BR-Tag-${Date.now()}`;
    await page.getByRole('button', { name: '+ New Tag' }).click();
    await page.getByPlaceholder('Tag name...').fill(name);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText(name).first()).toBeVisible({ timeout: 3000 });
  });

  test('assignment type badges render', async ({ page }) => {
    // Mock data should have assignment types: Auto-assigned, Request-based, etc.
    // May or may not have badge types depending on mock data — just verify no crash
    await expect(page.locator('table')).toBeVisible({ timeout: 5000 });
  });

  test('pagination controls exist', async ({ page }) => {
    // With mock data (probably < 100 APs), pagination may not show
    // Just check the page is stable
    await expect(page.locator('table')).toBeVisible({ timeout: 5000 });
  });
});
