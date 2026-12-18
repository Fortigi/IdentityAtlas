#!/usr/bin/env bash
# Has a human already passed the value gate for EXACTLY this spec? (#1995)
#
# A GitHub Environment approval belongs to one workflow run. A build that parks (no free sidekick,
# usage limit) is re-dispatched by re-applying `ready-to-build`, which starts a NEW run — and the
# approval was gone with the old one. Every park cost a fresh human approval: twelve builds parked
# twice in two days and asked for thirty-five.
#
# What counts as proof, and what does not:
#   - PROOF is a job in an earlier run of dor-build-agent.yml whose NAME is
#     "gate #<issue> spec <digest>" and whose conclusion is success, in a run that carries an approved
#     `build-approval` review. The name is set by the workflow on the default branch from the event's
#     own issue number and the digest computed in that run; nothing an issue participant can write
#     changes it. That one fact binds issue, spec and approval together.
#   - The comment marker (<!-- dor-approval run=… digest=… -->) is only a POINTER to the run to look
#     at. Anyone who can edit a comment can change it, and all that gets them is a different run
#     being checked against the same proof.
#   - Labels prove nothing here.
# Every doubt — unreadable API, no pointer, another issue's run, a changed spec, an old approval —
# answers "gate": the build then waits for a human exactly as it did before.
#
#   Usage: dor_approval_evidence.sh digest <trusted-spec.json>   → 32 hex chars on stdout
#          dor_approval_evidence.sh verify <issue> <digest>      → "reuse <approver> <run-id>"
#                                                                   or "gate <reason>"; always exit 0
#          dor_approval_evidence.sh gate-name <issue> <digest>   → the gate job's name
#   Env (verify): GH_TOKEN (Issues: read + Actions: read), REPO (owner/name),
#                 DEFAULT_BRANCH (default main), DOR_APPROVAL_MAX_AGE_DAYS (default 30)
set -uo pipefail

WORKFLOW_PATH=".github/workflows/dor-build-agent.yml"
GATE_ENV="build-approval"

# The one definition of the gate job's name. dor-build-agent.yml spells the same shape in its
# `name:` (YAML cannot call this); test-dor-approval-evidence.sh fails when the two disagree.
gate_name() { printf 'gate #%s spec %s' "$1" "$2"; }

# What the approver agreed to: the issue number, title and body, and every comment the build will
# read as spec — people's comments, and the spec agent's own (they carry the dor-agent-comment
# marker). The pipeline's status chatter (paused, re-dispatching, gate passed) is left out: it is
# written BY the retries, so counting it would make every retry look like a changed spec.
digest() {
  local canon
  canon="$(jq -cS '{number, title, body,
                    comments: [.comments[]
                               | select((.author.login | endswith("[bot]") | not)
                                        or (.body | contains("<!-- dor-agent-comment")))
                               | {author: .author.login, body}]}' "$1" 2>/dev/null)" || return 1
  [ -n "$canon" ] || return 1
  printf '%s' "$canon" | sha256sum | cut -c1-32
}

# Does run $3 prove that the gate was passed for issue $1 with spec digest $2?
# Prints the approver and returns 0, or prints why not and returns 1.
check_run() {
  local issue="$1" dig="$2" run="$3" meta done_at who name max age
  name="$(gate_name "$issue" "$dig")"
  meta="$(gh api "repos/$REPO/actions/runs/$run" \
          --jq '[.path, .event, .repository.full_name, .head_branch] | join(" ")' 2>/dev/null)" \
    || { echo "run $run could not be read"; return 1; }
  [ "$meta" = "$WORKFLOW_PATH issues $REPO ${DEFAULT_BRANCH:-main}" ] \
    || { echo "run $run is not a build-agent run of this repository"; return 1; }
  done_at="$(gh api "repos/$REPO/actions/runs/$run/jobs?per_page=100" \
             --jq "[.jobs[] | select(.name == \"$name\" and .conclusion == \"success\") | .completed_at] | first // empty" 2>/dev/null)" \
    || { echo "the jobs of run $run could not be read"; return 1; }
  [ -n "$done_at" ] || { echo "run $run holds no passed gate for #$issue with this spec"; return 1; }
  max="${DOR_APPROVAL_MAX_AGE_DAYS:-30}"
  age="$(( ( $(date -u +%s) - $(date -u -d "$done_at" +%s 2>/dev/null || echo 0) ) / 86400 ))"
  [ "$age" -le "$max" ] || { echo "the approval in run $run is older than $max days"; return 1; }
  who="$(gh api "repos/$REPO/actions/runs/$run/approvals" \
         --jq "[.[] | select(.state == \"approved\" and any(.environments[]?; .name == \"$GATE_ENV\"))] | last | .user.login // empty" 2>/dev/null)" \
    || { echo "the approvals of run $run could not be read"; return 1; }
  [[ "$who" =~ ^[A-Za-z0-9-]+$ ]] || { echo "run $run has no approved $GATE_ENV review"; return 1; }
  echo "$who"
}

verify() {
  local issue="$1" dig="$2" runs run out why="no earlier approval of this exact spec is on record"
  [[ "$issue" =~ ^[0-9]+$ ]] || { echo "gate the issue number is not a number"; return 0; }
  [[ "$dig" =~ ^[0-9a-f]{32}$ ]] || { echo "gate no spec digest could be computed"; return 0; }
  runs="$(gh api "repos/$REPO/issues/$issue/comments" --paginate \
          --jq ".[] | .body // \"\" | capture(\"<!-- dor-approval run=(?<run>[0-9]+) digest=(?<d>[0-9a-f]+) -->\") | select(.d == \"$dig\") | .run" 2>/dev/null)" \
    || { echo "gate the issue's comments could not be read"; return 0; }
  # Newest run first; a handful is plenty — each park adds at most one.
  for run in $(printf '%s\n' "$runs" | grep -E '^[0-9]+$' | sort -rnu | head -n 5); do
    if out="$(check_run "$issue" "$dig" "$run")"; then echo "reuse $out $run"; return 0; fi
    why="$out"
  done
  echo "gate $why"
}

case "${1:-}" in
  digest)    digest "${2:?usage: digest <trusted-spec.json>}" ;;
  verify)    : "${REPO:?dor_approval_evidence: REPO (owner/name) required}"
             verify "${2:-}" "${3:-}" ;;
  gate-name) gate_name "${2:?}" "${3:?}" ;;
  *) echo "usage: dor_approval_evidence.sh digest <spec.json> | verify <issue> <digest> | gate-name <issue> <digest>" >&2; exit 2 ;;
esac
