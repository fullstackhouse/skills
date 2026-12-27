---
name: deliver
description: Deliver the work on the current branch, or an existing PR, to a level — run all relevant local checks (lint/typecheck/tests), get the change reviewed and fixed locally through the review-loop skill before anything is pushed, open or update a PR, work the CI loop, run browser QA where the repo's harness gates on it, then stop at `ready` with a Next moves block offering each level the repo's own workflows reach (e.g. dev, staging, prod). `--pr <N> --to <level>` carries out the owner's chosen move: it is resumable, re-runs only the steps whose proof no longer matches the PR's patch-id, merges (through the repo's merge queue when it has one), and promotes the merge up to that level. Supports --base to target a branch other than the repo default (stacked PRs), --land to land a reviewed stack as one PR (one CI run instead of one per member), --restack-from to move a stacked PR off a closed or changed parent, --bot-review / --no-bot-review to force a PR bot's on-record review on or off, and --review-rounds N (0-10) to cap the local review loop — 0 skips it. CI is slow and a bot reviewer is slower; do not lean on either as a first pass. `--merge-only --pr <N> --expect-head <sha>` is a deprecated alias of `--pr <N> --to <first level>`, kept for one release.
---

# deliver

You are running the **deliver** skill. Goal: take whatever is on the current branch to `ready` with as few CI round-trips as possible, and, on the owner's Deliver click, on up the repo's [levels](#levels) to the one they clicked.

CI is slow and every avoidable push is a real cost — front-load everything locally before pushing. That includes the **review**: Phase 3 hands the change to the **review-loop** skill, which reviews and fixes it with fresh-context reviewers *before* the first push, so the diff that reaches GitHub is already hardened. A reviewer on the far side of the network — a bot, a person — is something this skill can put on the record (Phase 6b) but never waits on as a first pass.

**Without a click, stop at `ready`.** This is every run without `--to` (how **kickoff**, **pickup** and **overnight** call this): everything through Phase 6c runs — checks, confidentiality gate, review, PR, CI loop, the tracker's move to *in review*, QA where the repo gates on it — then Phase 7 assesses `ready`, writes the [Next moves](#next-moves), skips Phase 7b, and reports. Nothing is merged; the decision of how far to deliver stays with the owner. `--no-merge` is accepted and means the same. `--review-rounds 0` stops at `ready` too, and its Next moves say no local review ran.

**No review is requested without a click.** Requesting one exists to unblock a merge, and there is no merge to unblock; a human is going to open this PR anyway, which is the whole point of handing it back. Requesting one from here would page a colleague per item on an unattended `overnight` run — for a PR whose author has not yet looked at it. On a `REVIEW_REQUIRED` PR the Next moves offer one [review move](#review-moves) per candidate, so the owner picks who is paged; a Deliver click that still meets a missing approval requests the first candidate ([Deliver to a level](#deliver-to-a-level), step 8), unless Mergify [queues the PR unapproved](references/merge-queue.md#unapproved) or its author [needs no review](#review-bypass).

**Stacked mode:** when invoked with `--base <branch>`, that branch — not the repo's default branch — is what this PR targets and what every diff in this run is computed against. Its purpose is stacking: the parent branch is usually itself an open PR, so this PR's diff shows only the increment on top of it instead of replaying the parent's changes. Phase 0 resolves it once into `<BASE_REF>`; nothing downstream re-derives it. Phase 7's stacked-base check then does exactly what it always did — a base that is an open PR blocks the merge — which under `--base` is the expected outcome, not a surprise: land the parent first.

**Deliver to a level:** `--pr <N> --to <level>` carries out the owner's chosen move: it takes an existing PR up the repo's levels to `<level>` and stops there. deliver is resumable: it runs [its own procedure](#deliver-to-a-level), which works through the phases and skips every step whose [proof](#proof) still holds, so "Deliver to prod" the day after "Deliver to dev" only runs the promotion. It is also the executor behind a batched approval such as `overnight` track mode's merge train.

**A stack lands once:** stacked PRs reviewed together merge as one landing PR. CI runs once on that PR and once in a merge-queue batch, instead of a rebuild, a run and a batch per member. Every member's Next moves offer that first; see [Land a stack as one PR](#land-a-stack-as-one-pr).

## Arguments

- **`--pr <N> [--to <level>] [--parent <P> --parent-head <psha>]`** — deliver an existing PR, resolving its head yourself. Without `--to` (or with `--to ready`) it re-proves `ready` and refreshes the Next moves. With a higher level it needs the owner's click and runs [Deliver to a level](#deliver-to-a-level). `--parent` is for a PR that was stacked on PR `<P>` at head `<psha>`.
- **`--pr <N> --restack-from <built-on>`** — move a stacked PR off a parent that was closed, set aside, changed or merged, so it can land with others: [Restack](#restack). `<built-on>` is the parent commit the PR was built on.
- **`--land <a>,<b>,… [--to <level>]`** — build one landing PR for these stacked PRs and deliver it: [Land a stack as one PR](#land-a-stack-as-one-pr). To `ready` it needs no click; `--to` a higher level needs the land move's click.
- **`--pr <N> --request-review <login>`** — carry out a review move: request `<login>`'s review on PR `<N>`, then refresh the Next moves. Needs the owner's click; see [Request a review](#request-a-review).
- **`--no-merge`** — the default: stop at `ready`. Accepted so existing callers keep working.
- **`--merge-only --pr <N> --expect-head <sha> [--parent …]`** — deprecated, accepted for one release: the same as `--pr <N> --to <the first level above ready>`, with `<sha>` as the approved head. Unlike the old mode, that waits for the merge level's deploy too, and may push re-proven fixes.
- **`--base <branch>`** — target `<branch>` instead of the repo default, and compute every diff in the run against it. For stacking.
- **`--bot-review` / `--no-bot-review`** — force Phase 6b's on-record bot review on or off, overriding the `reviewer` profile knob for this run.
- **`--review-rounds N`** — cap Phase 3's local review at `N` rounds. **0–10, default 3.** Raise it for a change whose review keeps finding real defects. **Don't lower it to 1 or 2 to save time** — Phase 3 fixes what round 1 raises, and with `--quiet-rounds 1` a confirming round then has to fit inside the budget. (That confirming round is cheap: one reviewer on the fix commits, and it only has to come back free of blockers and majors, not free of nits. It runs only when round 1 fixed a blocker or major; a round 1 that confirmed nothing worse than a minor ends the loop, and the [minor batch](#minor-batch) then costs one more call.) At `N=1` any finding at all guarantees `budget-exhausted`, which Phase 7 reports as `blocked`, and the loop's own rules forbid buying more rounds by re-invoking. If you have already reviewed the work, pass `0`, not `1`. **`0` skips the review entirely**, so the run stops at `ready` with no review proof, and a later click runs the review first — see Phase 3. A value outside 0–10 is a stop, not a clamp: silently reviewing three times when someone asked for thirty is worse than refusing.

## Project specifics — read these first

This skill is repo-agnostic. The concrete commands, reviewer, and merge policy come from the repository you're running in. Before Phase 1, gather:

- **Check commands per package** — how to lint / typecheck / test / run codegen for each workspace. Derive from the repo's `AGENTS.md` / `CLAUDE.md`, per-package docs, and `package.json` (`scripts`) / `Makefile` / `justfile`. If the repo has a **`## Skill profile`** section in its root `AGENTS.md`, use that — it's the curated source. The CI workflow outranks docs and script names, but not a `## Skill profile` (curated on purpose, and what `upstream-pr` and `review-loop` read first): when docs or scripts disagree with the `run:` steps of the lint / format / typecheck jobs in `.github/workflows/*`, run what CI runs, flags included (a `--check` the `package.json` script lacks, a type-aware lint mode). Docs and scripts drift; CI is what turns the PR red.
- **Repo identity** — one call covers slug, default branch, and the audience the Phase 2b gate keys on:
  ```bash
  gh repo view --json nameWithOwner,defaultBranchRef,visibility,owner
  ```
- **PR base** — where this PR is meant to land. **The GitHub default branch is the last resort, not the first**: plenty of repos merge into `develop`, `next`, or a release line while `defaultBranchRef` still says `main`. First hit wins:
  1. the **`--base`** argument,
  2. the repo's agent config `baseBranch` (e.g. `.ai/agentic.config.json`),
  3. the `## Skill profile` key **`baseBranch`** in the root `AGENTS.md` / `CLAUDE.md`,
  4. what the PR template or CONTRIBUTING says ("Open PRs against `develop`"),
  5. the default branch from the `gh repo view` above.

  Same order `upstream-pr` uses, so the two skills cannot disagree about where a repo's work lands. Ignore a literal `"auto"` at tiers 2–3 — it means "detect", not a branch called `auto`. Phase 0 resolves it once into `<BASE_REF>`; every later phase uses that value rather than re-deriving a base of its own, and the report states which tier the value came from whenever it was not the default branch.
- **Review on the record** — the `## Skill profile` key **`reviewer`** (singular): a PR review bot's **login** (`copilot-pull-request-reviewer` is the usual one), set only by repos that want a bot review attached to the PR. Its presence is what switches Phase 6b on; `--bot-review` / `--no-bot-review` override it for one run. It is not the reviewer that hardens the change — that is Phase 3, and it runs whether or not this key exists.
- **Human reviewers** — the `## Skill profile` key **`reviewers`** (plural), a distinct knob: the candidates the [review moves](#review-moves) offer, in order, and the one a Deliver click requests when it meets a missing approval the clicker cannot bypass ([Deliver to a level](#deliver-to-a-level), step 8). Unset, candidates are derived from recent merged PRs.
- <a id="review-bypass"></a>**Review bypass** — `reviewBypassAuthors` in the release target's `.ai/agentic.config.json`: the GitHub logins whose PRs merge without a peer's approval. Missing or empty: nobody's. Read it once per run, before the first review move or merge:
  ```bash
  git fetch -q origin <release target>
  git show "origin/<release target>:.ai/agentic.config.json" 2>/dev/null | jq -r '.reviewBypassAuthors // [] | .[]'
  ```
  When the PR's author is listed, `REVIEW_REQUIRED` is expected: list no review moves, request no one, and never ask anyone to approve on GitHub; a Deliver click merges through the repo's merge path ([Deliver to a level](#deliver-to-a-level), step 8). The list is the repo's word: trust it over deliver's own reading of a queue config. With no merge queue, only an admin's click can merge past GitHub's review rule, so a `write` or `maintain` clicker gets no Deliver move there; `Now: blocked (GitHub wants an approval reviewBypassAuthors waives: add a merge queue, or an admin delivers it)`.
- **Levels** — read from the repo's workflows, never configured: see [Levels](#levels). An `ownerCanSelfMerge` profile key is ignored; the owner's click is what authorizes `--admin` ([Deliver to a level](#deliver-to-a-level), step 8), except where a merge queue runs.
- **Label names** — every label this skill sets or gates on is a role whose name the repo may change or turn off in `labels.roles` of `.ai/agentic.config.json`; the names below are the defaults. Read them per [references/labels.md](references/labels.md) before the first label is set or read, add labels only through its guard, and skip a role the repo set to `null`.
- **Merge queue** — read from the repo, never guessed: a `labels.roles.enqueue` label, a Mergify config with queue rules, or a GitHub `merge_queue` ruleset on the base. Then step 8 enqueues instead of merging, per [references/merge-queue.md](references/merge-queue.md).
- **Its own delivery skills** — a repo whose agent docs route PRs through its own delivery skills (an Open Mercato app that carries the `om-*` pipeline in `.ai/skills`) delivers through those. There, this skill may still take a change to `ready` when another skill calls it, but it never merges or promotes, and lists no moves: the merge belongs to that pipeline, so name it in the report instead.
- **QA gate** — `qaGate: true` and `labels.enabled: true` in the release target's `.ai/agentic.config.json` switch Phase 6c on: deliver labels the PR `needs-qa` or `skip-qa` (the `qaGate` and `qaSkip` roles) and has the `om-auto-qa-pr` skill QA a change that needs it. See [references/qa.md](references/qa.md).
- **Dev-server / port convention** — if the repo documents one (e.g. a worktree port rule), follow it whenever you need to start a service for a local test.
- **Tracker + its status vocabulary** — from the `## Skill profile` (`tracker`). If the repo documents which states mean *in progress*, *in review* and *done*, this skill moves the task along with the PR (Phases 5b and 7b). If it documents a tracker but no vocabulary, don't guess at state names — report the task's current state in Phase 8 instead.

If a needed value isn't documented and you can't infer it, ask the user rather than guessing.

## Levels

A **level** is how far a change has gone. `ready` is built in and always first: checks, review loop, QA evidence when the PR needs it, CI green, nothing merged. Every level above it is a stage the repo's own pipeline reaches, read from the repo, never configured. Derive them once per run, from the release target's copy (`git show origin/<release target>:.github/workflows/<file>`; the release target is defined under [Deliver to a level](#deliver-to-a-level)), in this order; the first source that yields a level wins:

1. **Workflows.** Read each file's `on:`, `name:`, its jobs' `environment:` and their `uses: ./.github/workflows/…` calls. A workflow is a candidate when it deploys or releases: a job has an `environment:`, or its name or file says deploy, release or publish. These are never levels: CI, lint and test workflows; preview workflows (triggered by `pull_request`); cleanup (a closed PR, a reaper); image builds; scheduled jobs; and a workflow only another one calls (`workflow_call`), which belongs to its caller. A candidate whose trigger ties it to the default branch is a level:
   - **Reached by the merge:** a `push` to the default branch, or a `workflow_run` of a non-level workflow (CI) on it. Several such workflows are one level. When a `paths` / `paths-ignore` filter excludes every file in this PR's diff, the workflow will not run for this merge: leave it out for this PR.
   - **Follows a level by itself:** a `workflow_run` of a level's workflow.
   - **Dispatched:** only `workflow_dispatch`, with an input that takes a commit SHA or a ref. deliver dispatches it for the merge commit, then watches it. A dispatch with no such input (no inputs, a choice of environment, a release tag) is not a level; list it as skipped under `Levels read`.
2. **Prose.** A repo with no such workflow that describes its deploy in its `AGENTS.md` or README ("merging to main deploys to staging") takes its levels from that text.
3. **Default.** Otherwise there is one level, `merged`.

**Names.** A level is named by the stage word in its workflow's `name:` or file name: `dev`, `staging`, `prod` (also `production`), `released` (also `release`). Without one, use the farthest stage word in its environment names, else the file name without `.yml`. Environment names often name a credential scope (`om-preview` on a dev deploy), so they come second. A merge level of several workflows takes the farthest name, in the order `dev` < `staging` < `prod` / `released`; a workflow without a stage word never names it while another has one. A merge level that none of the PR's workflows reach is `merged`. Order: `ready`, the merge level, each level that follows it, then the dispatched ones.

**Proof.** A level is reached when its workflow run succeeded for the merge commit, or for a later commit on the default branch that contains it (`git merge-base --is-ancestor <merge> <run headSha>`), since a later push deploys the merge too. For a dispatched level, `headSha` is the branch the run started on, not the input, so only a run this session dispatched for the merge commit, or one whose `displayTitle` names a commit that contains it, is proof. Otherwise dispatch it again: a repeated deploy of the same commit costs a run, a promotion skipped on a guess ships nothing.

Worked readings: a dev deploy on push, a staging deploy on `workflow_run` of it, and a prod deploy dispatched with a `sha` input give `dev` → `staging` → `prod`. Dev and prod deploys that both run on push give one level, `prod`: merging reaches both. A release workflow on `workflow_run` of CI gives `released`. A path-filtered push deploy of a side service (`paths: apps/<service>/**`) is part of the merge level only for a PR that touches those paths. A workflow that doesn't fit these rules can be misread; that is why the Next moves list the levels read and where each came from. The fix for a wrong read is the workflow or a sentence in `AGENTS.md`, not a setting.

## Proof

deliver writes no state of its own. Every step is skipped when proof that it already covered this change still holds, and every proof is something that already exists: what this session did, review-loop's state, or GitHub. **This change** means the PR's own diff, keyed on its patch-id, so a rebase that leaves the diff alone keeps every proof:

```bash
"${CLAUDE_SKILL_DIR}/scripts/patch-id.sh" origin/<baseRefName> HEAD <proven-sha>   # equal second columns: same change
```

- **Phase 2, local checks:** this session ran them on a head with the same patch-id; or CI is green on the PR's head and that head's patch-id equals HEAD's. CI runs the same gates.
- **Phase 3, review:** this session's own review of a head with the same patch-id; or review-loop's `state.json` with `sources.local.exit: converged` at a `sources.local.reviewed_oid` whose patch-id equals HEAD's, with no blocker or major open. No such proof (a fresh session without that file): the review runs again.
- **QA evidence:** a QA pass, or a human's `qa-approved` pinned by a `QA head:` comment, that names the head it tested, posted by a collaborator with write access, where that head's patch-id equals HEAD's: [references/qa.md](references/qa.md).
- **Phase 4, push:** the PR's `headRefOid` equals HEAD.
- **Phase 5, PR:** the PR exists; its update path runs.
- **Phase 6, CI:** never skipped. CI has to be green on the head being merged, and a green run already on it is that proof.
- **The merge:** the PR is `MERGED` with this change (step 1 of [Deliver to a level](#deliver-to-a-level)).
- **Each level above the merge:** its proof under [Levels](#levels).

A missing proof means the step runs; never skip on a guess. A skip never weakens the merge gate, because CI still has to pass on the head being merged. The report lists each skipped step and the proof it reused.

## Next moves

The owner makes one decision per change: how far to deliver it. deliver hands it over as a **Next moves** block. **Every run's final message ends with it**, including a run that stops at a hard stop, waits on CI or a review, or has reached the top level: then the block has `Now:` and no moves. It decides what the moves are; how they are shown is the host's business. A host that turns choices into buttons (Paseo's asks plugin, for one) makes one button per move and owns the rest: subscribing to the PR, marking it waiting, closing it once it is done. In a plain chat the block is text the owner can copy. Don't drive a host's tool from here; write the block.

```
Next moves — PR #<N>: <one plain line on what it does>
Now: ready | on <level> | waiting on <what>
Levels read: dev ← deploy-dev.yml (push to main); prod ← deploy-prod.yml (dispatched); skipped: <workflow> (<why>)
Proof: review <…>; CI <…>; QA <…>
- Request review from <login>: "Request review on PR #<N> from <login>" → /deliver --pr <N> --request-review <login>
- Land as one PR to <level>: "Land #<a>, #<N> as one PR to <level> (offered at <a>@<sha>, <N>@<sha>)" → /deliver --land <a>,<N> --to <level>
- Deliver to <level>: "Deliver PR #<N> to <level> (offered at <head sha>)" → /deliver --pr <N> --to <level>
```

- **Moves:** on a [stack member](#land-a-stack-as-one-pr), the land moves first; then any [review moves](#review-moves), then one Deliver move per level above the current one, up to the clicker's cap, lowest first. The first move is the recommended one. The instruction is exact, because a host sends it back verbatim; add `--parent <P> --parent-head <psha>` for a child stacked on an open PR. No "when green" variants: every move waits for green, because waiting is the agent's job.
- **The clicker's cap.** The clicker is the host's `gh` user:
  ```bash
  gh api user --jq .login
  gh api repos/<SLUG>/collaborators/<login>/permission --jq .permission   # admin | maintain | write | triage | read
  ```
  `read` or `triage` gets no moves; say why. `write` and `maintain` get every level; on a `REVIEW_REQUIRED` PR they also get review moves, and their Deliver click waits for the approval (step 8). `admin` gets every level, and their click merges past a missing approval (step 8), except through a merge queue. Where Mergify [queues the PR unapproved](references/merge-queue.md#unapproved), or its author [needs no review](#review-bypass), no clicker gets review moves and any click enqueues it, or merges it as step 8 says, without one ([review bypass](#review-bypass) names the one case with no move). A dispatched level whose environment has required reviewers that don't include the clicker (`gh api repos/<SLUG>/environments/<env> --jq .protection_rules`) caps the moves below it.
- <a id="review-moves"></a>**Review moves.** The owner picks who reviews; deliver never picks a person silently. Read `gh pr view <N> --json reviewDecision,reviewRequests,author`. List review moves when all five hold: `reviewDecision` is `REVIEW_REQUIRED`, `reviewRequests` is empty, Mergify does not [queue it unapproved](references/merge-queue.md#unapproved), its author is not in [`reviewBypassAuthors`](#review-bypass), and the clicker cannot merge past the missing approval (`viewerCanMergeAsAdmin` is false, or a merge queue runs). Give one `Request review from <login>` move per [review candidate](#review-candidates).
  <a id="review-candidates"></a>**Review candidates** are this one list, used by the review moves and by step 8 alike. Take the `reviewers` knob in its order; when it is unset, take who reviewed the most of the last 20 merged PRs, each reviewer counted once per PR. From either source drop the PR author (requesting them returns `422`), the clicker (useless as their own reviewer), the `reviewer` bot and any other bot, and anyone without write access (their approval does not satisfy the branch rule). Keep the first three:
  ```bash
  export AUTHOR=<PR author login> LOGIN=<clicker> REVIEWER=<the reviewer knob, or empty>
  if [ -n "$KNOB" ]; then printf '%s\n' $KNOB    # the reviewers knob, space-separated, in order
  else gh pr list --state merged --limit 20 --json reviews \
    --jq '[.[] | [.reviews[].author.login] | unique[]] | group_by(.) | sort_by(-length) | map(.[0]) | .[]'
  fi | while read -r c; do
    case "$c" in "$AUTHOR"|"$LOGIN"|"$REVIEWER"|*'[bot]'|copilot-*) continue ;; esac
    case "$(gh api "repos/<SLUG>/collaborators/$c/permission" --jq .permission 2>/dev/null)" in
      admin|maintain|write) echo "$c" ;;
    esac
  done | head -n 3
  ```
  With no candidate, list no review moves and say in `Now:` that the PR needs a reviewer the owner names. A requested review or a `CHANGES_REQUESTED` decision gets no review moves. A review move's instruction runs [Request a review](#request-a-review). A review move pages a person, so run one only on its click, like any move.
- **Not ready:** no moves, except for a PR that only waits on its parent PR (its move waits for the parent). `Now:` says what blocks. A hard stop is not ready: list no moves, even the one just chosen.
- **Blocked:** `Now: blocked (<reason>)` and what clears it, in the owner's terms. Don't ask the owner to do what a move would do: a chosen move is already the QA sign-off, so never say QA sign-off or `qa-approved` is still needed. The one exception is a QA `FAIL` whose steps were all refuted or handed up ([Phase 6c](#6c-qa--only-if-the-repo-gates-on-it)): no move signs that off, so say what clears it, a write collaborator's `qa-approved` with a `QA head: <sha>` comment for this head.
- **Waiting:** while carrying out a move, `Now:` says what it waits on (`CI on #<N>`, `staging deploy`) and the moves are empty. When the owner's move is next, list the remaining ones. At the top level: `Now: on <level>`, no moves.

## Request a review

`--pr <N> --request-review <login>`. **Run it only on the owner's own instruction in this session**, as for [Deliver to a level](#deliver-to-a-level): it pages a person.

1. Read `gh pr view <N> --json author,reviewDecision,reviewRequests`. Refuse when `<login>` is the PR author, since GitHub answers `422`. When `<login>` is already requested, skip step 2.
2. `gh pr edit <N> --add-reviewer <login>`. Any error means `blocked: <error>`.
3. End as `--pr <N>` does: re-prove `ready` from proof and write the Next moves with `Now: waiting on <login>'s review` and the Deliver moves. A later Deliver click waits for this review rather than requesting another (step 8).

## Land a stack as one PR

Stacked PRs exist for review. Landing them one at a time costs, per member, a rebuild, a CI run and a merge-queue batch, because a queue batches only PRs that target the release target. A **landing PR** carries every member's head at once, so the set costs one CI run and one batch. Once the members have been reviewed, the landing PR is the default way in.

**Members.** These are the PRs reviewed together:
- If an open PR combines this one with others so they can be tried together (a combined preview), the members are every PR its body names as merged, including those it says another one includes. Look for it only when this PR is stacked (its base is an open PR's head branch, or open PRs target its head branch): run `gh pr list --state open --search "<N> in:body"`, then keep a hit only if it targets the release target and its head contains this PR's head and at least one other PR's head.
- Otherwise the members are this PR's connected stack: walk down through each base to the PR on the release target, and up through every open PR stacked on a member's head branch.

Order them so each parent comes before its children; within that, follow the combined PR's order, else PR number.

A member **stays out**, together with everything stacked on it, when it has any of these:
- a hard stop (step 1 of [Deliver to a level](#deliver-to-a-level));
- a `CHANGES_REQUESTED` review;
- an unresolved human thread;
- a red check on its head;
- a head that is not a same-repo feature branch;
- a head that does not contain its parent member's head (not restacked since its parent changed);
- a finding on record against it: a blocker or major open in its review-loop `state.json` when this checkout has one, or a QA failure. Missing local review state keeps no member out: the landing PR's own review covers the code.

A member already merged on its own leaves the list; the members stacked on it stay, once restacked onto the release target.

**The land move.** List it on every member while two or more members remain, one per level, as the first and recommended move, ahead of any review or Deliver move:

```
- Land as one PR to <level>: "Land #<a>, #<b> as one PR to <level> (offered at <a>@<sha>, <b>@<sha>)" → /deliver --land <a>,<b> --to <level>
```

The per-PR moves stay listed after it. They are the right choice when:
- the owner wants a bottom PR shipped now;
- a member must stay revertable on its own;
- the members were not reviewed together.

Independent PRs on the release target get no land move: a merge queue already batches them.

`--land <a>,<b>,… [--to <level>]`, members in the order above:

1. **Members.** Read each one as step 1 of Deliver to a level does, and drop any member that stays out (with everything stacked on it); name each one dropped and why.
   - Each member's base must be the release target or another remaining member's head branch. Otherwise its head carries code no listed PR's review covers: drop it too.
   - Each member's head must be the one the instruction names, or a later one that passes [same change](#same-change) against its base. Otherwise drop it as `changed since approval`.
   - Stop when fewer than two members remain, and offer the per-PR moves instead.
   - Under `--to`, [disarm](#disarm) every member that remains, so none merges on its own while the landing PR is in flight.
2. **Find the landing PR.** Reuse the first of these that exists:
   - an open same-repo PR whose head branch is `land/<first member's number>` (an earlier land run);
   - a combined preview that carries no hard-stop label, was opened by the clicker's login, and passes step 4 with its head checked out. A draft is fine: mark it ready. Each of its commits that is neither a merge nor a member's commit is either a **fix** the combination needs (a stub, a baseline, a semantic conflict) or **preview-only** (preview data, a do-not-merge note). Judge each one from its diff. A preview-only commit rules the preview out.

   [Disarm](#disarm) a reused landing PR before any push, whatever `--to` says.

   With neither, build a new one in step 3. A combined preview's fix commits are then cherry-picked onto it after the build, and its merge commits are the reference for the same conflicts. When the release target has moved since, three-way merge a resolution in (`git merge-file`) rather than copying it.
3. **Build** in this checkout, not a new worktree: Claude Code's sandbox refuses writes to a linked worktree's git folder. Note the branch you are on, and stop with `blocked: uncommitted changes` if `git status --porcelain --untracked-files=no` prints anything. Then:
   ```bash
   git fetch origin <target> pull/<a>/head pull/<b>/head …
   git switch --no-track -C land/<first> <existing landing head, else origin/<target>>
   "${CLAUDE_SKILL_DIR}/scripts/land-stack.sh" build origin/<target> '#<a>@<head>' '#<b>@<head>' …
   ```
   Write each command out in full, as above: no `$(…)`, loops, or variables set from them. The sandbox can't check those before they run, so it asks, and a headless run is refused. `--no-track` keeps git from writing an upstream to `.git/config`, which the sandbox also refuses.
   - The build merges only the heads no later member contains.
   - Exit 3 means a conflict. Resolve it so that every member and the release target keep doing what they did, `git add` the files, `git commit --no-edit`, and rerun.
   - If it can't be resolved that way, report `blocked: conflict between #<x> and #<y>`.
   - Exit 2 means an unknown or unfetched head: fetch it and rerun.
   - On a reused landing branch, step 4 can fail because a member was dropped or moved since. Then rebuild from `origin/<target>` and, once steps 4–5 pass, push with `--force-with-lease`, after disarming the landing PR.
4. **Verify:** on `land/<first>`, run `"${CLAUDE_SKILL_DIR}/scripts/land-stack.sh" verify origin/<target> <the same members> fix:<sha>…`, passing as `fix:` only the commits this run made in step 5 and the preview fixes it cherry-picked. It fails on a missing member, or on an `extra` commit that is neither a merge nor a listed fix.
5. **Run Phases 1–3 on the landing branch** as on any branch: checks, the confidentiality gate, and the review of its whole diff. The review costs tokens, not CI, and it is the landing PR's review proof. A check that fails only on the combination (a budget, a baseline, a generated file) gets a fix commit; run step 4 again with it.
6. **Title, body, labels.**
   - **Title:** `"${CLAUDE_SKILL_DIR}/scripts/land-stack.sh" prefix origin/<target> <a> <b> …`, given the members' numbers; it reads their titles itself, so never paste a title into the command line. It prints the highest type among the members, plus `!` if any member is breaking. Add a subject naming what lands. Exit 1 means the repo doesn't use conventional titles; write the title freely.
   - **Body:** a short paragraph on what lands, then one `Lands: #<m> @<head sha> <title>` line per member, then every member's `Closes`/`Refs` lines, its upgrade or migration notes and its Open questions, wherever in its body they are written. List each `resolution` and `fix` commit from step 4 as "not in any member's diff".
   - **Labels:** add them through [references/labels.md](references/labels.md)'s guard, by role. Take the union of the members' labels, minus claim, queue, QA sign-off and other pipeline-state labels. The stricter of two QA or risk labels wins (`needs-qa` over `skip-qa`), and keep one changelog-group label, the one matching the title's type.
7. **Deliver it.** Run Phases 4–7 on the landing PR: one CI run, and QA (Phase 6c) once on the whole set. Comment on each member: "Landing in #<L> with #<others>." The members stay open, because they hold the review record.
8. **With `--to <level>`:** run [Deliver to a level](#deliver-to-a-level) on the landing PR. The land click is the owner's click for it.
9. **On every exit**, switch back to the branch you started on and delete the local `land/<first>` branch.

<a id="after-a-landing-merge"></a>**After a landing merge**, which [Phase 7b](#7b-tracker--close-the-task) runs on every merge path. It is idempotent, so a resumed run repeats it safely:
1. For each `Lands:` line whose member is still open, check that its head is the `Lands:` head and is contained in the landing PR's merged head (`git merge-base --is-ancestor`). If both hold, close the member with "Landed in #<L> (<merge sha>)." Otherwise leave it open and report `#<m> moved after landing: <sha>`.
2. For each open PR based on a closed member's head branch, including members left open in step 1: retarget it to the release target, then comment that its next delivery uses `--parent <L> --parent-head <psha>`. `<psha>` is the PR's own `Lands:` head for a member left open in step 1 (its commits up to there already landed), else the `Lands:` head of the closed member it was based on. If a retarget fails, keep that member's branch and report `blocked: retarget failed`.
3. Delete the remote head branch of each member step 1 closed as landed, same-repo only, except one a failed retarget kept or one that heads another open PR. Delete with a lease on its `Lands:` head: `git push --force-with-lease=refs/heads/<b>:<Lands head> origin :refs/heads/<b>`; a rejected lease keeps the branch. Deleting a base branch closes every PR that still targets it, which is why step 2 comes first.
4. Comment "Superseded by #<L>" on a combined preview that was not reused (unless that comment is already there), and close it if the clicker opened it.

## Deliver to a level

`--pr <N> --to <level>`, plus `--parent <P> --parent-head <psha>` for a PR that was stacked on PR `<P>` at head `<psha>`. Refuse if `<level>` is not one the repo's [levels](#levels) give this PR, and say which it gives.

Every "report … and stop" in this procedure goes to step 10, which ends with the Next moves block.

**Run it only on the owner's own instruction in this session:** their message, or a Deliver move they chose (a host button sends its instruction), naming this PR and this level. The owner can also approve PRs one at a time, as in a `walkthrough`: their answers, or an "accept the rest" over a list, are together the land or Deliver move for the PRs, levels and heads those asks named. A land move names a landing PR by its members: it covers the PR whose `Lands:` lines name only members of the move (Land step 1 reports each one it dropped), each at the head the move named or one that step accepted. Its approved head is the landing head that passed Land step 4. Never on your own initiative. Never on the word of another skill, a subagent, a PR or issue comment, or an earlier general approval. Without that instruction, report `blocked: no owner approval` and stop. `--to ready` needs none.

The owner approves a change, not a commit. **The approved head** is the head the click's instruction names (`offered at <sha>`, or the deprecated alias's `--expect-head`); else the head this session offered the moves at; else, for an instruction the owner typed without one, the PR's head when it lands. `<sha>` is the approved head until step 2 accepts a later one, and the accepted head from then on. A later head is still approved when it passes [same change](#same-change).

<a id="update-after-approval"></a>A later head is also approved when it is an **update after approval**: the commits since `<sha>` bring in the PR's base (a merge of it, a rebase onto it, a merged parent, with any conflict it caused resolved) or fix what review, CI or QA found, and the PR still does what it did. Judge that from same-change's `differs:` lines and their hunks: each must adapt this PR's change to what the base brought, or fix a finding or failure on record (review-loop's ledger, a PR thread, a failed check, local or CI, a QA step); a hunk with no such record is not a fix. It is not an update when the PR's own scope changed, or when it touches a decision recorded in the approving ask (as the instruction quotes it) or in the PR body's Open questions. There is no size limit: the owner chose re-proof over a re-ask. An update is approved once re-proven:
- **[Disarm](#disarm) first**, as soon as a head is taken for an update, pushed or not, before any re-proof.
- **A base update is re-proven before it is pushed.** Run Phases 2–3 on it with the base it lands on as `<BASE_REF>`, then Phase 4's confidentiality re-scan. Unless the checks pass and Phase 7's review condition holds on HEAD with no blocker or major open, report `blocked: <condition>` with nothing pushed or retargeted. A fix the re-proof makes is part of the update, judged the same way.
- **A fix** is pushed as the phase that made it says, once the queue is disarmed; step 2 then takes its head, and step 5 re-proves it there.
- **Push** with `git push --force-with-lease=refs/heads/<headRefName>:<sha> origin HEAD:refs/heads/<headRefName>`, `<sha>` being the head the remote has (on the rebase path, rebase-and-prove steps 3–4 do it). A rejected lease means step 2 on the new head; any other failure, `blocked: push failed: <git message>`. Only after the push, use `HEAD` as `<sha>`.
- **Already on the remote** (a queue's or a person's update): it becomes `<sha>` once disarmed; step 3 (on a later return, step 2) checks it out and step 5 re-proves it, pushing only its fixes.
- **Then** step 5 re-runs what else the new patch-id lost (QA where `needs-qa` gates) and step 6 waits for every check green.
- **Tell the owner** once the re-proof holds and its head is on the remote (pushed, or already there), in one FYI comment that passes the Phase 2b gate: `gh pr comment <N> --body "Updated after approval: <what the update changed>. Re-proven at <sha>: checks and review; CI and QA gate the merge."` It is the record a later run reads (`gh pr view <N> --json comments`): a head this account's FYI names re-proven is accepted as `<sha>`, with no disarm.

Anything else is `changed since approval`. Report it, naming what changed. An update this run made is first re-proven and pushed as above, so the moves name a head the owner can read; then list the moves again at that head, for a new choice. The approval replaces nothing else: `ready` still needs its proofs.

<a id="disarm"></a>**Disarm before every push.** A PR that is queued, has auto-merge on, or carries the enqueue label can merge a pushed head, or re-enter the queue, before anything re-proves it. So every push this procedure makes comes after this step, including those of the phases step 5 runs (Phase 4, Phase 6's *Push the fix*, Phase 6b's bot round). Run [Detect](references/merge-queue.md#detect) first, then apply each line its findings call for:
- **[Label-free auto-queue](references/merge-queue.md#label-free):** send `@mergifyio dequeue` when the PR reads [already queued](references/merge-queue.md#already-queued) or the [last queue command](references/merge-queue.md#last-queue-command) is a `queue`; then report `blocked: queue re-arms on push` and stop, with nothing pushed. Mergify may queue any new head of this PR on its own, pushed or already on the remote, so no re-proof can be trusted to gate its merge. It clears once the Mergify config gates queuing this PR on a label, or the owner takes the update through by hand; then deliver again.
- **Trigger labels:** the `enqueue` role's and each label [Enqueue](references/merge-queue.md#enqueue)'s Mergify cases 1–2 read from the config. Remove each one that is on. Removing it dequeues the PR, since Mergify drops a PR whose conditions stop matching; Mergify may not have processed the removal yet, so the PR can still read as queued.
- **Mergify's `@mergifyio dequeue`**, when the [last queue command](references/merge-queue.md#last-queue-command) is a `queue`, or, with no trigger label (case 3), while the PR reads [already queued](references/merge-queue.md#already-queued). A PR the command dequeues never rejoins on its own, so Enqueue then posts `@mergifyio queue` again.
- **GitHub**, auto-merge included where no queue runs: read the PR's [`id`, `isInMergeQueue` and `autoMergeRequest`](references/merge-queue.md#github-state). Run `gh pr merge <N> --disable-auto` when `autoMergeRequest` is non-null, and `gh api graphql -f query='mutation{dequeuePullRequest(input:{id:"<id>"}){clientMutationId}}'` while `isInMergeQueue` is true.

Only step 8 enqueues or merges again, so only once steps 5–7 have re-proven the head: a converged review, CI green, QA where it gates.

Resolve `<SLUG>` as Phase 0 does before step 1; any `gh api` error in this procedure means `blocked: <error>`.

**Release target** means the default branch, or the base from tiers 2–4 of the PR-base list in Project specifics. **Gather Project specifics first:** this procedure uses the `reviewers` knob and the repo's merge-blocking labels.

<a id="rebase-and-prove"></a>**Rebase-and-prove `(<from>, <onto>)`.** Step 4 uses this procedure, run in step 3's working copy detached at `<sha>` (`git switch --detach <sha>` first if it is on the PR's branch):
1. Run `git fetch origin <onto>`, then `git -c rebase.updateRefs=false rebase --onto origin/<onto> <from>` on the detached HEAD. On a conflict, resolve it so the PR keeps doing what it did, then `git add <files> && GIT_EDITOR=true git rebase --continue`, for each conflicted commit. When it can't be resolved without changing the PR's scope or a decision in the ask, run `git rebase --abort`, report `conflict on rebase` and stop.
2. In one shell invocation:
   ```bash
   set -o pipefail
   OLD=$(git diff --no-color --no-ext-diff --no-textconv --binary <from> <sha> | git patch-id --verbatim) &&
   NEW=$(git diff --no-color --no-ext-diff --no-textconv --binary origin/<onto> HEAD | git patch-id --verbatim)
   ```
   Both values must be non-empty. `--verbatim` counts whitespace and needs git ≥ 2.39. On any error or an empty value, report `blocked: cannot prove the rebase` and stop. Equal values: the rebased head is approved by the proof. A mismatch (a resolved conflict, or a base that moved under the hunks): apply the [update](#update-after-approval) test, judging each file `<f>` whose `git diff <from> <sha> -- <f>` and `git diff origin/<onto> HEAD -- <f>` differ by `git patch-id --verbatim`. An update is re-proven as that paragraph says, with `origin/<onto>` as `<BASE_REF>`, before step 3; steps 3–4 then retarget and push it. Anything else is `changed since approval`.
3. [Disarm](#disarm). Then, if `baseRefName` is not `<onto>`, run `gh pr edit <N> --base <onto>`. If that fails, report `blocked: retarget failed` and stop. Retarget before pushing, so the CI the push triggers runs against the right base.
4. Push to the named ref, never with a bare refspec: `git push --force-with-lease=refs/heads/<headRefName>:<sha> origin HEAD:refs/heads/<headRefName>`. The lease fails if anyone else pushed. If the push fails, restore the old base when it still exists and differs from `<onto>` (`gh pr edit <N> --base <old baseRefName>`). Then report `changed since approval` if the lease was rejected (`stale info` or `rejected`), otherwise `blocked: push failed: <git message>`, and stop.
5. Use the pushed head as `<sha>` from here on, and name it in every later report.

<a id="same-change"></a>**Same change `(<approved>, <head>)`.** Decides whether `<head>` carries the change the owner approved at `<approved>`, by comparing the PR's own diff at both heads instead of the SHAs. After `git fetch origin`, run:
```bash
"${CLAUDE_SKILL_DIR}/scripts/same-change.sh" origin/<baseRefName> <approved> <head>
```
It compares `git patch-id --verbatim` of `git diff <merge-base>..<head>` for each head. Hunks in `*.md` files and under any `docs/` or `.ai/` directory may differ, so a doc-only conflict resolution counts as unchanged. Agent instructions (`AGENTS.md`, `CLAUDE.md`, `SKILL.md`, `.ai/skills/`, `.agents/`) count as code; every other hunk must match exactly. Its `differs:` lines name the files the update touched.
- Exit 0, `same change`: `<head>` is approved. Use it as `<sha>` from here on (once step 3 has set up the working copy, `git switch --detach <sha>` in it), and keep the `differs:` lines for the report.
- Exit 1, `changed`: apply the [update](#update-after-approval) test above.
- Exit 2: `blocked: <its error>`.

**Steps:**

1. **Read the PR:**
   ```bash
   gh pr view <N> --json state,isDraft,headRefName,headRefOid,baseRefName,reviewDecision,latestReviews,mergeStateStatus,labels,isCrossRepository,mergeCommit,body
   ```
   Then, in order:
   - **Already `MERGED`:**
     - `headRefOid` equals `<sha>`, passes same change, or this account's FYI (`gh api user --jq .login`) names it re-proven: the merge is proven. Run Phase 7b if it hasn't run (a run that died after the merge); if it has, a landing PR still runs [After a landing merge](#after-a-landing-merge). Then go to step 9.
     - Otherwise, with `--parent`: fetch `<sha>`, `<psha>` and `mergeCommit.oid`. If any is missing, report `blocked: cannot verify the merged change`. If all three are present, compare `git diff <mergeCommit.oid>^ <mergeCommit.oid>` with `<psha>..<sha>` by patch-id: equal means the merge is proven, run Phase 7b if it hasn't run, then go to step 9; different means `blocked: merged with a different change`.
     - Otherwise: report `blocked: merged with a different change`.
   - **Hard stop:** report `blocked: <reason>` and stop when any of these holds. A click never overrides one:
     - the PR is not open, or is a draft;
     - it carries a hard-stop label (`stops` in [references/labels.md](references/labels.md): `holds[]` plus `qaFailed`, by default `do-not-merge`, `blocked`, `qa-failed`), or a label the repo's docs name as merge-blocking;
     - a latest review by anyone but the clicker is `CHANGES_REQUESTED`;
     - a person (an author whose `__typename` is not `Bot`; GraphQL logins carry no `[bot]` suffix) opened a review thread that is unresolved: `gh api graphql -f query='query{repository(owner:"<o>",name:"<r>"){pullRequest(number:<N>){reviewThreads(first:100){totalCount nodes{isResolved comments(first:1){nodes{author{__typename login}}}}}}}}'`. If `totalCount` is above 100, report `blocked: too many threads to verify`. An unresolved bot thread is not a hard stop; Phase 6b works it in step 5.
   - **A landing PR's members:** for each `Lands:` line, the member must still be open (or closed as landed by this PR), with no hard stop above and its head at the `Lands:` head. Commits added to the landing PR since Land step 4 are judged like any PR's, by step 2. A member's hard stop reports `blocked: <reason> on #<m>`; a moved head reports `changed since approval`, and the members' Next moves offer the land move again. Step 8 repeats this before it merges or enqueues.
   - **Not a feature branch:** `headRefName` is a release target, or a protected branch (`gh api repos/<SLUG>/branches/<headRefName> --jq .protected`), or the PR comes from a fork. Report `blocked: head is not a feature branch` and stop.
2. **Head check.** If `headRefOid` differs from the approved head, apply the approval rule above: the same change carries on, an [update after approval](#update-after-approval) carries on to be re-proven, anything else stops there. Each later return to this step that accepts a head runs `git switch --detach <sha>` in the working copy (set up as step 3 does, if this run had none) and goes on from step 5, so steps 5–7 re-prove it before step 8.
3. **Setup.** When the current checkout is the PR's branch at `<sha>`, work in it. Otherwise work in this checkout too, detached at the PR's head, not in a new worktree: Claude Code's sandbox refuses writes to a linked worktree's git folder (`git worktree add` fails with `could not create directory of '.git/worktrees/…': Operation not permitted`). Note the branch you are on (`git branch --show-current`; empty means a detached HEAD, so note `git rev-parse HEAD`), and stop with `blocked: uncommitted changes` if `git status --porcelain --untracked-files=no` prints anything. Then:
   ```bash
   git fetch origin
   git switch --detach <sha>
   ```
   Run every later git command in this working copy, and on every exit switch back to what you noted (`git switch <branch>`, or `git switch --detach <noted sha>`). Detached, the named branch is never touched: every push the phases make goes to the named ref with a lease, as in rebase-and-prove step 4, and every `gh pr` call names `<N>`. A detached HEAD has no branch name, so review-loop's run directory is still the PR branch's: `<runs>/review-loop/<headRefName, / as ->/`. Read its `state.json` there for the review [proof](#proof), and point the loop at that directory when it runs.
4. **Base.**
   - **No `--parent`:** `baseRefName` must be a release target. If an open PR heads it instead, the click waits for that parent to merge, as it waits for CI: report `Now: waiting on #<n> merged`, and `blocked-on-parent-PR #<n>` until it lands. Any other base: `blocked: base is not a release target`, and stop.
   - **`--parent` given:** read the parent with `gh pr view <P> --json state,headRefName,baseRefName,headRefOid,mergeCommit`. Stop with the named report if any check fails:
     - the parent is not `MERGED`: `blocked-on-parent-PR #<P>`. A parent closed as landed counts as merged: when a `MERGED` PR's `Lands:` line names `#<P>` at a head that contains `<psha>`, use that PR as `<P>` from here on, keeping `<psha>`;
     - its `baseRefName` is not a release target: `blocked: base is not a release target`;
     - `<psha>` is neither the parent's `headRefOid` nor an ancestor of it: `blocked: parent head mismatch`. The train stacks one level deep and this procedure never rebases a PR that has children, only merges its base in, so a later parent head is an update the parent's own delivery re-proved, and the child still rebases from `<psha>`;
     - the child's `baseRefName` is neither the parent's `headRefName` nor the parent's `baseRefName`: `blocked: not stacked on #<P>`;
     - `git fetch origin <base>` fails, or the parent's `mergeCommit.oid` is not an ancestor of `origin/<base>`: `blocked: parent not on <base>`. Here `<base>` is the parent's `baseRefName`.

     Then decide whether to rebase:
     - The parent's merge commit is already an ancestor of `<sha>`: a re-approved, already-rebased head. Skip the rebase; if `baseRefName` is still the parent's `headRefName`, retarget it to `<base>` (`gh pr edit <N> --base <base>`, and on failure `blocked: retarget failed`). A retarget does not re-run CI, so after one, re-run the head's latest workflow runs (`gh run rerun <id>`) before step 6.
     - `<psha>` is an ancestor of `<sha>`: run rebase-and-prove(`<psha>`, `<base>`).
     - Neither: report `blocked: not stacked on the parent's final head` and stop.
5. **Ready, from proof.** Work through Phases 1–6c in the working copy, skipping each step whose [proof](#proof) still holds and noting the proof it reused. A step without proof runs as its phase says, fixes included. After any push, repeat step 2. Then evaluate Phase 7's `ready` conditions; anything but `ready` (a review that ended `budget-exhausted`, a blocker or major still open, an unresolved bot thread, a QA failure or blocker) reports `blocked: <condition>` and stops.
6. **Every check green on `<sha>`.** This is hard rule 4. Wait as **Waiting on CI** says; its `no-checks` answer means report `awaiting-CI` and stop, and `head-moved` means step 2 on the new head. `gh pr checks` covers every check, required or not, and commit statuses too. Confirm the result against the head commit's check-runs as Phase 6 does. A real failure goes to Phase 6, which fixes it; then step 2 on the pushed fix. A failure another open PR fixes goes to [Blocked by another PR](#blocked-by-another-pr).
7. **QA sign-off.** When the PR carries the `qaGate` label (`needs-qa`) and the release target's config has `qaGate: true`, the click is the QA sign-off: with QA evidence on the head (its [proof](#proof)), add the `qaApproved` label (`qa-approved`) through the guard in [references/labels.md](references/labels.md); with that role `null` or its label missing, the evidence alone is the sign-off, noted in the report. Step 5 ran Phase 6c for it where the repo gates on QA; still without evidence, report `blocked: needs QA evidence` and stop. With `qaGate` off, `needs-qa` is advisory: merge, and say in the report that it shipped without QA evidence.
8. **Merge.** Where a merge queue runs, [references/merge-queue.md](references/merge-queue.md) replaces the status handling and the merge command below: it enqueues, never with `--admin`, and waits for `MERGED`; repeat step 1's checks, a landing PR's member checks included, right before it enqueues; then delete the branch and run Phase 7b as below.
   - Re-read the PR and repeat step 1's checks, since a label or review can arrive during the CI wait. Then read `mergeStateStatus`, waiting up to 5 minutes while it is `UNKNOWN`:
     - a different head: step 2 on it;
     - `CLEAN` or `HAS_HOOKS`: merge;
     - `BLOCKED` with `reviewDecision: REVIEW_REQUIRED`, and the clicker can merge as an admin (`gh api graphql -f query='query{repository(owner:"<o>",name:"<r>"){pullRequest(number:<N>){viewerCanMergeAsAdmin}}}'`): first list the base's required checks, from classic protection (`gh api repos/<SLUG>/branches/<baseRefName>/protection/required_status_checks`, where a 404 means none) and from rulesets (`gh api repos/<SLUG>/rules/branches/<baseRefName>`). Each must have succeeded on `<sha>`. A required check that never ran, or ran late, is not a pass. Only then merge with `--admin`; otherwise report `blocked: branch protection`;
     - `BLOCKED` with `reviewDecision: REVIEW_REQUIRED`, the clicker cannot, and a review is already requested (`reviewRequests` is not empty, for example from a review move): request no one else, since `review-loop` would derive its own candidate and page a second person. Report `awaiting-review`, with `Now: waiting on <login>'s review`; once it is approved, run this procedure again, since the click still stands;
     - `BLOCKED` with `reviewDecision: REVIEW_REQUIRED`, the clicker cannot, no review is requested, and the author is in [`reviewBypassAuthors`](#review-bypass): request no one and don't ask for an approval; report `blocked: branch protection wants an approval reviewBypassAuthors waives; it needs a merge queue or an admin's click`;
     - `BLOCKED` with `reviewDecision: REVIEW_REQUIRED`, the clicker cannot, no review is requested, and the author is not in it: request the first [review candidate](#review-candidates) with `gh pr edit <N> --add-reviewer <login>`, and report `awaiting-review`, with `Now: waiting on <login>'s review`; once it is approved, run this procedure again, since the click still stands. With no candidate, report `blocked: no reviewer candidate` and ask the owner to name one. Apart from a review move's click, this is the only place this skill requests a person;
     - any other `BLOCKED`: `blocked: branch protection`;
     - `UNSTABLE`: go back to step 6 once, since a late check may still be running; still `UNSTABLE` means `CI failed`;
     - `BEHIND` or `DIRTY`: bring it up to date in the working copy with `git fetch origin <baseRefName> && git merge --no-edit origin/<baseRefName>`. On a conflict, resolve it so the PR keeps doing what it did, then `git add <files> && git commit --no-edit`; when it can't be resolved without changing the PR's scope or a decision in the ask, `git merge --abort` and report `blocked: conflict with base`. Then run same-change(`<sha>`, `HEAD`). If it passes and no conflict was resolved, [disarm](#disarm) and push with `git push --force-with-lease=refs/heads/<headRefName>:<sha> origin HEAD:refs/heads/<headRefName>`; when the lease is rejected, go to step 2 on the new head, and on any other failure report `blocked: push failed: <git message>`. Use `HEAD` as `<sha>` and go back to step 6. If it says `changed`, or a conflict was resolved, apply the [update](#update-after-approval) test: an update is re-proven and pushed as that paragraph says, then goes on through steps 5–8; anything else is `changed since approval`;
     - anything else: `blocked: <status>`.
   - Run `gh pr merge <N> --squash --match-head-commit <sha>`, plus `--admin` only in the case above. Don't use `--delete-branch`: it also deletes the local branch, which may be checked out elsewhere.
   - **A non-zero exit is not proof the merge failed — check the PR, never retry blind:** `gh pr view <N> --json state,mergedAt,mergeCommit`. `MERGED` means done. Re-running `gh pr merge` on a merged PR can push a deleted branch back and leave a stray merge commit on the base, which is published history you must not clean up alone. The same read settles a merge that times out or drops its connection. Not merged: report `blocked: merge refused: <gh message>` and stop.
   - Then delete the remote branch with `git push origin --delete <headRefName>`. If it is already gone (the repo deletes head branches on merge), that counts as done. The forge retargets any PR stacked on it.
   - Run Phase 7b, using the PR `body` read in step 1.
9. **Promote.** Take the merge commit (`mergeCommit.oid`) up each level after `ready` until `<level>`, in order, skipping a level whose proof holds:
   - **The merge level:** wait for each of its workflows' runs for the merge commit: `gh run list --workflow <file> --commit <merge> --json databaseId,status,conclusion`, then `gh run watch <id> --exit-status`, through **Waiting on CI**. `merged` has nothing to wait for.
   - **A level that follows:** its run starts by itself; find it with `gh run list --workflow <file> --event workflow_run --json databaseId,headSha,status,conclusion` and wait the same way.
   - **A dispatched level:** `gh workflow run <file> --ref <release target> -f <input>=<merge>`, find the run that dispatch started (`gh run list --workflow <file> --event workflow_dispatch --limit 5 --json databaseId,createdAt`), and wait for it.

   A failed run is `blocked: <level> failed: <run url>`; never re-run a deploy on your own. After each level, refresh the [Next moves](#next-moves). When `<level>` is reached (for `merged`, as soon as step 8 shows `MERGED`), go to step 10: a successful delivery ends with the block too.
10. **Report.** Switch back to what step 3 noted, if it switched, then report one of:
    - `delivered to <level>`
    - `changed since approval`
    - `blocked-on-parent-PR #<n>`
    - `blocked-on #<b>` (see [Blocked by another PR](#blocked-by-another-pr))
    - `conflict on rebase`
    - `CI failed`
    - `awaiting-CI`
    - `awaiting-review`
    - `awaiting-queue`
    - `blocked: <reason>`

    Name each step skipped on proof, and the proof. After any push or accepted head change, name the new head and the files same-change listed as differing, which is what the update touched; for an update, link its FYI comment. A re-approval names that head and keeps the same `--parent` arguments; step 4 recognises it as already rebased.

    **Every exit of this procedure is this step**: each "report … and stop" above, a hard stop and a wait included. **End the message with the [Next moves](#next-moves) block, always, as its last lines**, for example:

    ```
    Next moves — PR #7: <what it does>
    Now: on merged
    ```

    ```
    Next moves — PR #8: <what it does>
    Now: blocked (do-not-merge) — once the label is removed, run deliver again for new moves
    ```

## Restack

`--pr <N> --restack-from <built-on>`. For a stacked PR whose parent was closed, set aside, changed, restacked or merged. (To deliver one PR alone after its parent merged, `--parent` does this.) It changes the PR's base, so run it only when the owner asked for it, or when it carries out their answer about a PR under this one.

Set up as step 3 of [Deliver to a level](#deliver-to-a-level), then run [Rebase-and-prove](#rebase-and-prove)(`<built-on>`, `<onto>`). `<onto>` is the branch of the nearest PR under this one that lands together with it; with none, the release target.

- **No earlier [proof](#proof) survives** in this run, even with an equal patch-id: the code it was proven on is gone. Before that procedure's step 3 pushes, run Phases 2 and 2b with `origin/<onto>` as `<BASE_REF>`. A failure from missing parent code is a stop, unless the fix is small.
- **The review, CI and QA** then run once on the landing PR when this PR lands with others, else through `--pr <N>`.
- **An approval the owner already gave** carries over when Rebase-and-prove accepts the rebase: the pushed head replaces the approved one, in `--land` too. Don't run same-change against the old head, which still carries the parent's code.

## Phases

### 0. Anchor

Before doing anything, record where the run starts. Run each command on its own:

```bash
mkdir -p .context/deliver
git rev-parse --abbrev-ref HEAD > .context/deliver/branch
gh repo view --json nameWithOwner,defaultBranchRef --jq .nameWithOwner,.defaultBranchRef.name
```

The last prints the repo's `<owner>/<repo>` and its default branch. **Phase 0 resolves three values, `<SLUG>`, `<BASE_REF>` and `<REVIEW_ROUNDS>`: write each one literally into every command that needs it** (`<o>`/`<r>` in GraphQL are `<SLUG>`'s two halves). Never carry them in a shell variable. Claude Code's sandbox refuses `export SLUG=$(…)` ("'export' operand 'SLUG=$(…)' is runtime-determined") and asks before any `export` at all, and a variable set in one shell call is gone in the next anyway. The downstream `gh api` calls are merge-gating reads: an empty slug turns `repos/<SLUG>/…` into `repos//…`, a 404, and the run can neither tell a skipped check from a failed one nor find a single review comment, while looking like it asked.

`<REVIEW_ROUNDS>` is `--review-rounds`, else 3. **Stop rather than clamp** on anything but an integer 0–10: silently reviewing three times when someone asked for thirty is worse than refusing. Record it with `echo <REVIEW_ROUNDS> > .context/deliver/review-rounds`.

Resolve the PR base, `<BASE_REF>`, once, here: Phases 1, 2b and 5 all read it, and a base re-derived per phase is how a run ends up checking one range and publishing another. Take the first tier of **PR base** in Project specifics that is set; read the agent config with `jq -r '.baseBranch // empty' .ai/agentic.config.json`. Then run `git rev-parse --verify <BASE_REF>`, and `git fetch origin <BASE_REF>` if it fails, and record it with `echo <BASE_REF> > .context/deliver/base`.

**A `--base` that doesn't resolve is a stop, not a fallback.** Silently dropping back to the default branch would open a PR whose diff replays its parent's commits — reviewable-looking and wrong. If the branch exists on neither the local repo nor the remote, say so and stop.

Refuse to run on the default branch, and refuse when `<BASE_REF>` is the branch you're on — a PR cannot target itself. Under `--pr`, the branch is the PR's head that [Deliver to a level](#deliver-to-a-level) step 3 checked out, not the branch the caller was on. If the working tree has uncommitted changes, surface them and ask the user before continuing — don't silently `git add -A`.

### 1. Scope detection

Look at `git diff <BASE_REF>...HEAD --name-only` and bucket the touched files by package/workspace (top-level dir, monorepo workspace, or whatever the repo's structure is). Only run the checks for packages that actually changed — don't run one package's tooling for a branch that didn't touch it.

On a stacked run that range is deliberately narrow: the parent's files were already checked on the parent's PR. Don't widen it back to the default branch to be safe — that re-runs the parent's whole check surface on every child in the stack, which is the cost stacking exists to avoid.

### 1b. Preview data — only if the repo asks for it

Some repos require that a new or changed screen be visible on a fresh install without anyone creating data by hand: a demo-data or preview-seed rule in their agent docs, or a preview-data section in the PR template. Look for one. No such rule → skip this phase.

When the rule exists and the Phase 1 diff adds or changes something a person sees (a page, a list, a dialog, a state of an existing screen):

1. List the states a reviewer needs to judge the change: the populated screen, plus each state this change adds or changes. Skip cosmetics, loading spinners and paging limits; aim for six lines or fewer.
2. For each state that seed data can reach, make sure the repo's seed mechanism creates a record showing it. Extend the seeds in this branch when they don't, following the repo's seeding rules (idempotent, the documented write path). A module with no seeds yet gets its first ones here; "there was nothing to extend" is not a reason to skip.
3. Prove it the cheapest way the repo offers: its seed tests, or a fresh init that you open.
4. Keep the list for Phase 5: one line per state with the record and the page path. A state seeds can't reach (an error, a permission denial, a whole-install state) is named with how to reach it.

When nothing new needs seeding to see the change (backend-only, refactor, docs, changed wording on an existing screen), write `N/A — <reason>` in that section instead, plus where to look if people see a difference. The repo's own definition of the section wins over this one. Never leave the section out when the template has it.

Seed data is published code: when the Phase 2b gate fires, the seeds pass it too. Invented names only, never a client's real data.

### 2. Local checks (front-load CI)

Run the touched packages' checks IN PARALLEL where independent. These are the same gates CI runs — if any fail, fix locally before pushing. For each touched package, run its documented:

- **Codegen** (e.g. GraphQL/types) — only if the relevant source changed; never hand-edit generated files.
- **Typecheck.**
- **Lint with autofix** — run the real linter, not just a formatter. A formatter (prettier and friends) does NOT catch what the linter (ESLint and friends) catches; run both if the repo separates them.
- **i18n extraction / translation** — only if user-facing strings changed.
- **Targeted tests** — the unit/integration tests closest to the diff. **Never run a full suite as a pre-push gate** — it's far too slow; CI owns full suites. Pick the test files closest to the change.
- **e2e** — run ONLY the spec(s) directly related to the change. The full e2e suite is too slow for a pre-push gate. If this is a user-facing feature change and there's no e2e spec for it, the change isn't ready — write one (don't ship user-facing behavior without an e2e, and don't mark a planned e2e "optional").
- **Infra** (if touched) — format + validate the changed config (e.g. `tofu fmt`/`tofu validate`). Never `apply` from this skill.
- **The repo's own pre-push list** — when its agent docs name checks to run before every push (a `checks:local` script, say), run them whole, skipping any full-suite command in it (hard rule 3).

If any check fails: fix it, re-run, then commit. Keep history clean — squash fixups into the commit they belong to where reasonable.

**Run Phase 2 again before every later push**: after Phase 3's review fixes, a CI or QA fix, a base update, a fix during an [update after approval](#update-after-approval). Use the same scope as the first run (Phase 1's diff against the PR's base), the repo's pre-push list included. Typecheck alone is not that: a fix that compiles still breaks the unit test beside it, and review-loop's `local` scoped gate runs only per-package checks. Skip it only on [proof](#proof) for HEAD, or on step 8's clean base update that passes [same change](#same-change). review-loop's `bot` source runs the pre-push list before each push of its own rounds; run this once it returns, before your next push.

**Skip on proof:** a green CI on a head with this patch-id, or this session's own run of these checks on one, covers them ([Proof](#proof)).

Phase 3's `--gate scoped` resolves to this same set's per-package checks (not the repo's pre-push list, which the later-push rule above re-runs), from this same repo config — nothing is handed over, both derive it independently. So getting the repo's documented commands right is what keeps the loop from running a check the repo doesn't have, or the full suite hard rule 3 forbids.

### 2b. Confidentiality gate — only if this repo is not the sole audience

The audience came from the Phase 0 `gh repo view` — no extra call. The gate fires when the repo is **public**, or when its owner is not the client whose material the branch draws on (an FSH-internal repo, another client's repo, a shared library). It does not fire for a private repo owned by the same client the work is for — there, their own details are in their own house.

When it fires: **no client's non-public details may land in the push.** Names, staff, repo names, local paths (`~/src/<client>/…`), internal spec/ticket IDs, name-carrying identifiers (module and table prefixes, env-var prefixes, service names), infrastructure (hostnames, endpoints, account IDs), and their data (fixtures, seed data, screenshots, logs). This holds *even when the mention is flattering* — crediting where a pattern was proven ("ported from client X's field-tested module") is the most common way a name reaches a public diff. State the engineering claim, drop the address. The only exception is a detail already public in the client's own material, verified rather than assumed. FSH's own non-public business counts too: internal product names, platform and vendor decisions, and why FSH stops contributing somewhere.

Scan the diff, the commit messages, and the PR body before they are published:

```bash
TERMS='acme|acmecorp|acme_|ACME-'                                  # from what the branch drew on
git diff <BASE_REF>...HEAD | grep -inE "$TERMS"
git log <BASE_REF>..HEAD --format='%B' | grep -inE "$TERMS"
```

Grep is the floor — also read the prose the branch adds (specs, READMEs, comments). On a hit before pushing: rewrite (amend/rebase is fine, nothing is published yet). On a hit in something already pushed or public: **stop and tell the user** — never force-push to hide it, and never decide alone whether to rewrite published history.

The same gate applies to anything Phase 6b posts — see that phase.

### 3. Review — before anything is pushed

**This is the review.** Not a warm-up for one: the findings that cost the most rounds live in what the hunks touch — the consumer of a changed function, the environment a config key lands in, the script whose output another script parses — and all of that is readable locally, now, for the price of some tokens instead of a ten-minute wait and a CI run per lap.

**First, the skip gates.** When a review already covers this patch-id ([Proof](#proof)), don't run another: say which proof you reused. If Phase 0 resolved `<REVIEW_ROUNDS>` to `0`, **do not invoke `review-loop` at all** — go straight to Phase 4; the run stops at `ready` with no review proof. Never pass `--max-rounds 0`: that skill runs at least one round per invocation by design, so `0` there means "review once, then immediately exceed the cap", which reports `budget-exhausted` and lands the run on `blocked` — the opposite of what was asked for, after doing the work that was meant to be skipped.

Leaving no proof behind is the whole reason `0` is allowed. It lets someone who has already reviewed the work skip a redundant pass without also handing them a way to merge code no reviewer read: a later Deliver click finds no review proof and runs the review first. Everything else still runs: the checks, the confidentiality gate, the PR, the CI loop.

Otherwise invoke the **review-loop** skill, passing the base and the budget Phase 0 resolved:

```
review-loop --source local --base <BASE_REF> --quiet-rounds 1 --max-rounds <REVIEW_ROUNDS> --gate scoped
```

`--base` is not optional. Phase 0 promised nothing downstream re-derives a base; that skill resolves its own from repo config when nobody passes one, and on a `--base` run it would then review the parent's entire diff instead of this branch's increment — burning the whole budget on code the parent's own PR already reviewed.

**If `review-loop` is not installed** — this repo supports symlinking a single skill — don't skip the review and don't improvise a rubric. Run one round of it inline: a fresh reviewer subagent (the host's strongest model; in Claude Code: `model: "opus"`) on `git diff <BASE_REF>...HEAD`, told nothing of the branch's intent, asked for whole files and callers and a severity, a concrete failure scenario and a fix per finding; verify each finding before acting on it; fix what holds; hand up the judgement calls and anything outside the diff. There will be no `state.json`, so **Phase 7's review conditions read differently on this path, and you must say which path you took.** The fallback satisfies it when its single round left nothing actionable open *and* the HEAD its reviewer read is still HEAD — the same question the field answers, asked by hand. It is one round, so it can never be `converged`; don't write that word, and don't invent a `state.json` to hold it. Report it as *inline fallback, one round* in Phase 8, so a reader can tell a looped review from a single pass.

Those arguments are deliberate and differ from that skill's standalone defaults:

- **`--quiet-rounds 1`** — one round raising nothing blocking is enough here, because this is a front-load rather than a hardening run and the change still has CI and a human ahead of it. Minors this change creates get [one batch](#minor-batch). Pass `--quiet-rounds 2` when the branch warrants it (a migration, an auth path, a public contract); it adds a second single-reviewer follow-up round and is worth it there.
- **`--max-rounds <REVIEW_ROUNDS>`** — default 3; past three, the answer is a human, not another lap. That skill caps a prose-only diff at 2 regardless. `--review-rounds N` overrides exactly this number and nothing else. The quiet-round threshold and the gate stay put, because they define what "reviewed" *means* rather than how long to keep at it.
- **`--gate scoped`** — the checks from Phase 2, for the packages this diff touches. Not the repo's full gate: a full suite pre-push is slower than the CI it exists to front-load (hard rule 3), and CI owns the full one.

**The reviewer prompts are that skill's, verbatim — do not improvise the emphasis lanes.** In particular never ask a reviewer what *else* in the repo states a fact this diff corrects, or whether the change is "complete" repo-wide. That question always returns something, none of it caused by this branch, and acting on it is how a scoped PR turns into a tour of the repository. Pre-existing drift is a follow-up; the loop's hard rule 6 hands it up, but only if the prompt didn't solicit it.

<a id="minor-batch"></a>**Minors this change creates, or opens to more people, are part of the work.** Fix them in one batch, without asking whether to:

1. **When:** once per PR, after the first Phase 3 pass that converges. Record it in the ledger header as `minor batch: <commit sha, or none>`. Every later pass (the header has that line), any pass under a Deliver click and any on a landing PR only list their minors, because more fix-rounds are how a scoped change acquires defects it did not have.
2. **Which:** the confirmed minors the loop `left`, plus the out-of-diff ones it handed up whose defect this diff opens to more people. Check each with `git show <BASE_REF>:<file>`: one the base has the same way, for the same people, is not this change's: only list it, with no ask, since a minor old gap is not work you recommend. One with more than one defensible fix stays a judgement call.
3. **Fix** them in one commit, with a test for each behaviour fix, and mark each ledger entry `fixed — minor batch, commit <sha>`. Then invoke the loop again with the same arguments: it resumes on that commit alone, and its result is Phase 3's result, converged or not. Minors it lists go in the PR body with the nits, never in a follow-up ask.

Both artifacts matter: `state.json` (the machine-readable result) and `report.md` (the curve, the rubric, the fixed/refuted counts) — both under the run directory the loop names. Phase 5's PR body needs the second; Phase 7 needs the first:

| Field | What this skill does with it |
|---|---|
| `sources.local.reviewed_oid` | Phase 7's `ready` condition, and the review's [proof](#proof) — has **the fresh-context review** seen what is on the branch now? Per-source for a reason: a bot round's own fix commits must not advance the field that answers for the local loop. |
| `sources.local.exit` | `converged` is the only value that can satisfy Phase 7. `budget-exhausted` reports `blocked`. |
| `open[]` | blockers and majors still open block `ready`; handed-up decisions go in the PR body and the Phase 8 report. |

**The loop's handed-up findings are not yours to decide.** They are the judgement calls it refused to make alone — a design disagreement, a scope question, a deprecation policy. Carry them into the PR body (Phase 5) and the report; don't quietly implement one, and don't quietly drop it.

**Findings outside the diff** come back handed up too. Report them; don't fix them here, except the minors this diff opens to more people ([minor batch](#minor-batch)). Fixing the rest turns a reviewable branch into a tour of the repo.

### 4. Commit & push

**Re-run the Phase 2b scan first, if that gate fired.** It ran before Phase 3, and Phase 3 has since committed up to three rounds of code it wrote itself — a comment explaining where a pattern came from, a fixture named after a client system. Nothing is published yet, so a rewrite here is still free; after the push it is the one failure hard rule 6 says a later commit can't undo.

```bash
git diff <BASE_REF>...HEAD | grep -inE "$TERMS"
git log <BASE_REF>..HEAD --format='%B' | grep -inE "$TERMS"
```

Then run Phase 2 again if Phase 3 committed anything, as its later-push rule says.

Commit any work made during the checks and the review loop under the same authorship as the branch's existing commits. Use Conventional Commits.

The loop already committed its own rounds, one per round — leave those as they are rather than squashing them into a single "review fixes" commit; the per-round shape is what makes the curve legible in `git log`.

Keep the loop's run directory out of the commits. If the repo tracks `paths.runs`, exclude it explicitly; never `git add -A`.

If the branch isn't pushed yet, push with `-u`. If it is, just push; when the PR's head already equals HEAD, there is nothing to push. Under a Deliver click, [disarm](#disarm) first.

### 5. PR open or update

```bash
gh pr view --json number,url,reviewDecision,reviews,headRefOid 2>/dev/null
```

- No PR → `gh pr create --base <BASE_REF>`. Title in Conventional Commits style stating the plain-language outcome. Write the body in the [house format](../pr-polish/references/pr-description.md), after the context/task line: a short paragraph with no headings, for a small PR, plus a `**How it's built:**` line when it changes code, config or infrastructure; otherwise general-to-specific sections (🎯 problem → 🔧 fix → 📦 how it's used → 🧭 impact → 🛠 how it's built → 🧩 how the pieces fit → 🔍 details → ✅ testing → ⚠️ worth knowing), dropping empty ones, whose heading words state this PR's actual problem, fix or impact, never `### 🎯 The problem`. Write 📦 whenever the PR changes what a person does or how a caller calls the code: a named, fictional person's numbered steps, each pointing at the diff (UI), or the scenario plus the caller's code (API). Write 🛠 in every PR that changes code, config or infrastructure: the main files, the data flow and the technical impact, with real names. Write 🧩 whenever the PR adds a flow or changes how parts work together, even inside one module: one `flowchart TD` Mermaid diagram per changed level, with labelled arrows. ✅ testing gives results and what wasn't verified, not a run log. A repo's own template or documented format wins. If Phase 1b ran, the preview-data section carries its list.
- PR exists → the push updated the code, but check the title/description still tell the truth: if the work drifted since they were written (rebase, review rework, scope change, a referenced PR merged), run the **pr-polish** skill — a stale description misleads whoever reads it next.

**The body carries the review evidence.** Moving the review off the PR removes the only public record that one happened, and a human arriving at this PR has no way to tell a reviewed branch from an unreviewed one. Under **✅ Testing**, state it plainly (a small PR without headings says it in a sentence or two): the rubric the loop used, how many rounds it ran, how many findings it fixed and refuted, and what gate passed. Then, under **⚠️ Worth knowing**, an **Open questions** list — one line per `handed up` entry in `open[]`, naming the decision rather than describing a problem. Key it on those specifically: `open[]` also carries deliberately-`left` nits and, after a `--no-fix` run, `proposed` ones, so a section triggered by "non-empty" would open with a heading and nothing under it. List the minors and nits still `left`, and `out-of-diff` minors, as known, not as follow-ups. Put the rest under ⚠️ as follow-ups — including every other `out-of-diff` finding, which belongs there and never under Open questions: it is not a decision about this change, and listing it as one invites the next reader to ask why the PR didn't fix it.

On the Phase 3 inline-fallback path there is no `open[]`: say "inline fallback, one round" and list what that round handed up directly.

Under `--review-rounds 0` there is no run directory at all — no `state.json`, no `report.md`, nothing to read. Don't hunt for one, and don't leave the section out: say plainly that **no local review ran**, that the caller asserted they had reviewed the work themselves, and that the merge is therefore left to a human. That sentence is the most useful thing in the body on such a run, because it is the only signal a later reader gets that this diff was never independently read. That list is the most useful thing in the body for the person who reviews next.

Everything in that section is published text and passes the Phase 2b gate first: quote no client identifier into a public PR body just because a reviewer's finding mentioned one.

Save the PR number to `.context/deliver/pr-number`.

**An existing PR's base is not yours to change.** If its `baseRefName` differs from `<BASE_REF>` — a stack re-run after the parent landed and the forge retargeted the child, or a `--base` that disagrees with what is on record — report the mismatch and continue against the base the PR already has. Retargeting silently changes what every approval and every review comment on that PR applied to; only a human may decide that. (Deliver to a level's rebase-and-prove, a [restack](#restack) and the retarget [after a landing merge](#after-a-landing-merge) are the exceptions: the owner asked for them.)

### 5b. Tracker — the work is now up for review

Skip entirely if the repo documents no tracker vocabulary (see Project specifics).

Resolve the task from the PR body's task line — the repo's own convention (`Closes X` / `Part of X` / `Relates to X`). Then, in one fetch of that task:

- **Assigned to someone other than the user you're working for → touch nothing.** Report it in Phase 8. You don't know what that person is doing with it.
- Still in a *not started* state → move it to *in progress*, then to *in review*. A pushed branch with a PR is unambiguously both; there's no point recording only the later one.
- Already in *in review* or a terminal state → leave it.

Move the task named by `Closes`. A `Part of` / `Relates to` task belongs to work wider than this PR — leave those alone at every phase.

### 6. Handle CI failures

Wait for CI as **Waiting on CI** (below Phase 8) says. Its result reads like `gh pr checks <N> --watch` output, and is checked the same way:

**Confirm a "failed" entry against the head commit before believing it.** `gh pr checks` renders a job's `skipped` conclusion in the same bucket as a failure, so a workflow's `if: failure()` notification job — which is skipped on every successful run, by design — prints as `[FAIL]` on a perfectly green PR:

```bash
gh api --paginate \
  "repos/<SLUG>/commits/<head sha>/check-runs?per_page=100" \
  --jq '.check_runs[] | "\(.name)\t\(.status)\t\(.conclusion)"'
```

Read that list both ways: a `skipped` alert job is not a failure, and a *required* gate that was filtered out of this run (a path filter, a `paths-ignore`) is not a pass — it's a green banner over a job that never ran. Neither is a reason to stop; both change what you do next.

If a check genuinely fails, **fix it and keep going** — don't stop and hand back to the user. Workflow:

1. Pull the failing job's logs: `gh run view <run-id> --log-failed` (use `gh pr checks <N> --json` to find the run id).
2. Diagnose the root cause. Common buckets:
   - **Lint / typecheck / format** — a Phase 2 check that should have been caught locally. Run it locally now and fix it. Then ask why Phase 2 missed it (skipped a package? formatted but didn't lint?) so it doesn't recur this run.
   - **Unit / integration tests** — reproduce locally with the exact same command CI ran, and fix the underlying code or test.
   - **e2e flake** — re-run the failed job once (`gh run rerun <run-id> --failed`). If it fails a second time on the same spec with the same fingerprint, it's not a flake — diagnose properly (a `flake-hunt` skill exists for this; invoke it if the failure looks genuinely race-y). Never paper over with retries/skip/timeout.
   - **Migration / DB** — run the repo's migration check; if a manual migration is missing a snapshot/state update, fix per the repo's docs.
   - **Infra** — fix the config, re-run format + validate locally.
3. Run Phase 2 again as its later-push rule says, then push the fix, after [disarm](#disarm) under a Deliver click. CI restarts; loop back to monitoring.

**Under `--review-rounds 0` there is no re-review** — Phase 3 was skipped, so there is no invocation to repeat and no `reviewed_oid` to invalidate. Fix CI as normal, and name the fix in Phase 8 as code no reviewer has read. The rest of this paragraph applies only when Phase 3 actually ran.

**A CI fix that changes shipped behaviour goes back through Phase 3.** Green checks are not a review: such a fix carries code no reviewer has read, on a `reviewed_oid` for the old HEAD, and Phase 7 will refuse it. Re-run **Phase 3's invocation verbatim** — `--base` and `--gate scoped` included; a bare `review-loop` picks up that skill's standalone defaults, which means the repo's whole check set (hard rule 3) and a base re-derived from config (wrong on a stacked run). It resumes its ledger rather than starting over, so the pass is cheap and dedupes against everything already raised. A test-only, snapshot or workflow fix that changes no shipped behaviour keeps the direct path.

Hard stop conditions (escalate to user, don't keep grinding):
- Same failure recurs after 3 fix attempts on the same job — your hypothesis is wrong; stop and ask.
- The fix would require changes outside this branch's scope (e.g. updating a shared package, infra credentials).
- A test failure points at a real bug in code outside the diff (this branch surfaced it but didn't cause it) — unless an open PR already fixes it, or the base fails the same way and a PR is open for that: then go to [Blocked by another PR](#blocked-by-another-pr) instead of stopping.

Do not merge while any required check is failing or pending. `--admin` bypasses required reviews, not failing CI (see Hard rules).

### 6b. Reviews on the PR

Phase 3 hardened the change. This phase is about the PR's own review surface — what is already on it, and whether this repo wants a bot's review added to it.

**Always: answer what is already there.**

```bash
gh pr view <N> --json reviews --jq '.reviews[] | "\(.author.login)\t\(.state)\t\(.commit.oid)"'
gh api "repos/<SLUG>/pulls/<N>/comments" --paginate
```

**Read the review body as well as the inline comments.** A bot review folds findings into a `<details>` "Suppressed comments" block, and a body reading "Comments generated: 0" routinely sits above three to five of them — so the two API calls above are not the whole round. This matters most on exactly the path that skips the rest of this phase: plenty of repos have a bot reviewing automatically on open, with no request from anyone, so a `deliver` run that never sets `reviewer` still finds a review waiting here. Reading only the inline comments calls such a review clean and merges over it.

**Skip only the verdict Phase 6c posts**: a COMMENTED review by you whose body is `## Verdict`, then `✅ approve`, then a line starting `Local review by deliver`. Any other `## Verdict` review is feedback, yours included: other tooling posts `❌ request changes` reviews from the same login.

**The verdict header is not a finding either.** 🟡 counts unresolved threads, so a PR whose fixes are all pushed stays yellow; 🔵 on a broad change means a human should read it, and no code fix turns it green. Judge by the findings.

Someone who took the time to comment gets an answer, and an unresolved actionable thread blocks the merge regardless of who left it or whether anyone requested them. Run each finding through the same discipline Phase 3's loop uses — verify it before touching code, fix what holds, reply on the thread, resolve it; reply with the reason and resolve when it doesn't hold; leave it open and hand it up when it's a judgement call. This runs on every invocation, including the ones where the rest of this phase is skipped.

**If `review-loop` is not installed** — the case Phase 3 handles — neither part of this phase's loop is available. The *always* branch above still runs; do it by hand, it is only the two reads plus the reply-and-resolve discipline. Skip the bot round and record it as not run; Phase 7 treats a missing on-record review as non-blocking. Step 8's review request does not need it: it requests the first [review candidate](#review-candidates) with `gh pr edit` directly.

**Conditionally: put a bot's review on the record.** Run this when the `## Skill profile` sets **`reviewer`**, or when the run carries `--bot-review`. Skip it when the profile sets nothing, or the run carries `--no-bot-review`. Skipping is the common case and is not a gap: Phase 3's review is recorded in the PR body, and Phase 7 requires it to have covered HEAD.

```
review-loop --source bot --pr <N> --base <BASE_REF> --gate scoped
```

`--gate scoped` for hard rule 3's reason — that skill's default is the repo's *whole* check set, which is the full suite CI is already running on this PR.

**If Phase 5 reported a base mismatch, pass the PR's own `baseRefName` here instead of `<BASE_REF>`.** Phase 5 continues against the base the PR already has; a review diffed against a different ref would reply to threads on a diff nobody is looking at — and after a stack's parent lands, `<BASE_REF>` may name a branch the forge has deleted.

It requests the bot, polls for a review of *this* HEAD, reads the inline comments **and** the ones the review body folds away, verifies each finding before spending a code change, fixes, replies, resolves, and caps itself at 3 rounds (5 while blocking findings keep arriving). Those fixes are pushes: under a Deliver click, [disarm](#disarm) before invoking it. It updates the same `state.json`, so Phase 7 reads one file whichever sources ran.

Two things belong to this skill, not that one:

- **The confidentiality gate applies to every reply *and every commit* posted here** — by the loop or by you. A thread reply is published text on a possibly-public PR, and the `bot` source pushes its own fix commits for up to five rounds. If the Phase 2b gate fired, re-run its `$TERMS` scan over what this phase added before it goes out, for the reason Phase 4 gives. (Only if it fired — `TERMS` is set inside that branch, and an unset one makes `grep -inE "$TERMS"` match every line of the diff.)
- **A bot that never answers is not a blocker on its own.** `sources.bot.exit: awaiting-review` means the *record* is missing, not that the change is unreviewed — Phase 3's review still stands, and Phase 7's conditions decide what that's worth.

### 6c. QA — only if the repo gates on it

Runs when the release target's copy of `.ai/agentic.config.json` has `qaGate: true` and `labels.enabled: true`; otherwise skip it. Follow [references/qa.md](references/qa.md):

1. **Classify** the diff, every run: a change a person sees or does in the app needs QA (`needs-qa`); docs, tests, CI, dependencies or tooling only get `skip-qa` with a one-line reason.
2. **QA it** once CI is green on HEAD, unless QA evidence already covers this patch-id: `om-auto-qa-pr` in a subagent, in a throwaway worktree, evidence only. Never `--self-qa-signoff`: `qa-approved` is the owner's click ([Deliver to a level](#deliver-to-a-level), step 7). Where the Phase 2b gate fired, QA runs locally and you publish its evidence only after the scan.
3. **A failed QA step is a finding:** verify it, fix a real defect like a review finding (back through Phase 3, Phase 4's push, the CI loop and this phase on the new head), and record a refuted or handed-up step instead of fixing it; a fail is never proof. An environment blocker (no preview for this head, a base conflict, another run's QA claim, the skill not installed) is reported, never passed off as a pass.

### 7. Ready — and the Next moves

This phase never merges. It decides whether the PR is `ready` and hands the decision of how far to deliver it to the owner, as the [Next moves](#next-moves). A merge happens only on their click, through [Deliver to a level](#deliver-to-a-level). **The assessment is the truth about the PR:** report `ready-for-review` only when every condition below holds, otherwise `awaiting-CI` or `blocked`, naming what blocks. Reporting ready-for-review unconditionally is how an exhausted review budget with open findings, or a red pipeline, reaches a human as "done".

`ready` condition (ALL must hold):

- **A review ran at all.** `--review-rounds 0` skipped Phase 3, so this condition fails by construction. **Keep evaluating the rest**: an unresolved thread, a red pipeline or an open parent PR still decide whether this reports `blocked`, `awaiting-CI` or `blocked-on-parent-PR`, and the report must name the skipped review either way. Nothing substitutes for it: green CI is not a review, and neither is the author's word that they read it themselves. A click on such a PR runs the review first. AND
- **The review covers what is on the branch now.** `sources.local.exit` is `converged` — that is the review this skill always runs, so it is the one that must have finished, not merely "some source did". And `sources.local.reviewed_oid` equals HEAD, or has HEAD's patch-id (a rebase that left the diff alone), or every commit since it is one this run made that `review-loop`'s equivalence rule covers: a fix made in response to a finding, or a CI fix that changes no shipped behaviour (a lint autofix, a snapshot update, a workflow tweak). Inside a run you know which commits are which; a re-invocation does not, so commits after it that this run didn't make are unreviewed code and report `blocked`.

  `budget-exhausted` on **`sources.local`** reports `blocked` — that is the review this skill always runs, and its cap ending without convergence never lowers the bar. On `bot` it is reported, not blocking: the loop stopped asking a bot, which says nothing about the change that Phase 3's review and the open-threads condition below don't already answer. `awaiting-review` never blocks on its own either (Phase 6b says why). Judge the change by what is open, not by which source ran out of patience. AND
- **No blocker or major sits open in `state.json`'s `open[]`**, and no actionable review thread on the PR is unresolved — whoever left it. AND
- **Nothing is stacked on top of this PR's base** — that is the precise question, and "the base is the default branch" only approximates it: plenty of repos ship through a release or integration branch, and such a repo could never deliver under that rule.

  Read the PR's base with `gh pr view <N> --json baseRefName --jq .baseRefName`. A PR onto the default branch (Phase 0's) cannot be stacked: skip the query entirely. Otherwise:

  ```bash
  gh pr list --state open --head <baseRefName> --json number,url
  ```

  The short-circuit is load-bearing, not an optimisation: `--head` matches on branch *name* and includes cross-repository PRs, so one open fork PR whose head branch is called `main` would otherwise mark **every** PR in the repo as stacked.

  A hit means the base is itself an open PR waiting to land. Merging into it folds this work into that PR, enlarging a diff someone is mid-review on, and ships nothing. Never retarget the base yourself. (Deliver to a level's rebase-and-prove, a [restack](#restack) and the retarget [after a landing merge](#after-a-landing-merge) are the exceptions: the owner asked for them.) On a `--base` run this hit is the designed outcome, not an accident: a stack merges bottom-up. Report it as `blocked-on-parent-PR` with the parent's number — a healthy stack waiting its turn, not a failure — and still list the moves: the [land move](#land-a-stack-as-one-pr) first, then Deliver moves that carry `--parent`, whose click waits for the parent to land. AND
- **QA evidence is on the head** when the PR carries `needs-qa` in a repo whose `qaGate` is true, or Phase 6c found the change needs QA ([Proof](#proof)). Without it, report what Phase 6c named: `blocked: needs QA evidence — <blocker>`, or `blocked: QA failed — <what is left>`. AND
- All CI checks on the PR are green (`gh pr checks <N>` — wait for them as **Waiting on CI** says, and resolve any `[FAIL]` against the head commit's check-runs per Phase 6 before calling it red), AND
- **The remote carries what you reviewed and fixed:**

  `git rev-parse HEAD` and `gh pr view <N> --json headRefOid --jq .headRefOid`, each run on its own, print the same sha.

  A squash merge ships the branch GitHub holds. An unpushed fix is not delivered, it is lost — and because CI and the reviewer both read the remote, every other condition above would have gone green on the code *without* it. Push, let CI settle, then re-evaluate.

Then read the [levels](#levels) for this PR and write the [Next moves](#next-moves): with moves when the PR is `ready` (or only waits on its parent), with what blocks when it is not. In a repo that delivers through [its own skills](#project-specifics--read-these-first), list no moves and name that pipeline instead.

### 7b. Tracker — close the task

A landing PR (its body has `Lands:` lines) first runs [After a landing merge](#after-a-landing-merge), whatever the tracker. Every merge path reaches this phase, the merge queue's and a resumed run's included.

Only once the merge has actually succeeded, and only for the task named by `Closes`: move it to the *done* state. Same guard as 5b — never a task assigned to someone else.

If the PR only says `Part of` / `Relates to`, or the merge didn't happen, leave the task where 5b put it and say so in Phase 8. Never set an *abandoned* / *cancelled* / *won't do* state from this skill; that's a human judgement, not a consequence of a merge.

Acceptance criteria the merge can't prove (something observable only in a deployed environment) are yours to check *before* moving the task, not to assume. If you can't check them, leave the task in review and say what's outstanding.

### 8. Report

Final message to the user must include: PR URL; the base it targets whenever that isn't the default branch (name the parent PR it stacks on); status (ready-for-review / delivered to `<level>` / awaiting-CI / awaiting-review / blocked-on-parent-PR / blocked); **the levels read** and where each came from; each step skipped on proof, with the proof it reused; and, **last, the Next moves block** — always present, with `Now:` even when there are no moves; **the review loop's result** — rubric, rounds, fixed, refuted, and its `exit`, or "no local review ran (`--review-rounds 0`)" when it was skipped; what it handed up, in full, since those are decisions waiting on the user; whether Phase 6b ran and what came back; QA: the verdict and evidence link, the `skip-qa` reason, or the blocker; the tracker task and the state you left it in (or why you didn't move it); and any thread you left unresolved, with why.

The handed-up findings are the part a reader most needs and most easily loses. List them as decisions, not as a summary of a summary.

## Blocked by another PR

Use this when this PR can't get green or merge until another open PR `<B>` lands: a fix for a failure the base has too (red main), a fix or change this PR builds on, or a PR whose title or an agent's note says "#N waits on #B". `<B>` is often another session's, and an earlier version of this skill left it there: the dependent watched it for hours, the watch timed out, and the owner was asked again for a click they had already given. **Don't watch `<B>` hoping it moves. Read it once and act.**

Find `<B>`: the base's latest failing run and `gh pr list --state open --search "<failing test, file or error>"`. Then read it the way step 1 of [Deliver to a level](#deliver-to-a-level) reads a PR (state, draft, labels, latest reviews, human threads, `needs-qa`; agents push as the owner, so their PRs carry the owner's login), plus its checks on its head, confirmed as Phase 6 says, its latest conversation comments, and its author. A comment that holds it back ("held for a human", a review finding nobody has fixed or answered) counts as an open finding. Act on the first case that fits:

1. **Ready to merge.** The clicker's login authored `<B>`, every check is green on its head, no step-1 hard stop holds, no open finding, `needs-qa` is absent or `qa-approved` is on it, and its diff does what blocks you and nothing unrelated.
   - **This run carries the owner's click** (a `--to` move or a train move for this PR): merging `<B>` is part of that move. Approving a goal approves every step it needs. Run Deliver to a level steps 1–8 on `<B>` with `--to merged`, approved head = the head you just read, then come back here. Say what you did in the report and the ask: "Merged #B (green; it fixes the failing X) as part of your merge of #N."
   - **No click** (a plain `ready` run): don't merge it. Report `blocked-on #<b>`, and offer **one** move that merges `<B>`, then this PR. Never two asks.
2. **Red, and only red.** A check fails on `<B>`'s head, it has no open finding, and the clicker's login authored it. Check that nobody is fixing it: no push in the last hour, and if the host lists agents (Paseo `list_agents`), none works on its branch.
   - An agent owns it and is reachable: send it one message saying what is red and that your PR waits on it, then wait as case 4 says.
   - Nobody owns it: take it over. Fix the red check in its own worktree as Phase 6 would, push to its branch with a lease, then case 1. Fix only what is red. Changing what `<B>` does is case 3.
3. **Needs a judgement.** Anything else: an open finding, a human review the clicker can't bypass, a requested change, missing QA evidence, a design question, or another person's PR. Never push to another person's branch on your own. Ask the owner once. Name `<B>` by what it does and why this PR needs it, and offer one move that settles it, e.g. "Merge #B as is, then #N", "Fix #B's finding, then merge both", or "Fix #B's failing test, then merge both". Then wait as case 4 says.
4. **Wait without re-asking.** Wait for `<B>`'s merge as [Waiting on CI](#waiting-on-ci) does (one cheap subagent, one wake). If the wait times out, read `<B>` again and run this section from the top. Never reopen an ask the owner already answered just because time passed. Ask again only when the answer is a new decision.

Once `<B>` is merged, bring this PR up to date as step 8's `BEHIND` does, then continue at step 6. Through a merge queue, skip the update: the queue tests on the new base.

Hard rules still apply to `<B>`: never merge it with CI red or pending, never resolve someone else's thread, and never merge a `<B>` that has stacked children.

## Waiting on CI

Every CI wait in this skill goes through here: Phase 6, Phase 7's green check, and Deliver to a level's steps 6 and 9 (a deploy run is waited on the same way). A wait costs nothing while it blocks. Each *wake* does cost, because a wake re-reads the whole conversation. A delivery session often carries a few hundred thousand tokens, so a wait that wakes the agent every minute can cost more than the CI run it watches. One wake when CI settles is the goal.

1. **Hand the wait to a subagent when the host has them.** Start one in the foreground on the host's cheapest model (in Claude Code: `model: "haiku"`), with this brief and nothing else:

   > Wait for CI on PR `<N>` in `<SLUG>`, head `<sha>`. Set every shell call's tool timeout to 600000 ms. First wait for a check to exist, since `gh pr checks --watch` exits at once while none is registered, which is normal for up to a minute after a push. Run this as one command: `for i in $(seq 20); do n=$(( $(gh api repos/<SLUG>/commits/<sha>/check-runs --jq .total_count) + $(gh api repos/<SLUG>/commits/<sha>/status --jq .total_count) )); [ "$n" -gt 0 ] && break; sleep 30; done; echo "$n"`. If it prints `0`, stop. Otherwise run `timeout 540 gh pr checks <N> --repo <SLUG> --watch --interval 30` and repeat it while checks are pending, for at most 45 minutes; if `timeout` is not installed, run the same command without it. Before each repeat, read `gh pr view <N> --repo <SLUG> --json headRefOid`. Never use a background job or anything that wakes you later. Reply with one line only: `green <sha>`; `failed <sha>:` followed by `<check> <run-id>` for each failing check; `no-checks <sha>`; `head-moved <new-sha>`; or `timeout <sha>`.

   The reply is the only thing that enters your context. Treat a `failed` as Phase 6 treats a `[FAIL]`: confirm it against the head's check-runs before acting on it.
2. **Without subagents, wait in the foreground yourself.** Run the same commands as the brief, each as one blocking call with the tool timeout raised to 600 s (Claude Code's Bash tool defaults to 120 s and kills anything longer). The `sleep` inside the first-check loop is fine there: the whole loop is one call and one wake. Never move the wait into a background job, and never use a timer or a separate call per poll that wakes you. Each such wake is a full turn.
3. **A host's PR notifications are not the wait.** Some hosts tell the agent when a PR's checks change (Paseo's asks tool, for one, with `subscribe: true`). Don't end your turn to wait for that message. It polls on its own schedule, does not say which commit passed, and stays silent when a fast run after a push ends in the same state as the run before. If a message like that arrives for a head you have already settled, it is a duplicate: note it in one line, without re-reading the PR.

## Hard rules

1. **Never `--no-verify`, never `--no-gpg-sign`.** If a pre-commit hook fails, fix the root cause.
2. **Never push to the default branch.** This skill operates on a feature branch only.
3. **Never run a full test suite locally** — not full e2e, not full unit/integration. Targeted runs only; CI owns full suites. This is why Phase 3 passes `--gate scoped`.
4. **Never merge without CI green.** Even with `--admin`, wait for `gh pr checks` to be green. Bypassing required reviews is one thing; bypassing failing CI is not. Where a merge queue runs, never `--admin` at all and never merge past it: enqueue ([references/merge-queue.md](references/merge-queue.md)).
5. **Never merge on a review that didn't cover this change.** "A review happened" and "a review of this code happened" are different facts, and only the second may gate a merge. `sources.local.reviewed_oid` is the one that counts — the fresh-context review's own coverage, not the newest HEAD some source happened to look at — at HEAD or at a head with the same patch-id. The owner's click never stands in for the review: with no proof of one, the review runs.
6. **Never publish a client's non-public details** into a public repo or one owned by anyone but that client — not in the diff, the commit messages, the PR body, or a review reply. See the Phase 2b gate. It's the one failure here a later commit can't undo.
7. **Don't expand scope under cover of review feedback.** If a finding asks for a refactor beyond the PR's purpose, it comes back handed up — carry it to the user, don't build it.
8. **Re-invoke `review-loop` only for a reason a phase names** — Phase 3's one [minor batch](#minor-batch), Phase 6's behaviour-changing CI fix, Phase 6c's QA fix and an [update after approval](#update-after-approval) are the ones. Never re-invoke a source that came back `budget-exhausted` hoping for a different answer: that count resumes by design, and past the cap the answer is a human. A source that *converged* gets its budget back, because what brings you here is new commits and they deserve the same scrutiny the first pass got. The cap never relaxes Phase 7's conditions either way.
9. **A verdict header is not a finding; a folded one is.** Read the review body's suppressed comments alongside the inline ones, ignore the colour, verify before fixing, and never re-request a bot to turn 🔵 into 🟢. This applies whenever a PR carries a review — including the common case where a repo's bot reviews on open and nobody requested it.
10. **Follow the repo's dev-server/port convention** when you start a service for a local test. Don't auto-launch a whole-stack dev script; Phase 6c's QA boots the app only through the repo's own `om-prepare-test-env`, which `om-auto-qa-pr` calls.
11. **Never move a tracker task that belongs to someone else**, and never move one to *done* on anything but a successful merge of a PR that says it closes it. A wrong status is worse than a stale one — it's read as a fact by people who weren't in this session.
12. **Never merge or promote without the owner's click** naming the PR (or, for a landing PR, its members) and the level, in this session. Without a click, stop at `ready`; a small or green change is no exception.
13. **A hard stop is never overridden** — a hard-stop label (`do-not-merge`, `blocked`, `qa-failed` by default; [references/labels.md](references/labels.md)), a `CHANGES_REQUESTED` review by anyone but the clicker, an unresolved human thread. Report it and ask again once it clears.
14. **Never deliver past a repo's own delivery skills.** Where the repo routes PRs through its own pipeline, the merge and promotion are that pipeline's.
