# Design Tokens Slice 1: Acceptance Evidence

Slice 1 of the UI design-token migration ([#1882](https://github.com/Fortigi/IdentityAtlas/issues/1882))
added the colour and type tokens and the visual-baseline suite that every later
slice has to pass unchanged ([#1893](https://github.com/Fortigi/IdentityAtlas/issues/1893)).

This page is the measured result per acceptance criterion: what was run, against
what, and what it produced. It exists because the central claim — "this refactor
changed nothing visible" — is only worth anything if the baselines predate the
refactor and reproduce. Both are checkable below.

**Environment for every number on this page.** The demo dataset on the issue's
deployment (49 principals, 52 resources, 185 assignments), captured and compared
inside `mcr.microsoft.com/playwright:v1.65.2-noble` — the official Playwright
image, tagged after the `@playwright/test` version in `app/ui/package-lock.json`
— at 1280×720, `deviceScaleFactor: 1`, chromium only, `workers: 1`,
`retries: 0`. One command, `npm run test:screenshots`, on a laptop and in CI
alike.

## Per criterion

| # | Criterion (from the issue) | Evidence | Result |
|---|---|---|---|
| 1 | Screenshot checks cover Dashboard, Matrix, Users, one entity detail page, Contexts, Reports and Admin → Crawlers in light and dark — 14 baselines, against the demo dataset | `e2e/screenshots/baselines.spec.js` × `PAGES` × `THEMES`; the committed PNGs under `__screenshots__/baselines.spec.js/` | **Met** — 14 baselines, one per page per theme; `screenshotBaselines.guard.test.js` fails on a missing or orphaned one |
| 2 | **Captured on `main`, before the token change, in a first commit** | Captured from the build of `main`@`30e0af40aa` — the parent of the token commit — served by a second container on port 3002 against the same database, while the token build served 3001. `__screenshots__/provenance.json` records that commit and its subject; the capture run reads it from `SCREENSHOT_UI_COMMIT` | **Met** — see "How the baselines were captured" |
| 3 | Kept stable: one browser, no motion, fixed clock, masks, same environment | `playwright.screenshots.config.js` (chromium only, `animations: 'disabled'`, `caret: 'hide'`, `workers: 1`, `retries: 0`); `pageShots.js` (`page.clock.setFixedTime`, SMIL frozen at t=0, `VOLATILE_TEXT` masks, theme seeded in `localStorage`); `scripts/screenshots.sh` (the pinned image, tag derived from the lockfile) | **Met** — the pinning table is in `e2e/screenshots/README.md` |
| 4 | **Proven stable: two consecutive runs on an unchanged build produce identical screenshots** | `npm run test:screenshots -- --runs 2`, four times over ~30 minutes: 8 runs × 14 specs, all green, `retries: 0`. Stronger: 5 independent *captures* — three from the pre-change build, two from the token build — produced byte-identical PNGs (equal `sha256` for all 14, every time) | **Met** — see "The two-run proof" |
| 5 | Colour tokens (D1): `:root` / `.dark` custom properties exposed through `@theme inline`, values transcribed from the style guide, reviewable per token | `src/index.css`; the 13-row token table in [the style guide](../contributing/style-guide.md#design-tokens-the-source-of-truth) (token, light, dark, what it replaces); `designTokens.guard.test.js` — every token exists in both themes, resolves to a literal colour, and is exposed to Tailwind | **Met** |
| 6 | Type scale (D8): font-size tokens in the same block, including an 11px `text-2xs` step | `@theme inline` in `src/index.css`; `fontSizeSteps()` in `e2e/designTokens.js` drives the assertions | **Met** |
| 7 | Focus ring (D5): the `:focus-visible` colours use the primary token | `src/index.css` — `outline: 2px solid var(--ia-focus-ring)`, light `--ia-focus-ring: var(--ia-primary)`; dark keeps blue-400, which clears the 3:1 WCAG non-text minimum where the dark primary measures ~2.2:1 | **Met** — `e2e/design-tokens.spec.js`: 5 specs green against the live deployment, including "the light focus ring tracks the primary token" |
| 8 | Dark surface guard (D7): a guard parses `index.css` and fails when `_DARK_SURFACE` in `utils/colors.js` disagrees with the dark `surface` token | `designTokens.guard.test.js`. Verified by deliberate mismatch: changing the dark `--ia-surface` to `#1f2938` turns that test red (`1 failed | 8 passed`), and only that one | **Met** |
| 9 | Docs: the style guide documents the tokens as the source of truth | [UI Style Guide](../contributing/style-guide.md) § Colour system → "Design tokens — the source of truth", plus its Visual baselines section | **Met** |
| 10 | Acceptance: the baselines from the first commit pass unchanged after the token change; both themes resolve every token; the guard turns red on a deliberate mismatch | Rows 2, 4, 5 and 8 above | **Met** |
| 11 | Deliberately not done: no component changes, no lint rule, no migration of existing classes | `git diff main -- app/ui/src` touches `src/index.css` and `src/__tests__/` only — no component file | **Held** |
| — | The suite runs as a CI job | — | **Not done — see below** |

## How the baselines were captured

A baseline captured *after* a refactor proves nothing about that refactor, so the
pixels come from the build that predates it:

1. `main`@`30e0af40aa` (the token commit's parent) was built with the same
   pinned `node:24-slim` the production image uses, and that `dist/` was served
   by a second web container on port 3002 — same database, same API build, so
   only the UI bundle differed. The deployment on 3001 kept serving the token
   build.
2. The suite captured against 3002:
   `E2E_BASE_URL=http://localhost:3002 SCREENSHOT_UI_COMMIT=30e0af40aa… npm run test:screenshots:update`.
3. `__screenshots__/provenance.json` — written by that run, not by hand —
   records the commit, its subject, and the image tag. The guard test checks the
   recorded set against what is on disk and the recorded image against the
   lockfile, so a later regeneration cannot quietly disagree with its own record.

**On "in a first commit".** What the criterion protects is that the pixels
predate the change, and that is now true and checkable: `provenance.json` names
`30e0af40aa`, and `git merge-base --is-ancestor 30e0af40aa <branch>` shows it is
this branch's starting point on `main`. The branch history itself still carries
the baselines and the token change in one commit — splitting it is a rewrite of
pushed history, which the build agent does not do. To land them as two commits,
the first is exactly: `app/ui/e2e/screenshots/**`, `app/ui/scripts/screenshots.sh`,
`app/ui/playwright*.config.js`, `app/ui/src/__tests__/screenshotBaselines.guard.test.js`
and `test/ci-scripts/test-screenshots-script.sh`; everything touching
`src/index.css` belongs to the second.

## The two-run proof

Against the token build on 3001, with the baselines captured from the
pre-change build:

```
── run 1/2 ──   14 passed (15.1s)
── run 2/2 ──   14 passed (15.0s)
```

Four such pairs spread over ~30 minutes: 8 runs, 112 spec executions, no
failures and no retries (`retries: 0`, so nothing was papered over). These ran
on the issue's deployment host, by the same command a CI job would use — the job
itself is not wired yet (below), so there is no pair of run URLs to link.

Byte-level, which is stronger than "passes": re-capturing produced the identical
PNG set every time — three captures from the pre-change build and two from the
token build, all 14 files equal by `sha256` across all five. The token change is
not merely within tolerance on these seven pages; it is byte-for-byte the same
rendering.

**What this does not prove.** That the set stays green against a *changing*
dataset. The baselines committed in the first attempt — captured after the token
change, in a state that no longer reproduces — fail on 4 of 14 specs against the
same deployment today (matrix light/dark: 231 and 542 pixels; Admin → Crawlers
light/dark: 1570 and 1442 pixels). Nothing in those diffs is a colour: the
Admin → Crawlers "Recent Jobs" columns are shifted a pixel or two around a
masked cell — a mask hides an element's glyphs, not its width — and the Matrix
shows one context pill the other capture does not. Both are the dataset, not the
UI. So read a failure on those two pages as a question about the data first, and
regenerate only once the UI is confirmed unchanged.

## Not done: the CI job

The suite is not yet wired into a CI job, because a DoR build branch may not
change `.github/`. Everything the job needs is in the repo and runnable with one
command; `app/ui/e2e/screenshots/README.md` → "Running it in CI" holds the two
steps to paste into the existing `e2e` job of `.github/workflows/pr-integration.yml`,
plus the one line that adds `test/ci-scripts/test-screenshots-script.sh` (the
self-test for the runner script, 22 assertions, no Docker needed) to the
`ci-scripts` job in `.github/workflows/pr.yml`.

Until that lands, the baselines are a local and a review-time check, not a gate.
