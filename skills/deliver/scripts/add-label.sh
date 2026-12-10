#!/bin/sh
# add-label.sh — add a label to a PR only if the repo has it.
#
#   add-label.sh <owner/repo> <pr> [label]
#
# Prints one line: `added <label>`, or `missing <label>` (the repo has no such label;
# nothing changed). An empty label is a role the repo turned off: prints nothing.
# Exit 1 on any other gh error. Idempotent: adding a label the PR has is a no-op.
set -eu
[ $# -ge 2 ] || { echo "usage: add-label.sh <owner/repo> <pr> [label]" >&2; exit 2; }
slug=$1 pr=$2 label=${3:-}
[ -n "$label" ] || exit 0
enc=$(jq -rn --arg l "$label" '$l | @uri')
if ! out=$(gh api "repos/$slug/labels/$enc" --jq .name 2>&1); then
  case $out in
    *"HTTP 404"*) echo "missing $label"; exit 0 ;;
    *) echo "error: $out" >&2; exit 1 ;;
  esac
fi
gh pr edit "$pr" --repo "$slug" --add-label "$label" >/dev/null
echo "added $label"
