#!/bin/bash
# land-stack.sh — build and check one landing branch for PRs reviewed together.
#
#   land-stack.sh build  <base-ref> <member>...                  # merge each member into HEAD, in order
#   land-stack.sh verify <base-ref> <member>... [fix:<sha>...]   # HEAD lands exactly the members
#   land-stack.sh prefix <base-ref> <pr-number>...               # conventional prefix for the landing title
#
# A <member> is `#<n>@<rev>` (e.g. `#12@1a2b3c4d`) or a bare rev; `#<n>` names the merge. No `=`:
# Claude Code's sandbox asks before running a script with a `x=y` argument.
# Every rev must exist locally (fetch `pull/<n>/head` first): an unknown one exits 2.
# build: run on a branch started at <base-ref>, members parents first. Merges, with --no-ff, each
#   member HEAD doesn't contain yet and no later member contains: a linear stack takes one merge
#   (its top), a tree one per leaf. Exit 3 on a conflict, with the merge in progress: resolve,
#   `git add` the files, `git commit --no-edit`, and rerun; members already in HEAD are skipped.
#   Any other merge failure exits 2.
# verify: every member is in HEAD, and every commit on HEAD past <base-ref> that no member carries
#   is a two-parent merge or a listed `fix:` commit. Prints `resolution <sha>` for each merge whose
#   remerge-diff is not empty and `fix <sha>` for each fix. Prints `missing <member>` or
#   `extra <sha> <subject>` and exits 1 when that doesn't hold. Needs git >= 2.36.
# prefix: reads each PR's title with `gh pr view` (so no title is ever pasted into a command line),
#   then prints the highest type among the conventional titles (feat > fix/perf/revert > the rest),
#   `!` when a title has it or a commit past <base-ref> carries a breaking-change line, and the
#   scope when every conventional title shares one. Non-conventional titles are ignored; exit 1
#   when none is conventional (write the title freely).
set -euo pipefail
usage() { sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
[ $# -ge 3 ] || usage
cmd=$1 base=$2; shift 2
commit() { git rev-parse -q --verify "$1^{commit}" 2>/dev/null || { echo "error: unknown rev $1 (fetch it)" >&2; exit 2; }; }
commit "$base" >/dev/null
rev() { case "$1" in \#*@*) echo "${1#*@}" ;; *) echo "$1" ;; esac; }
label() { case "$1" in \#*@*) echo "${1%%@*}" ;; *) echo "$1" ;; esac; }

case "$cmd" in
build)
  args=("$@") heads=()
  for a in "${args[@]}"; do heads+=("$(commit "$(rev "$a")")"); done
  for i in "${!args[@]}"; do
    h=${heads[$i]}
    git merge-base --is-ancestor "$h" HEAD && continue
    later=0
    for j in "${!heads[@]}"; do
      [ "$j" -gt "$i" ] && git merge-base --is-ancestor "$h" "${heads[$j]}" && { later=1; break; }
    done
    [ "$later" = 1 ] && continue
    if ! git merge --no-ff --no-edit -m "Merge $(label "${args[$i]}")" "$h"; then
      git rev-parse -q --verify MERGE_HEAD >/dev/null ||
        { echo "error: merging $(label "${args[$i]}") failed without a conflict" >&2; exit 2; }
      echo "conflict merging $(label "${args[$i]}"): resolve, git add, git commit --no-edit, rerun build" >&2
      exit 3
    fi
  done ;;
verify)
  ok=0 heads=() fixset=" "
  for a in "$@"; do
    case "$a" in
      fix:*) fixset+="$(commit "${a#fix:}") " ;;
      *) h=$(commit "$(rev "$a")"); heads+=("$h")
         git merge-base --is-ancestor "$h" HEAD || { echo "missing $(label "$a")"; ok=1; } ;;
    esac
  done
  [ "${#heads[@]}" -gt 0 ] || usage
  extra=$(git rev-list --parents "$base..HEAD" --not "${heads[@]}" --) # fails loudly, unlike a <(…)
  while read -r sha parents; do
    [ -n "$sha" ] || continue
    if [[ "$fixset" == *" $sha "* ]]; then echo "fix $sha"
    elif [ "$(wc -w <<<"$parents")" -ne 2 ]; then echo "extra $sha $(git log -1 --format=%s "$sha")"; ok=1
    else
      d=$(git show --remerge-diff --format= "$sha") || { echo "error: git show --remerge-diff $sha failed" >&2; exit 2; }
      [ -z "$d" ] || echo "resolution $sha"
    fi
  done <<<"$extra"
  exit $ok ;;
prefix)
  re='^(feat|fix|perf|revert|refactor|docs|test|chore|ci|build|style)(\(([^)]+)\))?(!)?: .+'
  rank=-1 type="" bang="" scopes=()
  for n in "$@"; do
    t=$(gh pr view "${n#\#}" --json title --jq .title) || { echo "error: cannot read the title of PR $n" >&2; exit 2; }
    [[ "$t" =~ $re ]] || continue
    case "${BASH_REMATCH[1]}" in feat) r=2 ;; fix|perf|revert) r=1 ;; *) r=0 ;; esac
    [ -n "${BASH_REMATCH[4]}" ] && bang="!"
    scopes+=("${BASH_REMATCH[3]}")
    [ "$r" -gt "$rank" ] && { rank=$r; type=${BASH_REMATCH[1]}; }
  done
  [ "$rank" -ge 0 ] || exit 1
  # A body line conventional-changelog may read as a breaking note, matched as loosely as the
  # strictest release-commit checks do: a false hit only asks for a `!` they would demand anyway.
  # Captured first: `git log | grep -q` dies of SIGPIPE under pipefail on a long history.
  bodies=$(git log --format=%B "$base..HEAD" --)
  grep -iE '^[[:space:]|*]*breaking[ -]change[: ]' <<<"$bodies" >/dev/null && bang="!"
  scope=""
  [ -n "${scopes[0]}" ] && [ "$(printf '%s\n' "${scopes[@]}" | sort -u | wc -l)" -eq 1 ] && scope="(${scopes[0]})"
  echo "$type$scope$bang" ;;
*) usage ;;
esac
