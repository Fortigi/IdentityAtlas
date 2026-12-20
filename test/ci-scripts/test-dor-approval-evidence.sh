#!/usr/bin/env bash
# Tests for .github/scripts/dor_approval_evidence.sh — when may a retried build skip the value gate?
#
# The regression (#1995): a build that parked for want of a sidekick came back in a new workflow
# run, and the Environment approval a human had given belonged to the old one. Every park asked for
# approval again.
#
# The fix lets a retry through only on PROOF: an earlier build-agent run holding a passed gate job
# named for this issue and this spec, with an approved build-approval review. The inputs here are
# chosen to be the near-misses that a looser check lets through: the right run for ANOTHER issue, the
# right job still waiting, a pointer to some other workflow's run, an approval of a different
# environment, a rejected review, an unreadable API. Each must end at the human gate.
#
# `gh` is a stub that serves JSON fixtures and runs the script's REAL --jq programs through jq.
#
# Usage: bash test/ci-scripts/test-dor-approval-evidence.sh

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPT="$REPO_ROOT/.github/scripts/dor_approval_evidence.sh"
AGENT="$REPO_ROOT/.github/workflows/dor-build-agent.yml"
[ -f "$SCRIPT" ] || { echo "missing $SCRIPT" >&2; exit 1; }

PASS=0; FAIL=0
assert() {
  local desc="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    echo "  PASS  $desc"; PASS=$((PASS + 1))
  else
    echo "  FAIL  $desc"; echo "        expected: $expected"; echo "        actual:   $actual"; FAIL=$((FAIL + 1))
  fi
}

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
FIX="$TMP/fix"; mkdir -p "$FIX" "$TMP/bin"
cat > "$TMP/bin/gh" <<'STUB'
#!/usr/bin/env bash
# gh api <path> [--paginate] --jq <program>  → the fixture for that path, through the real program.
path="$2"; prog="."; prev=""
for a in "$@"; do [ "$prev" = "--jq" ] && prog="$a"; prev="$a"; done
id="$(printf '%s' "$path" | sed -n 's#.*/actions/runs/\([0-9]*\).*#\1#p')"
case "$path" in
  */issues/*/comments)        f="comments.json" ;;
  */actions/runs/*/jobs*)     f="run-$id-jobs.json" ;;
  */actions/runs/*/approvals) f="run-$id-approvals.json" ;;
  */actions/runs/*)           f="run-$id.json" ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
[ -f "$FIX/$f" ] || exit 1
jq -r "$prog" "$FIX/$f" | tr -d '\r'
exit "${PIPESTATUS[0]}"
STUB
chmod +x "$TMP/bin/gh"
export PATH="$TMP/bin:$PATH" FIX REPO=Fortigi/IdentityAtlas GH_TOKEN=stub

ev() { bash "$SCRIPT" "$@"; }

echo "DoR approval evidence — a retry of an approved spec does not ask again"
echo

# ── digest: what the approver agreed to ─────────────────────────────────────
spec() {  # $1 file  $2 number  $3 body  $4… comments as "login|body"
  local f="$1" n="$2" b="$3"; shift 3
  local c; c="$(for x in "$@"; do jq -cn --arg l "${x%%|*}" --arg b "${x#*|}" '{author:{login:$l},createdAt:"t",body:$b}'; done | jq -cs .)"
  jq -cn --argjson n "$n" --arg b "$b" --argjson c "$c" \
    '{number:$n,title:"Slice 6",body:$b,author:{login:"taeke"},labels:[{name:"ready-to-build"}],comments:$c,trust:{omittedComments:0}}' > "$f"
}
CERT='github-actions[bot]|# DoR review — CERTIFIED <!-- dor-agent-comment route:state:awaiting-approval -->'
spec "$TMP/a.json" 1905 "the body" "$CERT" "taeke|use the palette file"
D="$(ev digest "$TMP/a.json")"
assert "a digest is 32 hex characters" "true" "$([[ "$D" =~ ^[0-9a-f]{32}$ ]] && echo true || echo false)"

# The retries themselves write these. If they moved the digest, no retry could ever match.
spec "$TMP/b.json" 1905 "the body" "$CERT" "taeke|use the palette file" \
  'github-actions[bot]|⏸️ **Waiting for a free sidekick**' 'fortigi-dor-bot[bot]|▶️ Capacity check — re-dispatching' \
  'github-actions[bot]|✅ Value gate passed by @wim <!-- dor-approval run=111 digest=abc -->'
assert "the pipeline's own pause / resume / gate comments do not change it" "$D" "$(ev digest "$TMP/b.json")"

jq '.labels = [{name:"dor-paused"},{name:"sk:sk7"}] | .trust.omittedComments = 4' "$TMP/a.json" > "$TMP/l.json"
assert "nor do labels, or comments the spec filter already dropped" "$D" "$(ev digest "$TMP/l.json")"

spec "$TMP/c.json" 1905 "the body, edited" "$CERT" "taeke|use the palette file"
assert "an edited issue body changes it" "false" "$([ "$(ev digest "$TMP/c.json")" = "$D" ] && echo true || echo false)"

spec "$TMP/d.json" 1905 "the body" "$CERT" "taeke|use the palette file" "wim|also change the login page"
assert "a new comment by a person changes it (the build reads it as spec)" "false" \
  "$([ "$(ev digest "$TMP/d.json")" = "$D" ] && echo true || echo false)"

spec "$TMP/e.json" 1905 "the body" "${CERT/CERTIFIED/CERTIFIED (revised)}" "taeke|use the palette file"
assert "a re-certified spec changes it" "false" "$([ "$(ev digest "$TMP/e.json")" = "$D" ] && echo true || echo false)"

spec "$TMP/f.json" 1904 "the body" "$CERT" "taeke|use the palette file"
assert "the same text on ANOTHER issue is a different digest" "false" \
  "$([ "$(ev digest "$TMP/f.json")" = "$D" ] && echo true || echo false)"

printf 'not json' > "$TMP/bad.json"
assert "an unreadable spec gives no digest (never the hash of nothing)" "" "$(ev digest "$TMP/bad.json" 2>/dev/null || true)"
: > "$TMP/empty.json"
assert "…and neither does an empty one" "" "$(ev digest "$TMP/empty.json" 2>/dev/null || true)"

# ── verify: proof, or the human gate ────────────────────────────────────────
days_ago() { date -u -d "$1 days ago" +%Y-%m-%dT%H:%M:%SZ; }
reset() { rm -f "$FIX"/*; }
pointer() {  # $@ = "run digest" pairs → the issue's comments, newest last
  for p in "$@"; do
    jq -cn --arg b "✅ Value gate passed by @wim

<!-- dor-approval run=${p%% *} digest=${p#* } -->" '{user:{login:"github-actions[bot]",type:"Bot"},body:$b}'
  done | jq -cs '[{user:{login:"taeke",type:"User"},body:"please build"}] + .' > "$FIX/comments.json"
}
run() {  # $1 id  [$2 path  $3 event  $4 repo  $5 branch]
  jq -cn --arg p "${2:-.github/workflows/dor-build-agent.yml}" --arg e "${3:-issues}" \
         --arg r "${4:-Fortigi/IdentityAtlas}" --arg b "${5:-main}" \
    '{path:$p,event:$e,head_branch:$b,repository:{full_name:$r}}' > "$FIX/run-$1.json"
}
jobs() {  # $1 id  $2 gate job name  $3 conclusion ('' = still waiting)  $4 days ago it completed
  jq -cn --arg n "$2" --arg c "${3-success}" --arg t "$(days_ago "${4:-2}")" \
    '{jobs:[{name:"authorize",conclusion:"success",completed_at:$t},
            {name:$n,conclusion:(if $c == "" then null else $c end),completed_at:$t}]}' > "$FIX/run-$1-jobs.json"
}
approvals() {  # $1 id  $2 state  $3 environment  $4 login
  jq -cn --arg s "${2:-approved}" --arg e "${3:-build-approval}" --arg u "${4-wim}" \
    '[{state:$s,environments:[{name:$e}],user:{login:$u}}]' > "$FIX/run-$1-approvals.json"
}
good() { run "$1"; jobs "$1" "gate #1905 spec $D"; approvals "$1"; }

reset; pointer "111 $D"; good 111
assert "the same spec, approved in an earlier run → the approval carries over, with who and where" \
  "reuse wim 111" "$(ev verify 1905 "$D")"

reset; pointer "111 $D"; good 111
assert "a CHANGED spec finds no approval" "gate" "$(ev verify 1905 "$(ev digest "$TMP/c.json")" | cut -d' ' -f1)"

reset; printf '[{"user":{"login":"taeke","type":"User"},"body":"please build"}]' > "$FIX/comments.json"; good 111
assert "no pointer (an approval from before this existed) → the human gate" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"

# Replay across issues: #1904's approved run, pointed at from #1905.
reset; pointer "111 $D"; run 111; jobs 111 "gate #1904 spec $D"; approvals 111
assert "a run that approved ANOTHER issue proves nothing here" \
  "gate run 111 holds no passed gate for #1905 with this spec" "$(ev verify 1905 "$D")"

reset; pointer "111 $D"; run 111; jobs 111 "gate #1905 spec 0123456789abcdef0123456789abcdef"; approvals 111
assert "a run that approved a DIFFERENT spec of this issue proves nothing" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"

reset; pointer "111 $D"; run 111; jobs 111 "gate #1905 spec $D" ""; approvals 111
assert "a gate still waiting for its approval is not a passed gate" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"

reset; pointer "111 $D"; run 111; jobs 111 "gate #1905 spec $D" failure; approvals 111
assert "…nor is one that failed" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"

reset; pointer "111 $D"; run 111 .github/workflows/pr.yml; jobs 111 "gate #1905 spec $D"; approvals 111
assert "a job with the right name in ANOTHER workflow is not proof" \
  "gate run 111 is not a build-agent run of this repository" "$(ev verify 1905 "$D")"

reset; pointer "111 $D"; run 111 .github/workflows/dor-build-agent.yml workflow_dispatch; jobs 111 "gate #1905 spec $D"; approvals 111
assert "…nor in a build-agent run that an issue did not start" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"

reset; pointer "111 $D"; run 111 .github/workflows/dor-build-agent.yml issues Fortigi/IdentityAtlas some-branch; jobs 111 "gate #1905 spec $D"; approvals 111
assert "…nor in one that did not run the default branch's workflow" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"

reset; pointer "111 $D"; run 111; jobs 111 "gate #1905 spec $D"; printf '[]' > "$FIX/run-111-approvals.json"
assert "a passed gate with no approval behind it (the environment lost its reviewers) → the human gate" \
  "gate run 111 has no approved build-approval review" "$(ev verify 1905 "$D")"

reset; pointer "111 $D"; run 111; jobs 111 "gate #1905 spec $D"; approvals 111 rejected
assert "a REJECTED review is not an approval" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"

reset; pointer "111 $D"; run 111; jobs 111 "gate #1905 spec $D"; approvals 111 approved release-automation
assert "an approval of a different environment is not this gate's" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"

reset; pointer "111 $D"; run 111; jobs 111 "gate #1905 spec $D" success 31; approvals 111
assert "an approval older than 30 days has expired" \
  "gate the approval in run 111 is older than 30 days" "$(ev verify 1905 "$D")"
assert "…unless the limit is raised" "reuse wim 111" "$(DOR_APPROVAL_MAX_AGE_DAYS=45 ev verify 1905 "$D")"

reset; pointer "111 $D"; good 111; rm "$FIX/run-111-approvals.json"
assert "approvals that cannot be read → the human gate" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"
reset; pointer "111 $D"; good 111; rm "$FIX/run-111-jobs.json"
assert "jobs that cannot be read → the human gate" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"
reset; pointer "111 $D"
assert "a pointer to a run that does not exist → the human gate" "gate" "$(ev verify 1905 "$D" | cut -d' ' -f1)"
reset
assert "comments that cannot be read → the human gate" "gate the issue's comments could not be read" "$(ev verify 1905 "$D")"

# Two parks, two approvals: the newest run is tried first, an unusable one does not hide a good one.
reset; pointer "111 $D" "222 $D"; good 111; run 222; jobs 222 "gate #1905 spec $D" ""; approvals 222
assert "an older valid approval still counts when the newest pointer leads nowhere" "reuse wim 111" "$(ev verify 1905 "$D")"
reset; pointer "111 $D" "222 $D"; good 111; good 222; approvals 222 approved build-approval taeke
assert "with two valid approvals the newest one is named" "reuse taeke 222" "$(ev verify 1905 "$D")"

reset; pointer "111 $D"; good 111
assert "a digest that is not a digest is refused before anything is read" "gate no spec digest could be computed" "$(ev verify 1905 "")"
assert "…and so is an issue number that is not a number" "gate the issue number is not a number" "$(ev verify '1905 or 1' "$D")"
assert "verify never fails the job: every answer exits 0" "0" "$(ev verify 1905 "" >/dev/null; echo $?)"

# ── Wiring ──────────────────────────────────────────────────────────────────
job_body() { awk -v want="  $2:" '$0 == want { inside = 1; next } inside && /^  [a-zA-Z_-]+:/ { exit } inside { print }' "$1"; }
gate="$(job_body "$AGENT" gate)"; policy="$(job_body "$AGENT" policy)"

# The name in the YAML and the name verify looks for are two spellings of one thing.
yaml_name="$(printf '%s\n' "$gate" | sed -n 's/^    name: "\(.*\)"$/\1/p' \
  | sed -e 's/\${{ github.event.issue.number }}/1905/' -e "s/\${{ needs.policy.outputs.spec_digest || 'unknown' }}/$D/")"
assert "the gate job is named the way the evidence check looks for it" "$(ev gate-name 1905 "$D")" "$yaml_name"
assert "the gate job still holds the build-approval environment" "true" \
  "$(printf '%s' "$gate" | grep -qE '^ +environment: build-approval' && echo true || echo false)"
assert "the gate job leaves the pointer to its own run" "true" \
  "$(printf '%s' "$gate" | grep -q 'dor-approval run=%s digest=%s' && echo true || echo false)"
assert "the policy job may read earlier runs" "true" \
  "$(printf '%s' "$policy" | grep -qE '^ +actions: read' && echo true || echo false)"
assert "the policy job digests the same trusted spec the build reads" "true" \
  "$(printf '%s' "$policy" | grep -q 'dor_approval_evidence.sh digest /tmp/spec.json' && echo true || echo false)"
assert "an issue that is already built never reuses an approval" "true" \
  "$(printf '%s' "$policy" | grep -q '\*" build-done "\*|\*" awaiting-merge "\*) *verdict="gate' && echo true || echo false)"
reuse_line="$(printf '%s\n' "$policy" | grep -n 'if \[ "\$REUSE" = "true" \]' | head -1 | cut -d: -f1)"
auto_line="$(printf '%s\n' "$policy" | grep -n '\[ "\$AUTOBUILD" = "true" \] || no' | head -1 | cut -d: -f1)"
assert "a carried-over approval does not depend on the autonomous-bug switch" "true" \
  "$([ -n "$reuse_line" ] && [ -n "$auto_line" ] && [ "$reuse_line" -lt "$auto_line" ] && echo true || echo false)"
assert "the notice and the gate are both skipped when the approval carries over" "2" \
  "$(grep -c "needs.authorize.outputs.is-member == 'true' && needs.policy.outputs.auto != 'true'" "$AGENT")"

echo
echo "  $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
