import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for the visual baselines (#1893).
 *
 * Its own config, separate from playwright.ci.config.js, for three reasons:
 *   • one browser — the main config runs chromium + firefox + webkit, which
 *     would turn 14 baselines into 42 for no extra signal;
 *   • `retries: 0` — a retry would hide exactly the flakiness that the
 *     "two consecutive runs are identical" stability proof has to surface;
 *   • the snapshot path carries no platform/project suffix, because the
 *     rendering environment is pinned by the container (see
 *     e2e/screenshots/README.md) rather than discovered from the host.
 *
 * Expects the full Docker stack with the demo dataset loaded on port 3001,
 * exactly like playwright.ci.config.js.
 */
export default defineConfig({
  testDir: './e2e/screenshots',
  globalSetup: './e2e/global-setup.js',
  globalTeardown: './e2e/global-teardown.js',
  snapshotPathTemplate: 'e2e/screenshots/__screenshots__/{testFilePath}/{arg}{ext}',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: [['html', { open: 'never' }], ['list']],
  timeout: 90000,

  use: {
    /* The stack's origin — the Docker web container serves the frontend on port
       3001. Overridable (pageShots.js reads the same variable) so a capture can
       point at a second container serving a different build of the UI, which is
       how slice 1's baselines were taken from the pre-token-change build of
       main while the branch's own build kept serving 3001. */
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:3001',
    trace: 'off',
    screenshot: 'only-on-failure',
  },

  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
    },
  },

  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        /* After the device spread, so these win: a desktop viewport (one <nav>,
           no mobile nav), 1x pixels, and a fixed locale/time zone so every
           toLocaleString in the UI formats the same way wherever it renders. */
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
        locale: 'en-US',
        timezoneId: 'UTC',
        colorScheme: 'light',
      },
    },
  ],

  /* No webServer — Docker stack is already running */
});
