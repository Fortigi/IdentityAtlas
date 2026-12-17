// Guard for the visual baselines (#1893) — the committed PNGs and the
// provenance record that says where they came from.
//
// The baselines are the acceptance criterion for the design-token layer and for
// every migration slice of #1882 ("passes this set unchanged"), so the set
// itself needs guarding: a screenshot suite is the one test that still passes
// when its own inputs have silently gone stale.
//
// What it catches:
//   • a page added to or renamed in `PAGES` without a baseline (the e2e would
//     then write one on its first CI run and compare it against itself);
//   • an orphan PNG left behind by a removed page, which nothing ever compares
//     again and which a reviewer would read as covered;
//   • baselines regenerated outside `scripts/screenshots.sh`, so the recorded
//     provenance no longer lists what is on disk;
//   • a `@playwright/test` bump without regenerating — the image tag that
//     rasterised the baselines no longer matches the one the suite now runs in,
//     which is exactly the drift README.md says must not happen;
//   • a capture at the wrong viewport or on a 2× display: every baseline is
//     1280 CSS px wide at deviceScaleFactor 1, so a 2560-wide PNG means the
//     pinned environment was bypassed.
//
// Deliberately NOT asserted: the pixels. That is the e2e suite's job, against a
// running stack inside the pinned image.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PAGES, THEMES } from '../../e2e/screenshots/pageShots.js';

const uiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SNAPSHOT_DIR = path.join(uiRoot, 'e2e/screenshots/__screenshots__');
const BASELINE_DIR = path.join(SNAPSHOT_DIR, 'baselines.spec.js');

/** The names baselines.spec.js asks `toHaveScreenshot` for, derived not copied. */
const expectedBaselines = PAGES
  .flatMap(p => THEMES.map(theme => `${p.name}-${theme}.png`))
  .sort();

const provenance = JSON.parse(readFileSync(path.join(SNAPSHOT_DIR, 'provenance.json'), 'utf8'));
const onDisk = readdirSync(BASELINE_DIR).filter(f => f.endsWith('.png')).sort();

/** Width in CSS pixels from a PNG's IHDR chunk (bytes 16–19, big-endian). */
function pngWidth(file) {
  return readFileSync(path.join(BASELINE_DIR, file)).readUInt32BE(16);
}

describe('visual baselines', () => {
  it('holds exactly one baseline per page per theme — none missing, none orphaned', () => {
    expect(onDisk).toEqual(expectedBaselines);
    expect(onDisk).toHaveLength(PAGES.length * THEMES.length);
  });

  it('records the same set in provenance.json as is committed', () => {
    expect(provenance.baselines).toEqual(onDisk);
  });

  it('names the build the pixels were captured from', () => {
    expect(provenance.uiCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(provenance.uiCommitSubject).toBeTruthy();
  });

  it('was rasterised by the Playwright image this repo pins', () => {
    const locked = JSON.parse(readFileSync(path.join(uiRoot, 'package-lock.json'), 'utf8'))
      .packages['node_modules/@playwright/test'].version;
    expect(provenance.playwrightImage).toBe(`mcr.microsoft.com/playwright:v${locked}-noble`);
  });

  it('was captured at the pinned 1280px viewport, not a scaled one', () => {
    for (const file of onDisk) expect({ file, width: pngWidth(file) }).toEqual({ file, width: 1280 });
  });
});
