# Merging through a merge queue

A merge queue tests each PR on the latest base before it lands, so a green PR can't turn the base red by merging onto a base that moved. Where a repo runs one, an agent never merges: it enqueues the PR and waits for the queue to merge it. Every skill that merges follows this file; today that is deliver's step 8 ([Deliver to a level](../SKILL.md#deliver-to-a-level)).

## Detect

Once per run, before step 8 merges (and in Phase 5, for a stacked PR's marker):

```bash
git fetch origin <default branch>
for f in .mergify.yml .mergify.yaml .mergify/config.yml .mergify/config.yaml .github/mergify.yml .github/mergify.yaml; do
  git cat-file -e "origin/<default branch>:$f" 2>/dev/null && { echo "$f"; break; }
done
gh api "repos/$SLUG/rules/branches/<baseRefName>" --jq '[.[] | select(.type == "merge_queue")] | length'
```

- **`enqueue` role:** set in [labels.md](labels.md)'s roles, it is the queue's trigger label: a queue runs, and Enqueue adds that label without reading the Mergify config. Wait as `github` when the ruleset count is above 0, else as `mergify`.
- **Mergify:** the first file found (Mergify reads only that one, and only from the default branch) has `queue_rules`, or `extends:` a config that has. A Mergify config without queue rules is not a queue.
- **GitHub's merge queue:** the ruleset count is above 0.
- **Neither:** no queue; step 8 merges as it says.

## Enqueue

Only after steps 1–7 pass on `<sha>`: the queue adds a test on the latest base, it replaces none of deliver's gates (hard stops, QA sign-off, CI green on the head, the review proof). In step 8, `DIRTY` is first updated as step 8 says (a conflict needs a [base update](../SKILL.md#base-update) before any queue can test it), and `BLOCKED` with `REVIEW_REQUIRED` takes the non-admin path (request reviewers, `awaiting-review`); everything else, `BEHIND` included, enqueues without updating the branch. The queue tests on the latest base, so bringing the branch up to date first only spends a CI run.

**Already queued** (the enqueue label is on, Mergify's `queued` label or "Mergify Merge Queue" check says so, or GitHub's `isInMergeQueue` is true): skip to [Wait](#wait). A re-run resumes there.

**The `enqueue` role is set:** `<X>` is that label; add it as below, whichever queue runs.

**Mergify.** The enqueue trigger comes from the config, never a guess. First hit:
1. `merge_protections_settings.auto_merge_conditions` holds `label = <X>` (or `label=<X>`, or inside an `or:`);
2. a `pull_request_rules` entry with a `queue` action whose `conditions` hold `label = <X>`;
3. neither: the `@mergifyio queue` command.

Other conditions beside the label must hold too; Mergify's check run names any that don't. Remove a `dequeued` label left by an earlier attempt (`merge_queue.dequeued_label`, default `dequeued`), then:

```bash
"${CLAUDE_SKILL_DIR}/scripts/add-label.sh" "$SLUG" <N> <X>   # role or 1–2; e.g. auto_merge_conditions: [label = queue] → queue
gh pr comment <N> --body "@mergifyio queue"                    # 3
```

`missing <X>` (the repo has no such label) is `blocked: enqueue label <X> missing`, not a label to create.

**GitHub.** `gh pr merge <N> --match-head-commit <sha>`: no strategy flag (the queue's own method applies) and no `--admin`. It queues the PR, or turns on auto-merge until required checks pass.

**Never `--admin` while a queue is configured**, nor any other way past it: that skips the test on the latest base the queue exists for, and an admin's review bypass goes with it. The one exception is the owner's own message telling you to bypass the queue for this PR, an emergency; a Deliver click is not that message.

## Wait

The queue's CI is a CI wait: hand it to one subagent on the host's cheapest model, as [Waiting on CI](../SKILL.md#waiting-on-ci) does, with this brief:

> Run `"<${CLAUDE_SKILL_DIR}, expanded>/scripts/queue-wait.sh" <mergify|github> <SLUG> <N> <sha> 540 <dequeued label>` with the tool timeout at 600000 ms. While it prints `waiting`, run it again, at most 10 times. Reply with its last line only.

On its reply:
- `merged <oid>`: back to step 8 after the merge command: delete the remote branch, run Phase 7b, then step 9 with `<oid>` as the merge commit.
- `waiting` after 10 runs (90 min): report `awaiting-queue`, `Now: waiting on the merge queue`, with what the queue's check says it waits on (read it as for `dequeued` below). The PR stays queued; a re-run resumes the wait.
- `head <new>`: in-place queues update the branch themselves. Run same-change(`<sha>`, `<new>`): same change, wait again on `<new>`; changed, take it out of the queue as a [base update](../SKILL.md#base-update)'s *Disarm the queue first* says, since one counts only once re-proven, then step 2.
- `closed`: `blocked: closed while queued`.
- `dequeued`: read why, from the queue check's text and the queue's latest PR comment:
  ```bash
  gh api "repos/$SLUG/commits/<sha>/check-runs" --jq '.check_runs[] | select(.name | test("Mergify|[Mm]erge queue")) | {name, conclusion, title: .output.title, summary: .output.summary}'
  gh pr view <N> --json comments --jq '[.comments[] | select(.author.login | test("mergify"))] | last | .body'
  ```
  A failed check (`checks-failed`) is red CI on the latest base: Phase 6 fixes it, then step 2 and step 6, then enqueue again. An interrupted or timed-out check (`checks-interrupted`, `checks-timeout`): requeue once: remove the dequeued label, then `@mergifyio queue` (GitHub: `gh pr merge` again). A conflict: update the branch as step 8's `DIRTY` does, then enqueue again. Anything else, or a second dequeue: `blocked: dequeued: <reason>`.

Never merge a dequeued PR directly to get it through.

## Stacks

Mergify recognizes a stack when each member's base is the previous member's head branch, each member above the bottom has `Depends-On: #<previous>` on a line of its own, and every head branch is in this repo. `@mergifyio queue` on the top member then queues every member below it: none enters until all meet their `queue_conditions`, and they land bottom-up. A label trigger does not propagate: it queues each labelled member on its own. This section covers these `Depends-On` stacks, the ones Phase 5 marks; a GitHub-native stack (gh-stack) is delivered member by member.

**When it applies.** A train is one owner approval covering several PRs: overnight's train move, or a message naming them. Where the queue is Mergify, the train lands a stacked chain this way when every open member from its bottom to its last member is in the train, at its approved head or one [Deliver to a level](../SKILL.md#deliver-to-a-level)'s step 2 accepts, with its head in this repo, the enqueue label is not also a queue condition (a label that both triggers and is required queues each member alone), and the repo deletes head branches on merge (`gh api repos/$SLUG --jq .delete_branch_on_merge` is `true`: only that retargets the next member). Otherwise each member is delivered bottom-up, waiting for its parent to merge. A member whose parent already merged is the chain's bottom; with members above it, step 2 replaces step 4 for the bottom too: after steps 1–3 on every member, bring them all onto the base as the recovery below does, then steps 5–8 on each.

1. **Check the chain.** Each member above the bottom has its base on the previous member's head branch, its head in this repo, and the marker; add a missing one by appending its line to the body (`gh pr edit <N> --body-file`).
2. **Prove every member**, bottom-up, through steps 1–8 of [Deliver to a level](../SKILL.md#deliver-to-a-level), without adding the enqueue label. For a member above the bottom, this replaces all of step 4: it checks only that `--parent-head`, or the previous member's head the recovery below rebased, is the previous member's head or an ancestor of it, else `blocked: parent head mismatch` (no wait, no rebase, no read of the parent's merge), and Phase 7's stacked-base condition does not block it. Step 8 runs up to its merge or enqueue command and stops there: the re-read and hard stops, the `REVIEW_REQUIRED` request, judged against the release target's required reviews since the parent branch has none (`required_pull_request_reviews` from `gh api repos/$SLUG/branches/<release target>/protection`, a 404 meaning none when the branch is unprotected (`gh api repos/$SLUG/branches/<release target> --jq .protected`) or this account is an admin (`gh api repos/$SLUG --jq .permissions.admin`), else `blocked: cannot read required reviews`, and the `pull_request` rule from `gh api repos/$SLUG/rules/branches/<release target>`, compared with `latestReviews`), a `DIRTY` update (merging the member's own base in). A member that ends otherwise stops the members above it; the chain below it still lands. The **top** is the highest member proven here, since a member pulls in only what is below it; with none proven, report each member's outcome and stop.
3. **Queue the top member once.** First re-read every member up to the top: each `headRefOid` is its proven head (else step 2 for it), and a step-1 hard stop on one makes the member below the lowest stopped one the top. A stopped or unproven member that is queued (Mergify's `queued` label or queue check) or carries the enqueue label is disarmed first as a [base update](../SKILL.md#base-update) says, since a dequeue frees only the members above it. Remove the `dequeued` label from each. Then, unless Mergify's `queued` label or queue check shows the top already queued, `gh pr comment <top> --body "@mergifyio queue"`, whatever the repo's single-PR trigger.
4. **Wait** on the top member as [Wait](#wait) says; a re-run resumes there. Handle `head <new>` or a dequeue of the top as Wait says (its fixes, and its stop on a second dequeue), then step 3. A dequeue caused by a member below (`stack-predecessor-dequeued`): find the member whose Mergify check names the cause and handle it the same way, unless it conflicts after a member below it landed alone, which is the recovery below and does not count toward the second-dequeue stop (a second conflict on the same member does); then step 3.
5. **Landed:** each member is `MERGED` at its proven head or one same-change(`<proven>`, `headRefOid`) accepts, with its merge commit on the release target (`git fetch origin <release target>`, then `git merge-base --is-ancestor <mergeCommit.oid> origin/<release target>`: exit 1 means merged off it, any other failure `blocked: <error>`), else `blocked: stack member #<N> not merged`, `blocked: merged with a different change`, or `blocked: stack member #<N> merged off <release target>`. Delete each head branch, run Phase 7b per member, then step 9 with the top member's merge commit.

A Mergify stack lands a member at a time and nothing rebases the rest, so a squashed member can leave the members above it conflicting, and dequeued. Then disarm the queue as a [base update](../SKILL.md#base-update) says, and bring each remaining member, bottom-up, onto its parent with rebase-and-prove(`git merge-base <member head> <its parent's old head>`, `<the base for the lowest, else its parent's head branch>`); each rebased head is that member's proven head from then on. Run steps 5–8 on each as step 2 does, then step 3.
