#!/bin/bash
# land-stack.sh — build and check one landing branch for PRs reviewed together.
#
#   land-stack.sh build  <base-ref> <member>...          # merge each member into HEAD, in order
#   land-stack.sh verify <base-ref> <member>... [fix:<sha>...]  # HEAD lands exactly the members
#   land-stack.sh prefix <base-ref> <member-title>...    # conventional prefix for the landing title
#
# A <member> is `<label>=<rev>` (e.g. `#12=1a2b3c4d`) or a bare rev; the label names the merge.
# build: run on a branch started at <base-ref>, members parents first. Merges, with --no-ff, each
#   member HEAD doesn't contain yet and no later member contains: a linear stack takes one merge
#   (its top), a tree one per leaf. On a conflict it exits 3 with the merge in progress: resolve,
#   `git add` the files, `git commit --no-edit`, and rerun; members already in HEAD are skipped.
# verify: every member is in HEAD, and every commit on HEAD past <base-ref> that no member carries
#   is a merge or a `fix:` commit. Prints `resolution <sha>` for each merge whose remerge-diff is
#   not empty and `fix <sha>` for each fix: the only code no member's review covered. Prints
#   `missing <rev>` or `extra <sha> <subject>` and exits 1 when it doesn't hold.
# prefix: the highest type among conventional member titles (feat > fix/perf/revert > the rest),
#   `!` when a title has it or a commit past <base-ref> carries a breaking-change note, and the
#   scope when every title shares one. Exit 1 when no title is conventional (write it freely).
set -euo pipefail
usage() { sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
[ $# -ge 3 ] || usage
cmd=$1 base=$2; shift 2
git rev-parse -q --verify "$base^{commit}" >/dev/null || { echo "error: unknown ref $base" >&2; exit 2; }
rev() { case "$1" in *=*) echo "${1#*=}" ;; *) echo "$1" ;; esac; }
label() { case "$1" in *=*) echo "${1%%=*}" ;; *) git log -1 --format=%h "$1" ;; esac; }

case "$cmd" in
build)
  args=("$@")
  for i in "${!args[@]}"; do
    h=$(rev "${args[$i]}")
    git merge-base --is-ancestor "$h" HEAD && continue
    later=0
    for j in "${!args[@]}"; do
      [ "$j" -gt "$i" ] && git merge-base --is-ancestor "$h" "$(rev "${args[$j]}")" && { later=1; break; }
    done
    [ "$later" = 1 ] && continue
    git merge --no-ff --no-edit -m "Merge $(label "${args[$i]}")" "$h" ||
      { echo "conflict merging $(label "${args[$i]}"): resolve, git add, git commit --no-edit, rerun build" >&2; exit 3; }
  done ;;
verify)
  ok=0 heads=() fixes=()
  for a in "$@"; do
    case "$a" in fix:*) fixes+=("${a#fix:}") ;; *) heads+=("$(rev "$a")") ;; esac
  done
  for h in "${heads[@]}"; do
    git merge-base --is-ancestor "$h" HEAD || { echo "missing $h"; ok=1; }
  done
  fixset=" $(for f in ${fixes[@]+"${fixes[@]}"}; do git rev-parse "$f"; done | tr '\n' ' ')"
  extra=$(git rev-list --parents "$base..HEAD" --not "${heads[@]}" --) # fails loudly, unlike a <(…)
  while read -r sha parents; do
    [ -n "$sha" ] || continue
    if [[ "$fixset" == *" $sha "* ]]; then echo "fix $sha"
    elif [ "$(wc -w <<<"$parents")" -lt 2 ]; then echo "extra $sha $(git log -1 --format=%s "$sha")"; ok=1
    else
      d=$(git show --remerge-diff --format= "$sha") || { echo "error: cannot remerge $sha (fetch its parents)" >&2; exit 2; }
      [ -z "$d" ] || echo "resolution $sha"
    fi
  done <<<"$extra"
  exit $ok ;;
prefix)
  re='^(feat|fix|perf|revert|refactor|docs|test|chore|ci|build|style)(\(([^)]+)\))?(!)?: .+'
  rank=-1 type="" bang="" scopes=()
  for t in "$@"; do
    [[ "$t" =~ $re ]] || continue
    case "${BASH_REMATCH[1]}" in feat) r=2 ;; fix|perf|revert) r=1 ;; *) r=0 ;; esac
    [ -n "${BASH_REMATCH[4]}" ] && bang="!"
    scopes+=("${BASH_REMATCH[3]}")
    [ "$r" -gt "$rank" ] && { rank=$r; type=${BASH_REMATCH[1]}; }
  done
  [ "$rank" -ge 0 ] || exit 1
  # Same pattern conventional-changelog reads as a breaking note in a body line.
  git log --format=%B "$base..HEAD" -- | grep -qiE '^[[:space:]|*]*breaking[ -]change[: ]' && bang="!"
  scope=""
  [ -n "${scopes[0]}" ] && [ "$(printf '%s\n' "${scopes[@]}" | sort -u | wc -l)" -eq 1 ] && scope="(${scopes[0]})"
  echo "$type$scope$bang" ;;
*) usage ;;
esac
