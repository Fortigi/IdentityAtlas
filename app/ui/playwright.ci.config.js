import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright CI Configuration — runs against the Docker backend (USE_SQL=true).
 *
 * Unlike the default config (playwright.config.js) which starts its own
 * backend in mock mode + Vite dev server, this config expects the full
 * Docker stack (postgres + web + worker) to already be running on port 3001.
 *
 * The web container serves both the API and the built React frontend,
 * so no separate dev server is needed.
 *
 * Used by: .github/workflows/pr-integration.yml (E2E job)
 */
export default defineConfig({
  testDir: './e2e',
  // The visual baselines are rendered inside the official Playwright image
  // (playwright.screenshots.config.js); this job runs on the host, so comparing
  // its pixels against container-rendered baselines would fail every spec.
  testIgnore: '**/screenshots/**',
  globalSetup: './e2e/global-setup.js',
  globalTeardown: './e2e/global-teardown.js',
  fullyParallel: true,
  forbidOnly: true,
  retries: 2,
  workers: 1,
  reporter: [['html', { open: 'never' }], ['list']],
  timeout: 30000,

  use: {
    /* Docker web container serves frontend on port 3001 */
    baseURL: 'http://localhost:3001',
    /* Desktop viewport so there's only one <nav> element (no mobile nav) */
    viewport: { width: 1280, height: 720 },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  /* No webServer — Docker stack is already running */
});
