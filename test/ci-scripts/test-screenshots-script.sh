#!/usr/bin/env bash
# Unit tests for app/ui/scripts/screenshots.sh — the one entry point that runs
# the visual baselines (#1893) inside the official Playwright image.
#
# What these pin, and why each one is a way the suite can lie:
#   • the image tag is DERIVED from package-lock.json. A hardcoded tag drifts
#     away from the @playwright/test the suite actually runs, and then the
#     baselines were rasterised by a browser nobody runs any more;
#   • `--update` with `--runs > 1` is refused — the second run would compare
#     freshly written baselines against themselves and report "stable";
#   • a stack that is not ready fails ONCE with a readable message instead of
#     14 screenshot failures that read like real visual regressions;
#   • `--runs N` really runs the suite N times (the stability proof is "two
#     consecutive runs", so a loop that runs once would silently weaken it);
#   • a regenerating run records the build it captured from, honouring
#     SCREENSHOT_UI_COMMIT — which is what makes "captured from main, before
#     the token change" checkable rather than claimed.
#
# The script is run against a throwaway tree (its own copy, a fake
# package-lock, a git repo of one commit) with docker/curl faked on PATH, so
# nothing here needs Docker or touches the real baselines.
#
# Usage: bash test/ci-scripts/test-screenshots-script.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPT="$REPO_ROOT/app/ui/scripts/screenshots.sh"

PASS=0
FAIL=0
assert() {
  local desc="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    echo "  PASS  $desc"; PASS=$((PASS + 1))
  else
    echo "  FAIL  $desc"; echo "        expected: $expected"; echo "        actual:   $actual"; FAIL=$((FAIL + 1))
  fi
}
has() { case "$2" in *"$1"*) echo yes ;; *) echo no ;; esac; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# ── A throwaway repo: the script under test, a lockfile pinning a version that
#    is deliberately NOT the real one, and the snapshot folder it writes into.
mkdir -p "$TMP/repo/app/ui/scripts" "$TMP/repo/app/ui/e2e/screenshots/__screenshots__/baselines.spec.js"
cp "$SCRIPT" "$TMP/repo/app/ui/scripts/screenshots.sh"
cat > "$TMP/repo/app/ui/package-lock.json" <<'EOF'
{ "packages": { "node_modules/@playwright/test": { "version": "9.9.9" } } }
EOF
: > "$TMP/repo/app/ui/e2e/screenshots/__screenshots__/baselines.spec.js/dashboard-light.png"
: > "$TMP/repo/app/ui/e2e/screenshots/__screenshots__/baselines.spec.js/dashboard-dark.png"

git -C "$TMP/repo" init -q
git -C "$TMP/repo" -c user.email=t@t -c user.name=t commit -q --allow-empty -m "fixture head"
HEAD_SHA="$(git -C "$TMP/repo" rev-parse HEAD)"

# ── Fakes. docker records each invocation's arguments, one run per line; curl
#    answers the readiness probe with whatever $FAKE_HEALTH holds.
mkdir -p "$TMP/bin"
cat > "$TMP/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$DOCKER_LOG"
EOF
cat > "$TMP/bin/curl" <<'EOF'
#!/usr/bin/env bash
[ -n "${FAKE_HEALTH:-}" ] || exit 7
echo "$FAKE_HEALTH"
EOF
chmod +x "$TMP/bin/docker" "$TMP/bin/curl"
export PATH="$TMP/bin:$PATH"
export DOCKER_LOG="$TMP/docker.log"
export FAKE_HEALTH='{"status":"ok","schemaReady":true}'

run() { : > "$DOCKER_LOG"; bash "$TMP/repo/app/ui/scripts/screenshots.sh" "$@" 2>&1; }

echo "test-screenshots-script.sh"

# ── 1. A compare run: pinned image derived from the lockfile, dedicated config.
out="$(run)"; rc=$?
assert "compare run exits 0"                     "0"   "$rc"
assert "image tag comes from package-lock"       "yes" "$(has 'mcr.microsoft.com/playwright:v9.9.9-noble' "$(cat "$DOCKER_LOG")")"
assert "runs the screenshots config"             "yes" "$(has '--config=playwright.screenshots.config.js' "$(cat "$DOCKER_LOG")")"
assert "mounts the repo root"                    "yes" "$(has "$TMP/repo:/work" "$(cat "$DOCKER_LOG")")"
assert "does not regenerate on a compare run"    "no"  "$(has '--update-snapshots' "$(cat "$DOCKER_LOG")")"
assert "announces image + target"                "yes" "$(has 'http://localhost:3001' "$out")"

# ── 2. The stability proof really runs the suite twice.
run --runs 2 > /dev/null
assert "--runs 2 invokes the suite twice"        "2"   "$(wc -l < "$DOCKER_LOG" | tr -d ' ')"

# ── 3. Refusals: nothing may be reported as proven that was not measured.
set +e
out="$(run --update --runs 2)"; rc=$?
set -e
assert "--update with --runs > 1 is refused"     "2"   "$rc"
assert "  … and says why"                        "yes" "$(has 'compare them against themselves' "$out")"
assert "  … and never starts a run"              "0"   "$(wc -l < "$DOCKER_LOG" | tr -d ' ')"

set +e
out="$(FAKE_HEALTH='' run)"; rc=$?
set -e
assert "an unreachable stack fails once"         "1"   "$rc"
assert "  … with a message naming the URL"       "yes" "$(has 'no ready Identity Atlas at http://localhost:3001' "$out")"
assert "  … and never starts a run"              "0"   "$(wc -l < "$DOCKER_LOG" | tr -d ' ')"

set +e
out="$(FAKE_HEALTH='{"status":"ok","schemaReady":false}' run)"; rc=$?
set -e
assert "a stack still migrating fails too"       "1"   "$rc"

# ── 4. E2E_BASE_URL reaches both the probe and the container (this is how the
#       baselines were captured from a second container serving another build).
out="$(E2E_BASE_URL=http://localhost:3002 run)"
assert "base URL is forwarded to the container"  "yes" "$(has 'E2E_BASE_URL=http://localhost:3002' "$(cat "$DOCKER_LOG")")"
assert "base URL is reported"                    "yes" "$(has 'http://localhost:3002' "$out")"

# ── 5. Regenerating records provenance — the captured build, not the checkout.
PROV="$TMP/repo/app/ui/e2e/screenshots/__screenshots__/provenance.json"
run --update > /dev/null
assert "--update regenerates"                    "yes" "$(has '--update-snapshots' "$(cat "$DOCKER_LOG")")"
assert "provenance names the image used"         "mcr.microsoft.com/playwright:v9.9.9-noble" \
       "$(node -p "require('$PROV').playwrightImage")"
assert "provenance defaults to the checkout"     "$HEAD_SHA" "$(node -p "require('$PROV').uiCommit")"
assert "provenance lists the baselines on disk"  "dashboard-dark.png,dashboard-light.png" \
       "$(node -p "require('$PROV').baselines.join(',')")"

rm -f "$PROV"
SCREENSHOT_UI_COMMIT="$HEAD_SHA" run --update > /dev/null
assert "SCREENSHOT_UI_COMMIT is recorded"        "$HEAD_SHA" "$(node -p "require('$PROV').uiCommit")"
assert "  … with that commit's subject"          "fixture head" "$(node -p "require('$PROV').uiCommitSubject")"

echo
echo "  $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
