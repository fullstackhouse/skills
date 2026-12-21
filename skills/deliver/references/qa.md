# QA in deliver (Phase 6c)

Browser QA for a repo whose agent harness gates merges on it. Label names here are the defaults; the repo's own come from [labels.md](labels.md) (`needs-qa` is the `qaGate` role, `skip-qa` `qaSkip`, `qa-approved` `qaApproved`, `qa-failed` `qaFailed`), and a role set to `null` is never set or read. deliver doesn't QA anything itself: it decides whether the change needs QA, has the `om-auto-qa-pr` skill run it, and treats what comes back as proof, as a finding, or as a blocker.

## When it runs

Both config conditions must hold, else skip this phase (with `qaGate: true`, Phase 7 still requires evidence on a PR someone else labelled `needs-qa`; with `qaGate` off that label is advisory, as the om pipeline config defines it). Read them from the copy on the release target this PR lands on (for a stacked PR, its parent's), so a PR can't switch off its own QA:

```bash
git fetch origin <release target> || exit 1              # a failed fetch is `blocked`, never "not gated"
git show "origin/<release target>:.ai/agentic.config.json" 2>/dev/null |
  jq -e '.qaGate == true and .labels.enabled == true' >/dev/null && echo gated   # no file: not gated
```

- **`qaGate: true`** — the repo gates merges on QA.
- **`labels.enabled: true`** — the gate keys on the `needs-qa` label, so with labels off there is nothing to gate on.

Then check that **`om-auto-qa-pr` is installed:** the host lists it among its skills (repo-level or user-level; repos often install it globally and keep only an override in `.ai/skills/`). With the config gated and the skill missing, still classify and label, then report `blocked: needs QA evidence — om-auto-qa-pr is not installed`. Never skip QA silently in a gated repo.

## 1. Classify the change (every run)

Decide from `git diff "$BASE_REF"...HEAD`, files and hunks. This follows `om-auto-review-pr`'s QA triage loosely and drops its human lane, since the owner's click is the human sign-off here.

- **Needs QA:** the diff changes what a person sees or does in the running app: a file the stack renders (component, page, template, view, stylesheet, client route: `.tsx`, `.jsx`, `.vue`, `.svelte`, `.astro`, `.erb`, `.blade.php`, `.html`, `.css`, …), user-facing strings or translations, or server code a screen reads (an API route, query or permission the UI calls). Any other runtime change needs QA too, unless tests for it ship in this PR and it changes no database schema and no API surface.
- **No QA (`skip-qa`):** every changed file is docs, tests, CI configuration, a dependency or lockfile bump, or tooling with no runtime effect; or the runtime-with-tests exception above.

Labels already on the PR win. A human QA verdict (`qa-approved`, `qa-failed`) means change no QA label at all: don't re-add `needs-qa` after one. `needs-qa` means it needs QA: never add `skip-qa` next to them, and never remove them. A `skip-qa` on a PR that now needs QA is swapped for `needs-qa`.

Add each label through [labels.md](labels.md)'s guard (`add-label.sh <SLUG> <N> <name>`):
- **Needs QA:** add `needs-qa` (and `gh pr edit <N> --remove-label <skip-qa>` if the PR carries it).
- **No QA:** add `skip-qa`, and when it was added, comment once: `⏭️ skip-qa: <one-line reason>` (e.g. "docs and CI config only").

A role that is `null`, or whose label the repo lacks, gets no label: the classification still decides whether QA runs and whether `ready` needs evidence.

## 2. Run QA

Only once Phase 6 has CI green on HEAD: QA of a head that CI fixes will replace is wasted.

**Proof first.** Two kinds of comment count as QA evidence, each naming the head it tested:
- **Automated:** `om-auto-qa-pr`'s comment, headed `## 📸 UI QA evidence — <verdict>`, with a `**Verified:** <branch> @ <short sha>` line.
- **A pinned `qa-approved`** (a QA reviewer's, or a self-QA sign-off): a comment granting `qa-approved` with a `QA head: <sha>` line, the om pipeline's pin for a QA reviewer's verdict, while the PR still carries `qa-approved`.

Count only comments by a collaborator with write access or higher (`gh api "repos/<SLUG>/collaborators/<login>/permission" --jq .permission`); anyone can comment on a public PR. Read them with `gh api "repos/<SLUG>/issues/<N>/comments" --paginate --jq '.[] | {user: .user.login, url: .html_url, body}'`. Of those whose sha is hex, resolves (`git rev-parse <sha>^{commit}` after a fetch) and has HEAD's patch-id (`"${CLAUDE_SKILL_DIR}/scripts/patch-id.sh" origin/<baseRefName> HEAD <sha>`), the newest decides. A `PASS` or a human `qa-approved` covers this change: skip the run and name the comment. A `FAIL` followed by your own refutation comment (step 3) for this patch-id means nothing changed since: skip the run and report the same `blocked`. A sha that doesn't resolve is not proof.

**Otherwise run it, in a throwaway worktree.** `om-auto-qa-pr` reuses (and re-points) the linked worktree it starts in, so never start it in the caller's checkout:

```bash
QAWT="$(cd "$(mktemp -d)" && pwd -P)/qa"  # resolved, so it matches what git prints
QAOUT=$(mktemp -d)                         # artifacts live outside the worktree
git worktree add --detach "$QAWT" HEAD
# on every exit, once any evidence is posted and the failed steps verified:
#   git worktree remove --force "$QAWT"; rm -rf "$QAOUT"
```

**Put Phase 3's review on the record.** `om-auto-qa-pr` reviews a PR it can't see a review on before it QAs it. A label doesn't count, but a COMMENTED verdict on the current head by the PR's author does (GitHub refuses approve and request-changes from the author). Post one only when Phase 3's review is clean on this change: `review-loop`'s `state.json` has `sources.local.exit: converged` at a `reviewed_oid` with HEAD's patch-id and no blocker or major in `open[]`, or the inline fallback's one round left nothing actionable open and read HEAD. A review that ended `budget-exhausted` or left a blocker open gets no verdict. Also require all of these: the PR's `headRefOid` is HEAD, the PR's author is you (`gh api user --jq .login`), and you have no such review on this head yet:

```bash
gh api "repos/<SLUG>/pulls/<N>/reviews" -X POST -f event=COMMENT -f commit_id="$(git rev-parse HEAD)" \
  -f body=$'## Verdict\n\n✅ approve\n\nLocal review by deliver (<review-loop, converged | inline fallback, one round>) at <short sha>; findings and handed-up items are in the PR body.'
```

Under those conditions the verdict is `✅ approve`. Otherwise (`--review-rounds 0`, an unclean review, someone else's PR) post nothing; QA then runs in PR mode only on another review signal below, else in local mode.

Pick the mode:
- **PR mode** (`om-auto-qa-pr <N>`) when all hold: the repo has a tracker descriptor (`.ai/trackers/<tracker>.md`), the Phase 2b gate did not fire, and the PR already counts as reviewed: your verdict above is on HEAD, `reviewDecision` holds a verdict, or it carries the `changesRequested`, `approved` or `qaInProgress` label (`changes-requested`, `merge-queue`, `qa` by default). The `review` label alone does not count. PR mode posts the evidence itself and QAs the PR's deployed preview where the repo configures one. Without a review signal its review-first gate would run `om-auto-review-pr` on the PR first.
- **Local mode** (`om-auto-qa-pr --base origin/<baseRefName>`, no PR number) otherwise. It boots the app from `$QAWT`, posts nothing, and leaves `report.md` and screenshots in `$QAOUT`. You always post the evidence yourself: `report.md` as the comment, in the automated format above, with the screenshots attached through the tracker descriptor's **attach-image-evidence** when it has one and local image links dropped otherwise. When the Phase 2b gate fired, first scan `report.md` with its `$TERMS` and look at every screenshot: client data in either stays unpublished.

Hand the run to a subagent on the host's mid-tier model (in Claude Code: `model: "sonnet"`), so the screenshots stay out of this context:

> Work in `<$QAWT>`, a detached worktree at `<sha>`, which is the PR head (`PR_HEAD_SHA=<sha>`): prefix every shell command with `cd <$QAWT> &&`, and first confirm `git rev-parse --show-toplevel` prints it. Run QA nowhere else. Run the `om-auto-qa-pr` skill with `--artifacts <$QAOUT>`: `om-auto-qa-pr <N>` (PR mode) or `om-auto-qa-pr --base origin/<baseRefName>` (local mode), default depth, evidence only. Do not pass `--self-qa-signoff`, `--apply-failure` or `--force`. If another run holds the PR's QA claim, or the skill would invoke `om-auto-review-pr`, stop and report it; never ask anyone. Reply with: the verdict, the head it verified, the evidence comment URL or artifacts directory, and for each failed or not-exercised step its action, expected and observed outcome and screenshot path; or the blocker it stopped on.

Those flags stay off on purpose:
- **`--self-qa-signoff`:** `qa-approved` is the owner's click, applied by [Deliver to a level](../SKILL.md#deliver-to-a-level) step 7 once evidence is on the head. A self sign-off at `ready` would approve QA before the owner has seen the change.
- **`--apply-failure`:** `qa-failed` is a hard stop only a human clears. A failure here is a finding this skill works.
- **`--force`:** never take over another run's QA claim.

## 3. Act on the result

- **`PASS` on HEAD:** proof. Next moves: `QA PASS at <sha> (<comment url>)`.
- **`FAIL`: work each failed step like a review finding.** Verify it before touching code: read the screenshot and the code path it exercised.
  - **A real defect:** fix it on the branch. The fix changes shipped behaviour, so it goes the way Phase 6 sends such a CI fix: Phase 3's invocation verbatim (under `--review-rounds 0` there is no re-review: name the fix as code no reviewer has read, as Phase 6 does), the Phase 2 checks, push, Phase 6, then this phase again on the new head. The same step still failing after three fix attempts: your hypothesis is wrong; stop and ask, as Phase 6 does.
  - **A suspected flake** (timing, a selector that missed): run QA once more. The same step failing the same way twice is not a flake; verify it again.
  - **Refuted** (the step asserts something this change doesn't claim, e.g. a state it never touched): it stays refuted, however often it repeats.
  - **A judgement call** (a design question, behaviour the spec leaves open): hand it up under Open questions in the PR body.

  A `FAIL` is never proof, even with every step refuted or handed up. When no defect is left, post one comment naming the verified head and each refuted or handed-up step with its reason (scanned with `$TERMS` first when the Phase 2b gate fired), and report `blocked: QA failed — <n> steps refuted, <m> handed up (<comment url>); clears when a write collaborator QAs it and applies qa-approved with a QA head: line`. It stays blocked until a human QAs the change: a collaborator with write access applies `qa-approved` with a `QA head: <sha>` comment for this head. deliver never turns a `FAIL` into proof.
- **`PARTIAL`, or a blocker:** no proof. Name it honestly in the report and in `Now:`: `blocked: needs QA evidence — <blocker>`, plus what clears it. Blockers: no preview deployed for this head (its wait timed out), the app would not boot, the PR conflicts with its base so no preview deploys, another run holds the PR's QA claim (it clears when that run ends; a stuck run's claim goes stale or clears when a human stops it and adds the `claimReset` label (`claim-reset`)). Never call a run that didn't exercise the change a pass.

## 4. The head moves after QA

QA proof is keyed on the patch-id, like every other [proof](../SKILL.md#proof). A rebase or base merge that leaves the PR's diff alone keeps it; any other new commit (a review fix, a CI fix, a QA fix) means this phase runs again before `ready`. Re-classify too: a change that was `skip-qa` may now need QA.
