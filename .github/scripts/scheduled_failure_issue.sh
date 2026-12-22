#!/usr/bin/env bash
# Makes a failed SCHEDULED workflow visible: opens a GitHub issue for it, or adds
# a comment to the one already open. Nobody watches a weekly job's run list — the
# JS and PowerShell mutation workflows failed every Monday for weeks while the
# docs page kept showing their last good scores.
#
# One open issue per workflow (matched by exact title), so a job that keeps
# failing builds one thread of runs instead of a pile of duplicates. Closing the
# issue once the workflow is green again is left to a human on purpose: that is
# the moment someone confirms the scores are trustworthy again.
#
# Usage: scheduled_failure_issue.sh <workflow-name> <run-url> [reason]
#   reason  optional: what went wrong, in a sentence. Goes into the issue body
#           or the comment, so the issue says why without opening the run.
# Needs: gh (authenticated with `issues: write`), GITHUB_REPOSITORY.
# FAILURE_KIND  optional: what kind of run failed, for the title and body.
#               Default "Scheduled"; generated-docs.yml (a post-merge job) passes
#               "Post-merge".
set -euo pipefail

workflow="${1:?usage: scheduled_failure_issue.sh <workflow-name> <run-url> [reason]}"
run_url="${2:?usage: scheduled_failure_issue.sh <workflow-name> <run-url> [reason]}"
reason="${3:-}"
repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY must be set}"
kind="${FAILURE_KIND:-Scheduled}"
title="$kind workflow failing: $workflow"

existing="$(gh issue list --repo "$repo" --state open --search "\"$title\" in:title" \
  --json number,title --jq "[.[] | select(.title == \"$title\")][0].number // empty")"

why=""
[ -n "$reason" ] && why="

Reason: $reason"

body="The $(printf '%s' "$kind" | tr '[:upper:]' '[:lower:]') run failed: $run_url$why

Until this is fixed, whatever this workflow publishes is stale. Close this issue once a run passes again."

if [ -n "$existing" ]; then
  gh issue comment "$existing" --repo "$repo" --body "Failed again: $run_url$why"
  echo "Commented on #$existing"
else
  gh issue create --repo "$repo" --title "$title" --body "$body"
fi
