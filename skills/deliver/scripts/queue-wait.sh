#!/bin/bash
# queue-wait.sh — wait for a queued PR to leave the merge queue.
#
#   queue-wait.sh <mergify|github> <owner/repo> <pr> <head-sha> [seconds=540] [dequeued-label=dequeued] [queued-label=queued]
#
# Polls once a minute for up to <seconds> and prints one line:
#   merged <merge-commit>   the queue merged it
#   closed                  closed without merging
#   head <sha>              the PR's head is no longer <head-sha>
#   dequeued                the queue took it out (Mergify: its dequeued label without its queued label, or a failed
#                           "Mergify Merge Queue" check run completed since the start; GitHub: neither queued nor auto-merge)
#   waiting                 still queued when <seconds> ran out; run it again
# Right after a requeue Mergify keeps `dequeued` for ~30 s (observed) while `queued` is already on:
# that is no dequeue. An empty queued-label (Mergify's queued_label: null) reads `dequeued` alone.
# A failed label or check read counts as no news; the next poll reads again.
# Read-only. Exit 2 on a usage error or a failed PR read.
set -euo pipefail
[ $# -ge 4 ] || { echo "usage: queue-wait.sh <mergify|github> <owner/repo> <pr> <head-sha> [seconds] [dequeued-label] [queued-label]" >&2; exit 2; }
kind=$1 slug=$2 pr=$3 head=$4 budget=${5:-540} dlabel=${6:-dequeued} qlabel=${7-queued}
case $kind in mergify|github) ;; *) echo "error: kind must be mergify or github" >&2; exit 2 ;; esac
end=$(( $(date +%s) + budget ))
since=$(date -u +%Y-%m-%dT%H:%M:%SZ)

while :; do
  # shellcheck disable=SC2016
  read -r state cur merge inq auto < <(gh api graphql \
    -f query='query($o:String!,$n:String!,$p:Int!){repository(owner:$o,name:$n){pullRequest(number:$p){state headRefOid mergeCommit{oid} isInMergeQueue autoMergeRequest{enabledAt}}}}' \
    -f o="${slug%/*}" -f n="${slug#*/}" -F p="$pr" \
    --jq '.data.repository.pullRequest | "\(.state) \(.headRefOid) \(.mergeCommit.oid // "-") \(.isInMergeQueue) \(.autoMergeRequest != null)"') ||
    { echo "error: cannot read PR $pr" >&2; exit 2; }
  case $state in
    MERGED) echo "merged $merge"; exit 0 ;;
    CLOSED) echo closed; exit 0 ;;
  esac
  [ "$cur" = "$head" ] || { echo "head $cur"; exit 0; }
  if [ "$kind" = github ]; then
    [ "$inq" = true ] || [ "$auto" = true ] || { echo dequeued; exit 0; }
  else
    labels=$(gh pr view "$pr" --repo "$slug" --json labels --jq '.labels[].name') || labels=
    if grep -qxF "$dlabel" <<<"$labels" && { [ -z "$qlabel" ] || ! grep -qxF "$qlabel" <<<"$labels"; }; then
      echo dequeued; exit 0
    fi
    mq=$(gh api "repos/$slug/commits/$head/check-runs?check_name=Mergify%20Merge%20Queue" \
      --jq "[.check_runs[] | select(.status == \"completed\" and .completed_at >= \"$since\") | .conclusion][0] // \"\"") || mq=
    case $mq in failure|cancelled|timed_out|action_required) echo dequeued; exit 0 ;; esac
  fi
  [ "$(date +%s)" -lt "$end" ] || { echo waiting; exit 0; }
  sleep 60
done
