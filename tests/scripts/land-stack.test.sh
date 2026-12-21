#!/bin/bash
# Tests for skills/deliver/scripts/land-stack.sh in throwaway repos. No network, no API key.
#   bash tests/scripts/land-stack.test.sh
set -euo pipefail
S="$(cd "$(dirname "$0")/../.." && pwd)/skills/deliver/scripts/land-stack.sh"
fails=0
check() { # <name> <expected> <actual>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected [$2], got [$3]"; fails=$((fails + 1)); fi
}
run() { set +e; out=$("$@" 2>/dev/null); rc=$?; set -e; }
repo() {
  cd "$(mktemp -d)"; git init -q -b main; git config user.email t@t; git config user.name t
  git config commit.gpgsign false; echo a > f; git add f; git commit -qm init
}
commit_file() { echo "$2" > "$1"; git add "$1"; git commit -qm "$3" ${4:+-m "$4"}; }
# prefix reads titles with `gh pr view <n> --json title --jq .title`: a stub serves PR n's title
# from $TITLES/<n>. `titles A B` makes A PR 1's and B PR 2's.
TITLES=$(mktemp -d) STUB=$(mktemp -d)
printf '#!/bin/bash\ncat "%s/$3"\n' "$TITLES" > "$STUB/gh"; chmod +x "$STUB/gh"; PATH="$STUB:$PATH"
titles() { rm -f "$TITLES"/*; local i=0 t; for t in "$@"; do i=$((i + 1)); printf '%s\n' "$t" > "$TITLES/$i"; done; }

# A linear stack lands with one merge; a tree with one per leaf; a rerun is a no-op.
repo
git switch -qc p1; commit_file x1 1 "feat(ai): one"
git switch -qc p2; commit_file x2 2 "fix(ai): two" "BREAKING CHANGE: renamed"
git switch -qc p3 p1; commit_file x3 3 "feat(ai): three"
git switch -qc land main
run "$S" build main '#1@p1' '#2@p2' '#3@p3'
check "build tree exit" 0 "$rc"
check "build tree merges" "Merge #3,Merge #2" "$(git log --merges --format=%s main..HEAD | paste -sd, -)"
before=$(git rev-parse HEAD); run "$S" build main '#1@p1' '#2@p2' '#3@p3'
check "build rerun is a no-op" "$before" "$(git rev-parse HEAD)"
run "$S" verify main '#1@p1' '#2@p2' '#3@p3'
check "verify clean" "0|" "$rc|$out"

# prefix: the highest type, a shared scope, `!` from a body line.
titles "feat(ai): one" "fix(ai): two"; run "$S" prefix main '#1' 2
check "prefix scope + body !" "feat(ai)!" "$out"
titles 'fix(a): `x` "$(y)"' "feat(b)!: y"; run "$S" prefix main 1 2
check "prefix mixed scopes + title !" "feat!" "$out"
titles "Add a thing"; run "$S" prefix main 1
check "prefix no conventional title" 1 "$rc"
run "$S" prefix main 1 3
check "prefix unreadable PR" 2 "$rc"

# A stray commit is extra until listed as a fix.
commit_file g x "chore: budget"; F=$(git rev-parse HEAD)
run "$S" verify main p1 p2 p3
check "verify extra" "1|extra $F chore: budget" "$rc|$out"
run "$S" verify main p1 "fix:deadbeef"
check "verify unknown fix" 2 "$rc"
run "$S" verify main p1 p2 p3 "fix:$F"
check "verify fix" "0|fix $F" "$rc|$out"

# A missing member, an unknown rev.
git switch -qc p4 main; commit_file x4 4 "feat: four"; git switch -q land
run "$S" verify main '#1@p1' '#4@p4'
check "verify missing" "1|missing #4" "$rc|$(grep missing <<<"$out")"
run "$S" build main '#9@deadbeef'
check "build unknown rev" 2 "$rc"

# A conflict exits 3 with the merge in progress; resolved, the rerun finishes and verify names it.
repo
git switch -qc a; commit_file f b "feat: a"
git switch -qc b main; commit_file f c "feat: b"
git switch -qc land main
run "$S" build main '#1@a' '#2@b'
check "build conflict" 3 "$rc"
echo bc > f; git add f; git commit -q --no-edit
run "$S" build main '#1@a' '#2@b'
check "build after resolution" 0 "$rc"
run "$S" verify main a b
check "verify resolution" "0|1" "$rc|$(grep -c '^resolution' <<<"$out")"

# An octopus merge is extra: build never makes one, so nobody reviewed it.
repo
git switch -qc o1; commit_file y1 1 "feat: o1"
git switch -qc o2 main; commit_file y2 2 "feat: o2"
git switch -qc land main; git merge -q --no-ff --no-edit o1 o2 >/dev/null
run "$S" verify main o1 o2
check "verify octopus" 1 "$rc"

# prefix keeps the `!` on a long history (no SIGPIPE).
repo
git switch -qc land
body=$(head -c 3000 /dev/zero | tr '\0' 'z')
for i in $(seq 60); do git commit -q --allow-empty -m "chore: $i" -m "$body"; done
commit_file x 1 "feat: x" "BREAKING CHANGE: y"   # newest: git log prints it first
titles "feat: x"; run "$S" prefix main 1
check "prefix long history" "feat!" "$out"

[ "$fails" = 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
