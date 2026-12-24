#!/usr/bin/env bash
# Tests that a DoR build branches from main as it is when the build starts, not as it was when the run
# was created (#2044).
#
# actions/checkout pins refs/remotes/origin/main to the run's event commit. The build job parks on the
# build-approval environment first, so by the time it runs, main has often moved on. refresh_main must
# bring origin/main up to date, and the flow must call it before it decides to resume or branches.
#
# Real git repositories, no network, no tokens.
#
# Usage: bash test/ci-scripts/test-dor-fresh-base.sh

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LIB="$REPO_ROOT/.github/scripts/dor_build_lib.sh"
FLOW="$REPO_ROOT/.github/scripts/dor_build_flow.sh"

PASS=0; FAIL=0
assert() {
  local desc="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    echo "  PASS  $desc"; PASS=$((PASS + 1))
  else
    echo "  FAIL  $desc"; echo "        expected: $expected"; echo "        actual:   $actual"; FAIL=$((FAIL + 1))
  fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export GIT_CONFIG_GLOBAL="$TMP/gitconfig" GIT_CONFIG_NOSYSTEM=1
git config --global user.email t@example.com
git config --global user.name Test
git config --global core.autocrlf false
git config --global init.defaultBranch main

# ── Fixture: origin's main moves on after the run's checkout pinned the old commit ───────────────────
git init --quiet --bare "$TMP/origin.git"
SEED="$TMP/seed"
git init --quiet "$SEED"
commit() { printf '%s\n' "$1" > "$SEED/f.txt"; git -C "$SEED" add f.txt; git -C "$SEED" commit --quiet -m "$1"; }
commit at-run-creation
OLD="$(git -C "$SEED" rev-parse HEAD)"
git -C "$SEED" push --quiet "$TMP/origin.git" HEAD:refs/heads/main

# What actions/checkout leaves: origin/main at the event commit, a detached HEAD on it.
WORK="$TMP/work"
git init --quiet "$WORK"
git -C "$WORK" remote add origin "$TMP/origin.git"
git -C "$WORK" fetch --quiet origin "+$OLD:refs/remotes/origin/main"
git -C "$WORK" checkout --quiet --detach "$OLD"

commit merged-while-parked
NEW="$(git -C "$SEED" rev-parse HEAD)"
git -C "$SEED" push --quiet "$TMP/origin.git" HEAD:refs/heads/main

# ── refresh_main, as the library ships it ─────────────────────────────────────────────────────────────
fn="$(awk '/^refresh_main\(\) \{/{f=1} f{print} f&&/^\}/{exit}' "$LIB")"
assert "the library defines refresh_main" yes "$([ -n "$fn" ] && echo yes || echo no)"
eval "$fn"

assert "before: origin/main is the commit the run was created on" "$OLD" "$(git -C "$WORK" rev-parse origin/main)"
export WORK
refresh_main
assert "after refresh_main: origin/main is main as it is now" "$NEW" "$(git -C "$WORK" rev-parse origin/main)"

# Without remote.origin.fetch (some checkouts don't write one) the explicit refspec still updates it.
commit merged-later
NEWER="$(git -C "$SEED" rev-parse HEAD)"
git -C "$SEED" push --quiet "$TMP/origin.git" HEAD:refs/heads/main
git -C "$WORK" config --unset-all remote.origin.fetch
refresh_main
assert "refresh_main updates origin/main without a configured fetch refspec" "$NEWER" "$(git -C "$WORK" rev-parse origin/main)"

# A fetch that fails returns non-zero, so the flow can say so.
git -C "$WORK" remote set-url origin "$TMP/missing.git"
assert "refresh_main fails when origin cannot be reached" fail "$(refresh_main 2>/dev/null && echo ok || echo fail)"

# ── The flow calls it before the resume check and before it branches from origin/main ─────────────────
line_of() { grep -nF -- "$1" "$FLOW" | head -1 | cut -d: -f1; }
call="$(line_of 'refresh_main ||')"
resume="$(line_of 'git rev-parse --verify -q "origin/$BRANCH"')"
branch="$(line_of 'git checkout -B "$BRANCH" origin/main')"
assert "the flow calls refresh_main" yes "$([ -n "$call" ] && echo yes || echo no)"
assert "refresh_main runs before the resume check" yes "$([ -n "$call" ] && [ -n "$resume" ] && [ "$call" -lt "$resume" ] && echo yes || echo no)"
assert "refresh_main runs before the branch is created" yes "$([ -n "$call" ] && [ -n "$branch" ] && [ "$call" -lt "$branch" ] && echo yes || echo no)"

echo
echo "  $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
