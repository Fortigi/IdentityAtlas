// @ts-check
// Admin-feature registry E2E (#2023).
//
// An admin feature declares its permission, routes, router, sub-tab, page and
// tables in its own two halves (app/api/src/features/<key>/manifest.js +
// app/ui/src/components/admin/features/<key>.js), and the central lists are
// assembled from those at load time. The unit suites prove the assembly; this
// spec proves the ASSEMBLED product is what the running deployment actually
// serves — the audit log's permission really is in the catalog the API sends,
// its migrated router really answers, and the collected sub-tab bar really
// renders in order and gates per permission.
//
// Same technique as permission-gating.spec.js: the E2E stack runs the API in
// open mode (AUTH_ENABLED=false), so a signed-in user with a given permission
// set is simulated by intercepting /api/auth-me. The feature flags are
// intercepted the same way where a case needs one on — the deployment's own
// flags are left untouched so parallel specs are unaffected.

import { test, expect } from '@playwright/test';

import { API } from './matrixWizard.js';

/** Stub /api/auth-me so the SPA thinks it's signed in with these permissions. */
async function signInAs(page, { permissions = [], hasWildcard = false } = {}) {
  await page.route('**/api/auth-me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ enabled: true, roles: ['e2e-role'], permissions, hasWildcard }),
    })
  );
}

/** Stub /api/features so a flag-gated sub-tab can be exercised either way. */
async function withFeatures(page, features) {
  await page.route('**/api/features', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(features) }));
}

const adminTab = (page) => page.getByRole('button', { name: 'Admin', exact: true });
const subTabs = (page) => page.getByTestId('admin-subtabs');
const tabBtn = (page, label) => page.getByRole('button', { name: label, exact: true });

// The visual order of the Admin sub-tab bar, as the per-feature `order` fields
// produce it. A wildcard user with both flags on sees all fourteen.
const TAB_LABELS = [
  'Crawlers', 'Plugins', 'Account Linking', 'Risk Scoring', 'Risk Scoring LLM', 'Performance',
  'Authentication', 'Roles & Permissions', 'Data', 'Shared Matrices', 'Audit Log', 'Experimental',
  'Updates', 'About',
];

// The two halves that declare no `requires`: read-only pages open to any
// signed-in user, so they sit in the bar whatever the user's permissions are.
const UNGATED_TAB_LABELS = ['Performance', 'About'];

// Put a subset of the bar back into the bar's own order, so a case can name the
// labels it expects without restating where they sit.
const byTabOrder = (a, b) => TAB_LABELS.indexOf(a) - TAB_LABELS.indexOf(b);

test.describe('admin features are registered from their manifests', () => {
  // AC 1: the audit log's permission is in the catalog the API serves, with the
  // label and group its manifest declares — and nothing else in the catalog was
  // lost by assembling it from a base set plus the features.
  test('serves the feature-declared permissions in the role catalog', async ({ request }) => {
    const res = await request.get(`${API}/admin/roles`);
    expect(res.ok()).toBeTruthy();
    const { catalog, groups } = await res.json();

    const byKey = Object.fromEntries(catalog.map((p) => [p.key, p]));
    expect(byKey['admin.audit-log']).toMatchObject({ label: 'Audit log', group: 'Admin' });

    // All nine admin.* permissions come from manifests; the read/export/write
    // ones come from the base set. Both halves have to arrive.
    const adminKeys = catalog.map((p) => p.key).filter((k) => k.startsWith('admin.')).sort();
    expect(adminKeys).toEqual([
      'admin.audit-log', 'admin.auth', 'admin.context-plugins', 'admin.crawlers',
      'admin.csv-import', 'admin.feature-flags', 'admin.llm', 'admin.read-tokens', 'admin.systems',
    ]);
    expect(byKey['data.read']).toMatchObject({ group: 'Read' });
    expect(groups).toContain('Admin');
    // Every catalog row is complete, whichever half it came from.
    expect(catalog.filter((p) => !p.label || !p.group || !p.description)).toEqual([]);
  });

  // AC 1: the audit-log router moved into the feature folder and is still
  // mounted on the same public path by the collected barrel.
  test('answers on the migrated audit-log routes', async ({ request }) => {
    for (const path of ['/admin/audit-log', '/admin/audit-log/users', '/admin/audit-log/settings']) {
      const res = await request.get(`${API}${path}`);
      expect(res.status(), path).toBe(200);
    }
    const settings = await (await request.get(`${API}/admin/audit-log/settings`)).json();
    expect(settings).toHaveProperty('level');
  });

  // AC 4a: the collected tab bar keeps its established order, and still scrolls
  // sideways rather than wrapping the labels onto extra lines (#1988).
  test('renders the collected sub-tab bar in order, on one scrolling row', async ({ page }) => {
    await withFeatures(page, { riskScoring: true, matrixSharing: true, accountLinking: true });
    await signInAs(page, { permissions: [], hasWildcard: true });
    await page.goto('/');
    await adminTab(page).click();

    await expect(tabBtn(page, 'Crawlers')).toBeVisible();
    await expect(subTabs(page).getByRole('button')).toHaveText(TAB_LABELS);
    await expect(subTabs(page)).toHaveClass(/overflow-x-auto/);
    for (const label of ['Crawlers', 'Risk Scoring LLM', 'About']) {
      await expect(tabBtn(page, label)).toHaveClass(/shrink-0 whitespace-nowrap/);
    }
  });

  // AC 1: the sub-tab and the page behind it come from the audit-log UI half.
  test('opens the Audit Log tab for its permission, and hides it without it', async ({ page }) => {
    await signInAs(page, { permissions: ['admin.audit-log'], hasWildcard: false });
    await page.goto('/');
    await adminTab(page).click();
    await expect(tabBtn(page, 'Audit Log')).toBeVisible();
    await tabBtn(page, 'Audit Log').click();
    await expect(page.getByText('Who signed in and what they did')).toBeVisible();
    // Only its own tab: the other features' tabs are not registered for it.
    for (const hidden of ['Crawlers', 'Authentication', 'Data']) {
      await expect(tabBtn(page, hidden)).toHaveCount(0);
    }

    await page.context().clearCookies();
    await signInAs(page, { permissions: ['admin.crawlers'], hasWildcard: false });
    await page.goto('/');
    await adminTab(page).click();
    await expect(tabBtn(page, 'Crawlers')).toBeVisible();
    await expect(tabBtn(page, 'Audit Log')).toHaveCount(0);
  });

  // AC 5a: the Admin nav entry now follows the visible sub-tabs, so a RoleMiner
  // holding only data.share gets it — and finds the one gated tab they can use,
  // beside the two ungated ones (Performance / About) every signed-in user sees
  // and which never earn the entry on their own.
  test('shows the Admin entry for a data.share-only user while matrix sharing is on', async ({ page }) => {
    await withFeatures(page, { matrixSharing: true, accountLinking: true });
    await signInAs(page, { permissions: ['data.share'], hasWildcard: false });
    await page.goto('/');
    await expect(adminTab(page)).toBeVisible();
    await adminTab(page).click();
    await expect(subTabs(page).getByRole('button')).toHaveText(UNGATED_TAB_LABELS.concat('Shared Matrices').sort(byTabOrder));
  });

  // AC 5b/5c: the nav entry derives from the SAME check as the tab bar, feature
  // flags included, and fails closed while a flag has not been reported.
  test('hides the Admin entry for a data.share-only user while matrix sharing is off', async ({ page }) => {
    await withFeatures(page, { accountLinking: true });
    await signInAs(page, { permissions: ['data.share'], hasWildcard: false });
    await page.goto('/');
    await expect(tabBtn(page, 'Matrix')).toBeVisible();
    await expect(adminTab(page)).toHaveCount(0);
  });

  // AC 5d: admin.csv-import gates the CSV upload inside the Crawlers wizard, not
  // a sub-tab — it used to earn the nav entry and then an empty Admin page.
  test('hides the Admin entry for admin.csv-import, which no sub-tab accepts', async ({ page }) => {
    await signInAs(page, { permissions: ['admin.csv-import'], hasWildcard: false });
    await page.goto('/');
    await expect(tabBtn(page, 'Matrix')).toBeVisible();
    await expect(adminTab(page)).toHaveCount(0);
  });
});
