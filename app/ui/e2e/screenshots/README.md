# Visual baselines

14 screenshots (7 pages × light/dark) that prove a UI refactor changed nothing
visible. Added for [#1893](https://github.com/Fortigi/IdentityAtlas/issues/1893);
every migration slice of [#1882](https://github.com/Fortigi/IdentityAtlas/issues/1882)
must pass this set **unchanged**.

Pages: Dashboard (Overview), Matrix, Users (Principals), one user detail page,
Contexts, Reports, Admin → Crawlers.

## One command, the same one everywhere

```bash
cd app/ui
npm run test:screenshots              # compare against the baselines
npm run test:screenshots -- --runs 2  # the two-run stability proof
npm run test:screenshots:update       # regenerate them (see below)
```

`scripts/screenshots.sh` runs the suite inside the **official Playwright
image**, with the tag derived from the `@playwright/test` version in
`package-lock.json` — the same command on a laptop and in CI, so there is no
second way to run this that could render different pixels. It expects the
Docker stack with the demo dataset loaded (`E2E_BASE_URL`, default
`http://localhost:3001`) and says so in one line if it is not there, rather
than failing 14 screenshots that read like visual regressions.

Bumping `@playwright/test` moves the image with it, so the baselines must be
regenerated in the same PR; `src/__tests__/screenshotBaselines.guard.test.js`
fails while the recorded image tag and the lockfile disagree.

## The rendering environment is the baseline

A screenshot is only comparable against another screenshot taken by the same
rasteriser with the same fonts. A run on a bare runner host (or a laptop)
renders different pixels and would fail every spec, which is why
`playwright.config.js` and `playwright.ci.config.js` both skip this folder.

| Source of drift | How it is pinned |
|---|---|
| Browser / fonts / rasteriser | the official Playwright image, tag derived from the lockfile |
| Browser engine count | chromium only (`playwright.screenshots.config.js`) |
| Parallelism, retries | `workers: 1`, `retries: 0` — a retry would hide instability |
| Viewport, DPR | 1280×720 at `deviceScaleFactor: 1` (the guard test re-checks every PNG is 1280 wide) |
| Locale / time zone | `en-US` / `UTC`, so every `toLocaleString` formats alike |
| CSS animation + caret | `animations: 'disabled'`, `caret: 'hide'` |
| SVG `<animate>` (SMIL) | paused at t=0 by `freezeSvgAnimations` — Playwright's `animations: 'disabled'` does not reach SMIL |
| Theme | `localStorage.themeMode` seeded before boot, then asserted on `<html>` |
| "Now" | `page.clock.setFixedTime(FIXED_CLOCK)` before navigation |
| Dates, durations, run ids, version | found by shape (`VOLATILE_TEXT` in `pageShots.js`), replaced by one fixed string and masked. Replaced as well as masked, because a mask hides the text but not its width: a table column sized by a date moved a pixel between an evening and a morning run (`pinVolatileText.js`) |
| Which user's detail page | read from the deployment (alphabetically first), not hardcoded |
| Feature flags | capture against the stack `docker-compose.ci.yml` starts: it switches on `FEATURE_MATRIX_SHARING` and `FEATURE_CUSTOM_REPORTS`, and Admin shows a tab per switched-on feature |

## Where the baselines came from

`__screenshots__/provenance.json` records the build the pixels were captured
from and the image that rasterised them. It is written by the regenerating run,
not by hand, and the guard test checks it against what is on disk.

Slice 1's set was captured from **`main` before the token change**
(`30e0af40aa`), because a baseline captured after a refactor proves nothing
about that refactor. The UI under test is not always this checkout, so the
capture takes the commit from `SCREENSHOT_UI_COMMIT`:

```bash
# A second container serving the pre-change build, same database, port 3002:
docker run -d --name ia-baseline-web --network <stack>_default -p 127.0.0.1:3002:3001 \
  -e DATABASE_URL=… -e AUTH_ENABLED=false <stack>-web:latest
docker cp <pre-change build>/dist/. ia-baseline-web:/app/frontend/dist/

E2E_BASE_URL=http://localhost:3002 SCREENSHOT_UI_COMMIT=30e0af40aa… \
  npm run test:screenshots:update
```

## Regenerating

`npm run test:screenshots:update`, and nothing else — regenerating anywhere
other than the pinned image is what makes a baseline unreviewable.

Regenerate only when a change is **meant** to be visible. Review the resulting
PNG diff as you would review code: an unexplained pixel change is the signal
this suite exists to give.

## When a comparison fails

The run writes `expected` / `actual` / `diff` PNGs into
`app/ui/test-results/`, and the HTML report into `app/ui/playwright-report/`.
Open the report and compare side by side before assuming the baseline is stale.

## Proving stability

Two consecutive runs of an unchanged build must produce identical screenshots —
`npm run test:screenshots -- --runs 2`, with `retries: 0` so nothing papers over
a flake. For slice 1 that proof is recorded per criterion in
[`docs/ux/design-tokens-slice-1-acceptance.md`](../../../../docs/ux/design-tokens-slice-1-acceptance.md).

## Running it in CI

The Playwright E2E job of `.github/workflows/pr-integration.yml` runs
`npm run test:screenshots -- --runs 2` right after the demo data is loaded and
before the regular Playwright suite, which may change data. On failure the
`expected` / `actual` / `diff` PNGs are uploaded as the `visual-baselines`
artifact. The `ci-scripts` job in `.github/workflows/pr.yml` runs
`test/ci-scripts/test-screenshots-script.sh`, the self-test for
`scripts/screenshots.sh`.

CI compares against the stack `docker-compose.ci.yml` starts, so baselines
must be captured against that same configuration (see *Feature flags* above).
The two `admin-crawlers` baselines were first captured with matrix sharing off
and failed in CI on the extra *Shared Matrices* tab; they were replaced by the
images the CI job rendered in the pinned image.
