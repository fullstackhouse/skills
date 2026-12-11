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

Only after steps 1–7 pass on `<sha>`: the queue adds a test on the latest base, it replaces none of deliver's gates (hard stops, QA sign-off, CI green on the head, the review proof). In step 8, `DIRTY` is first updated as step 8 says (a conflict needs a [base update](../SKILL.md#update-after-approval) before any queue can test it), and `BLOCKED` with `REVIEW_REQUIRED` takes step 8's non-admin branches (a review already requested: request no one else, `awaiting-review`; none requested: request the first review candidate, `awaiting-review`); everything else, `BEHIND` included, enqueues without updating the branch. The queue tests on the latest base, so bringing the branch up to date first only spends a CI run.

**Already queued** (the enqueue label is on, Mergify's queued label (`merge_queue.queued_label` in the config, default `queued`) or "Mergify Merge Queue" check says so, or GitHub's `isInMergeQueue` is true): skip to [Wait](#wait). A re-run resumes there.

**The `enqueue` role is set:** `<X>` is that label; add it as below, whichever queue runs.

**Mergify.** The enqueue trigger comes from the config, never a guess. First hit:
1. `merge_protections_settings.auto_merge_conditions` holds `label = <X>` (or `label=<X>`, or inside an `or:`);
2. a `pull_request_rules` entry with a `queue` action whose `conditions` hold `label = <X>`;
3. neither: the `@mergifyio queue` command.

Other conditions beside the label must hold too; Mergify's check run names any that don't. Remove a `dequeued` label left by an earlier attempt (`merge_queue.dequeued_label`, default `dequeued`), then:

```bash
"${CLAUDE_SKILL_DIR}/scripts/add-label.sh" "$SLUG" <N> <X>   # role or 1–2; e.g. auto_merge_conditions: [label = queue] → queue
gh pr comment <N> --body "@mergifyio queue"                    # 3, or after the label when the last command was a dequeue
```

<a id="queue-command"></a>**Queue command in force:** the last `@mergifyio queue` or `dequeue` comment on the PR is a `queue`. It holds the PR in the queue, or pending until it matches the queue's conditions, until a `dequeue` cancels it:

```bash
gh pr view <N> --json comments --jq '[.comments[].body | select(test("^\\s*@mergifyio\\s+(de|re)?queue\\b"; "i")) | test("^\\s*@mergifyio\\s+dequeue\\b"; "i")] | last'
# false: a queue command is in force; true: the last command was a dequeue; null: none
```

When it prints `true`, post `@mergifyio queue` after adding the label too: a PR the command dequeued never rejoins the queue on its own, label or not. That also re-queues a PR first queued by label and command together, such as an owner's unapproved PR whose label conditions need an approval while the command's restrictions let him queue it.

`missing <X>` (the repo has no such label) is `blocked: enqueue label <X> missing`, not a label to create.

**GitHub.** `gh pr merge <N> --match-head-commit <sha>`: no strategy flag (the queue's own method applies) and no `--admin`. It queues the PR, or turns on auto-merge until required checks pass.

**Never `--admin` while a queue is configured**, nor any other way past it: that skips the test on the latest base the queue exists for, and an admin's review bypass goes with it. The one exception is the owner's own message telling you to bypass the queue for this PR, an emergency; a Deliver click is not that message.

## Wait

The queue's CI is a CI wait: hand it to one subagent on the host's cheapest model, as [Waiting on CI](../SKILL.md#waiting-on-ci) does, with this brief:

> Run `"<${CLAUDE_SKILL_DIR}, expanded>/scripts/queue-wait.sh" <mergify|github> <SLUG> <N> <sha> 540 <dequeued label>` with the tool timeout at 600000 ms. While it prints `waiting`, run it again, at most 10 times. Reply with its last line only.

On its reply:
- `merged <oid>`: back to step 8 after the merge command: delete the remote branch, run Phase 7b, then step 9 with `<oid>` as the merge commit.
- `waiting` after 10 runs (90 min): report `awaiting-queue`, `Now: waiting on the merge queue`, with what the queue's check says it waits on (read it as for `dequeued` below). The PR stays queued; a re-run resumes the wait.
- `head <new>`: in-place queues update the branch themselves. Run same-change(`<sha>`, `<new>`): same change, wait again on `<new>`; changed, [disarm](../SKILL.md#disarm) it, since an [update after approval](../SKILL.md#update-after-approval) counts only once re-proven, then step 2.
- `closed`: `blocked: closed while queued`.
- `dequeued`: read why, from the queue check's text and the queue's latest PR comment:
  ```bash
  gh api "repos/$SLUG/commits/<sha>/check-runs" --jq '.check_runs[] | select(.name | test("Mergify|[Mm]erge queue")) | {name, conclusion, title: .output.title, summary: .output.summary}'
  gh pr view <N> --json comments --jq '[.comments[] | select(.author.login | test("mergify"))] | last | .body'
  ```
  A failed check (`checks-failed`) is red CI on the latest base: Phase 6 fixes it and pushes it after [disarm](../SKILL.md#disarm), then step 2, which re-proves it through steps 5–7 before step 8 enqueues it again. An interrupted or timed-out check (`checks-interrupted`, `checks-timeout`): requeue once: remove the dequeued label, then `@mergifyio queue` (GitHub: `gh pr merge` again). A conflict: update the branch as step 8's `DIRTY` does, then enqueue again. Anything else, or a second dequeue: `blocked: dequeued: <reason>`.

Never merge a dequeued PR directly to get it through.
