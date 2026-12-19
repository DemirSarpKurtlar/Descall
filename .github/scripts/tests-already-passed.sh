#!/usr/bin/env bash
# Decides whether a release run (release.yml, ios-testflight.yml) must run the Selftests
# workflow again, or whether a Selftests run already passed on exactly this code.
#
# "Exactly this code" = the same git tree. A squash merge gives main a new commit whose tree
# is the PR head's tree when the PR was up to date with main, so the PR's green Selftests run
# tested the same files (the workflow files included) the tag is built from.
#
# Writes tests_needed=true|false to $GITHUB_OUTPUT. Anything unexpected (API error, no match,
# FORCE_TESTS=true) answers true: when in doubt the tests run, never the other way round.
#
# Env: GH_TOKEN (actions: read, contents: read), GITHUB_REPOSITORY, GITHUB_OUTPUT,
#      FORCE_TESTS ("true" = always run), HEAD_SHA (default: git rev-parse HEAD).
set -uo pipefail

out() {
  echo "tests_needed=$1" >> "$GITHUB_OUTPUT"
  echo "tests_needed=$1 ($2)"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    echo "Selftests: $([ "$1" = true ] && echo "run in this release" || echo "reused") - $2" >> "$GITHUB_STEP_SUMMARY"
  fi
  exit 0
}

if [ "${FORCE_TESTS:-false}" = "true" ]; then out true "forced by the manual input"; fi

head_sha="${HEAD_SHA:-$(git rev-parse HEAD 2>/dev/null)}"
tree="$(git rev-parse "${head_sha}^{tree}" 2>/dev/null)" || out true "cannot read the tree of $head_sha"
[ -n "$tree" ] || out true "cannot read the tree of $head_sha"
echo "commit $head_sha tree $tree"

# The 50 newest successful Selftests runs (pull_request, push to main, re-runs included).
runs="$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/selftests.yml/runs?status=success&per_page=50" \
  -q '.workflow_runs[] | "\(.id) \(.event) \(.head_sha)"' 2>/dev/null)" || out true "could not list Selftests runs"
[ -n "$runs" ] || out true "no successful Selftests run listed"

declare -A seen=()
while read -r id event sha; do
  [ -n "$sha" ] || continue
  if [ -z "${seen[$sha]:-}" ]; then
    if [ "$sha" = "$head_sha" ]; then
      seen[$sha]="$tree"
    else
      # Local object first (cheap), else the API (PR heads are usually not fetched here).
      t="$(git rev-parse "${sha}^{tree}" 2>/dev/null)" || t=""
      if [ -z "$t" ]; then
        t="$(gh api "repos/$GITHUB_REPOSITORY/git/commits/$sha" -q .tree.sha 2>/dev/null)" || t=""
      fi
      seen[$sha]="${t:-none}"
    fi
  fi
  if [ "${seen[$sha]}" = "$tree" ]; then
    # Belt and braces: the run must still read as completed + success right now (a re-run in
    # progress or a later failed attempt changes that).
    state="$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id" -q '"\(.status) \(.conclusion)"' 2>/dev/null)" || state=""
    if [ "$state" = "completed success" ]; then
      out false "Selftests run $id ($event, commit ${sha:0:12}) passed on the same tree $tree: https://github.com/$GITHUB_REPOSITORY/actions/runs/$id"
    fi
  fi
done <<< "$runs"

out true "no successful Selftests run on tree $tree among the last 50"
