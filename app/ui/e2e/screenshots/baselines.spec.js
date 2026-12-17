// @ts-check
//
// Visual baselines (#1893) — 7 pages × 2 themes = 14 screenshots.
//
// These are a refactor guard, not a design review: a green run means "nothing
// visible changed", which is exactly the acceptance criterion for the design
// token layer and for every migration slice that follows it. Captured and
// compared inside the official Playwright image so the font stack and
// rasteriser are the same everywhere; see README.md for the one command.
//
// Run with the dedicated config — the default/CI configs deliberately skip this
// folder, because they run on the host and would compare host-rendered pixels
// against container-rendered baselines.

import { test, expect } from '@playwright/test';
import { PAGES, THEMES, openForScreenshot, volatileMasks } from './pageShots.js';

for (const pageDef of PAGES) {
  for (const theme of THEMES) {
    test(`${pageDef.name} — ${theme}`, async ({ page }) => {
      await openForScreenshot(page, pageDef, theme);
      await expect(page).toHaveScreenshot(`${pageDef.name}-${theme}.png`, {
        mask: volatileMasks(page),
      });
    });
  }
}
