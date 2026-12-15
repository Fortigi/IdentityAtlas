# Visual baselines

14 screenshots (7 pages × light/dark) that prove a UI refactor changed nothing
visible. Added for [#1893](https://github.com/Fortigi/IdentityAtlas/issues/1893);
every migration slice of [#1882](https://github.com/Fortigi/IdentityAtlas/issues/1882)
must pass this set **unchanged**.

Pages: Dashboard (Overview), Matrix, Users (Principals), one user detail page,
Contexts, Reports, Admin → Crawlers.

## The rendering environment is the baseline

A screenshot is only comparable against another screenshot taken by the same
rasteriser with the same fonts. So the suite always runs in the **official
Playwright image, pinned to the `@playwright/test` version in
`app/ui/package-lock.json`** — currently `v1.65.2`. A run on a bare runner host
(or a laptop) renders different pixels and would fail every spec, which is why
`playwright.config.js` and `playwright.ci.config.js` both skip this folder.

Bumping `@playwright/test` means bumping the image tag below **and**
regenerating the baselines in the same PR.

## Running against a local stack

With the Docker stack up on port 3001 and the demo dataset loaded, from the
repository root:

```bash
docker run --rm --network host -v "$PWD:/work" -w /work/app/ui \
  mcr.microsoft.com/playwright:v1.65.2-noble \
  npx playwright test --config=playwright.screenshots.config.js
```

## Regenerating the baselines

The same command with `--update-snapshots`, and nothing else — regenerating
anywhere other than this image is what makes a baseline unreviewable:

```bash
docker run --rm --network host -v "$PWD:/work" -w /work/app/ui \
  mcr.microsoft.com/playwright:v1.65.2-noble \
  npx playwright test --config=playwright.screenshots.config.js --update-snapshots
```

Regenerate only when a change is **meant** to be visible. Review the resulting
PNG diff as you would review code: an unexplained pixel change is the signal
this suite exists to give.

## When a comparison fails

The run writes `expected` / `actual` / `diff` PNGs into
`app/ui/playwright-report/`, which the e2e job uploads as the
`playwright-report` artifact. Open the HTML report and compare side by side
before assuming the baseline is stale.

## What is pinned, and where

| Source of drift | How it is pinned |
|---|---|
| Browser / fonts / rasteriser | the pinned Playwright image above |
| Browser engine count | chromium only (`playwright.screenshots.config.js`) |
| Parallelism, retries | `workers: 1`, `retries: 0` — a retry would hide instability |
| Viewport, DPR | 1280×720 at `deviceScaleFactor: 1` |
| Locale / time zone | `en-US` / `UTC`, so every `toLocaleString` formats alike |
| CSS animation + caret | `animations: 'disabled'`, `caret: 'hide'` |
| SVG `<animate>` (SMIL) | paused at t=0 by `freezeSvgAnimations` — Playwright's `animations: 'disabled'` does not reach SMIL |
| Theme | `localStorage.themeMode` seeded before boot, then asserted on `<html>` |
| "Now" | `page.clock.setFixedTime(FIXED_CLOCK)` before navigation |
| Dates, durations, run ids, version | masked by shape (`VOLATILE_TEXT` in `pageShots.js`) |
| Which user's detail page | read from the deployment (alphabetically first), not hardcoded |

## Proving stability

Two consecutive runs of an unchanged build must produce identical screenshots.
Run the suite twice in CI on the commit that adds the baselines and link both
green runs in the PR — with `retries: 0` there is nothing to paper over a
flake.
