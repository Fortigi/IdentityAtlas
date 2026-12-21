// @ts-check
// Simulated sign-in for the permission specs (permission-gating.spec.js,
// admin-feature-registry.spec.js).
//
// The E2E stack runs the API in open mode (AUTH_ENABLED=false), so a signed-in
// user with a given permission set is simulated by intercepting /api/auth-me,
// the endpoint AuthGateProvider reads to populate `permissions`/`hasWildcard`.

/** Stub /api/auth-me so the SPA thinks it's signed in with these permissions. */
export async function signInAs(page, { permissions = [], hasWildcard = false } = {}) {
  await page.route('**/api/auth-me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ enabled: true, roles: ['e2e-role'], permissions, hasWildcard }),
    })
  );
}

/** The top-level Admin nav button. */
export const adminTab = (page) => page.getByRole('button', { name: 'Admin', exact: true });

/** A tab button by its exact label (top-level or Admin sub-tab). */
export const tabBtn = (page, label) => page.getByRole('button', { name: label, exact: true });
