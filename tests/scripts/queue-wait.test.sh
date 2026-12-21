#!/bin/bash
# Tests for skills/deliver/scripts/queue-wait.sh against a stub gh. No network, no API key.
#   bash tests/scripts/queue-wait.test.sh
set -euo pipefail
S="$(cd "$(dirname "$0")/../.." && pwd)/skills/deliver/scripts/queue-wait.sh"
fails=0
check() { # <name> <expected> <actual>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected [$2], got [$3]"; fails=$((fails + 1)); fi
}
HEAD_SHA=$(printf 'a%.0s' {1..40})
# The stub serves the PR's state from $W/state ("<state> <head>"), its labels from $W/labels
# (one per line), and the Mergify Merge Queue check's conclusion from $W/check.
W=$(mktemp -d) STUB=$(mktemp -d)
cat > "$STUB/gh" <<EOF
#!/bin/bash
case "\$1 \$2" in
  "api graphql") read -r st hd < "$W/state"; echo "\$st \$hd - false false" ;;
  "pr view") [ -e "$W/labels-fail" ] && exit 1; cat "$W/labels" ;;
  api\ repos/*check-runs*) [ -e "$W/check-fail" ] && exit 1; cat "$W/check" ;;
  *) echo "stub gh: unexpected \$*" >&2; exit 9 ;;
esac
EOF
chmod +x "$STUB/gh"; PATH="$STUB:$PATH"
pr() { echo "$1 ${2:-$HEAD_SHA}" > "$W/state"; printf '%s' "${3:-}" > "$W/labels"; printf '%s' "${4:-}" > "$W/check"; }
run() { out=$("$S" mergify acme/widget 7 "$HEAD_SHA" 0 "$@" 2>&1) || out="exit $? $out"; }

pr OPEN "" $'merge-queue\nqueued\n'; run
check "queued keeps waiting" waiting "$out"
pr OPEN "" $'merge-queue\nqueued\ndequeued\n'; run
check "dequeued beside queued (a requeue) keeps waiting" waiting "$out"
pr OPEN "" $'merge-queue\ndequeued\n'; run
check "dequeued without queued is a dequeue" dequeued "$out"
pr OPEN "" $'gone\nlisted\n'; run gone listed
check "custom labels: listed beside gone keeps waiting" waiting "$out"
pr OPEN "" $'gone\n'; run gone listed
check "custom labels: gone without listed is a dequeue" dequeued "$out"
pr OPEN "" $'dequeued\n'; touch "$W/labels-fail"; run; rm "$W/labels-fail"
check "a failed label read is no news" waiting "$out"
pr OPEN "" $'queued\n'; touch "$W/check-fail"; run; rm "$W/check-fail"
check "a failed check read is no news" waiting "$out"
pr OPEN "" $'queued\ndequeued\n'; run dequeued ""
check "no queued label configured: dequeued alone counts" dequeued "$out"
pr OPEN "" $'queued\n' failure; run
check "a failed queue check is a dequeue" dequeued "$out"
pr OPEN "$(printf 'b%.0s' {1..40})"; run
check "a moved head" "head $(printf 'b%.0s' {1..40})" "$out"
pr MERGED; run
check "merged" "merged -" "$out"
pr CLOSED; run
check "closed" closed "$out"

rm -rf "$W" "$STUB"
[ "$fails" -eq 0 ] || { echo "$fails failed"; exit 1; }
echo "all passed"
