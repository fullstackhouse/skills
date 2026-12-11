# Merging through a merge queue

A merge queue tests each PR on the latest base before it lands, so a green PR can't turn the base red by merging onto a base that moved. Where a repo runs one, an agent never merges: it enqueues the PR and waits for the queue to merge it. Every skill that merges follows this file; today that is deliver's step 8 ([Deliver to a level](../SKILL.md#deliver-to-a-level)).

## Detect

Once per run, before step 8 merges:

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

Mergify queues a stack as a unit: `@mergifyio queue` on the top member queues every member below it, none enters until all meet their `queue_conditions`, and they land bottom-up. It recognizes a chain only when each member's base is the previous member's head branch, each member above the bottom carries `Depends-On: #<previous>` in its body (deliver's Phase 5 writes it), and every head branch is in this repo; a GitHub-native stack (gh-stack) needs no marker. GitHub's merge queue has no stacks: there, and without a queue, a train lands bottom-up, one `deliver --pr <N> --to <level> --parent …` per member.

A **train** is one owner approval covering several PRs: overnight's train move, or a message naming them. When stacked members of a train form a Mergify stack, deliver lands that chain with one queue command instead of one merge per member:

1. **Prove every member**, bottom-up, through steps 1–7 of [Deliver to a level](../SKILL.md#deliver-to-a-level), with two changes: step 4 neither waits for the parent to merge nor rebases (each member stays on its parent's branch, and `--parent-head` must still be the parent's head or an ancestor of it), and nothing merges. Each member ends `ready` with the train's labels on it: `qa-approved` where step 7 applies, and the enqueue label where the repo uses one. A member that does not stops the members above it; queue the highest member that did, since a member pulls in only what is below it.
2. **Queue the top member once:** `gh pr comment <top> --body "@mergifyio queue"`. Until every member meets its conditions, its check reads *Waiting for the rest of the stack*.
3. **Wait** on the top member as [Wait](#wait) says. `merged` there means the chain landed: confirm each member is `MERGED` (`gh pr view <N> --json state,mergeCommit`), delete each head branch, run Phase 7b per member, then step 9 with the top member's merge commit, which contains the rest.

Whether Mergify lands the stack as one merge or one member at a time depends on its queue rule (`merge_method`, `commit_message_format`, `commit_message_template`, `batch_size`); rely on neither. A member landed alone leaves its pre-squash commits in the branches above it, so the next one can be dequeued for a conflict, taking every member above it out too. Then rebase the lowest remaining member with rebase-and-prove(`<landed member's head>`, `<base>`), each one above it with rebase-and-prove(`<its parent's old head>`, `<its parent's head branch>`), and queue the top again. Read any other dequeue as for a single PR.
