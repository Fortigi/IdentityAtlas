#!/usr/bin/env bash
# Run the visual baselines (#1893) inside the official Playwright image.
#
# Usage:
#   npm run test:screenshots                  # compare against the baselines
#   npm run test:screenshots -- --runs 2      # the two-run stability proof
#   npm run test:screenshots:update           # regenerate them + write provenance
#   npm run test:screenshots -- --grep matrix # any further args go to Playwright
#
# One command for a laptop and for CI, because the rendering environment IS the
# baseline: a screenshot only compares against another screenshot taken by the
# same rasteriser with the same fonts. The image tag is derived from
# app/ui/package-lock.json rather than written down here, so bumping
# @playwright/test cannot leave the baselines behind — and the regenerating run
# records the tag it used in provenance.json, which
# src/__tests__/screenshotBaselines.guard.test.js checks against the lockfile.
#
# Expects the Docker stack with the demo dataset loaded (E2E_BASE_URL, default
# http://localhost:3001).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UI_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$UI_DIR/../.." && pwd)"

BASE_URL="${E2E_BASE_URL:-http://localhost:3001}"
UPDATE=false
RUNS=1
PW_ARGS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --update|--update-snapshots) UPDATE=true; shift ;;
    --runs) RUNS="${2:?--runs needs a count}"; shift 2 ;;
    *) PW_ARGS+=("$1"); shift ;;
  esac
done

if [ "$UPDATE" = true ] && [ "$RUNS" -gt 1 ]; then
  echo "ERROR: --update regenerates the baselines, so --runs > 1 would compare them against themselves." >&2
  exit 2
fi

# The pinned environment: the image tag follows the locked @playwright/test, so
# the browser bundled in the image is the one this repo's Playwright drives.
PW_VERSION="$(node -p "require('$UI_DIR/package-lock.json').packages['node_modules/@playwright/test'].version")"
IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"

# A missing stack produces 14 identical failures and no useful signal; say so
# once instead. schemaReady, not just an open port — the API answers /health
# before the migrations have finished (see pr-integration.yml).
if ! curl -sf --max-time 10 "$BASE_URL/api/health" 2>/dev/null | grep -q '"schemaReady":true'; then
  echo "ERROR: no ready Identity Atlas at $BASE_URL (expected \"schemaReady\":true from /api/health)." >&2
  echo "       Start the stack and load the demo dataset first; see app/ui/e2e/screenshots/README.md." >&2
  exit 1
fi

run_suite() {
  # --user keeps the PNGs owned by the caller rather than by root; the image's
  # HOME is not writable for that user, and npx wants one.
  docker run --rm --network host \
    --user "$(id -u):$(id -g)" \
    -e HOME=/tmp \
    -e E2E_BASE_URL="$BASE_URL" \
    -v "$REPO_ROOT:/work" -w /work/app/ui \
    "$IMAGE" \
    npx playwright test --config=playwright.screenshots.config.js "$@"
}

echo "Visual baselines: $IMAGE against $BASE_URL"

if [ "$UPDATE" = true ]; then
  run_suite --update-snapshots "${PW_ARGS[@]+"${PW_ARGS[@]}"}"
  # Which build the pixels came from is the whole review question for a
  # baseline, so the regenerating run records it instead of asking whoever
  # regenerated to remember. SCREENSHOT_UI_COMMIT names the commit the UI UNDER
  # TEST was built from when that is not this checkout (slice 1 captured the
  # pre-token-change build of main).
  UI_COMMIT="${SCREENSHOT_UI_COMMIT:-$(git -C "$REPO_ROOT" rev-parse HEAD)}"
  IMAGE="$IMAGE" UI_COMMIT="$UI_COMMIT" \
  UI_SUBJECT="$(git -C "$REPO_ROOT" log -1 --format=%s "$UI_COMMIT")" \
  node -e '
    const fs = require("fs"), path = require("path");
    const dir = path.join(process.argv[1], "e2e/screenshots/__screenshots__");
    const baselines = fs.readdirSync(path.join(dir, "baselines.spec.js"))
      .filter(f => f.endsWith(".png")).sort();
    fs.writeFileSync(path.join(dir, "provenance.json"), JSON.stringify({
      _comment: "Written by app/ui/scripts/screenshots.sh --update. The build the baselines were captured from, and the image that rasterised them.",
      uiCommit: process.env.UI_COMMIT,
      uiCommitSubject: process.env.UI_SUBJECT,
      playwrightImage: process.env.IMAGE,
      baselines,
    }, null, 2) + "\n");
  ' "$UI_DIR"
  echo "Wrote e2e/screenshots/__screenshots__/provenance.json (UI build $UI_COMMIT)"
else
  for i in $(seq 1 "$RUNS"); do
    [ "$RUNS" -gt 1 ] && echo "── run $i/$RUNS ──"
    run_suite "${PW_ARGS[@]+"${PW_ARGS[@]}"}"
  done
fi
