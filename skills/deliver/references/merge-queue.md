# Merging through a merge queue

A merge queue tests each PR on the latest base before it lands, so a green PR can't turn the base red by merging onto a base that moved. Where a repo runs one, an agent never merges: it enqueues the PR and waits for the queue to merge it. Every skill that merges follows this file; today that is deliver's step 8 ([Deliver to a level](../SKILL.md#deliver-to-a-level)).

## Detect

Once per run, before step 8 merges:

```bash
git fetch origin <default branch>
for f in .mergify.yml .mergify.yaml .mergify/config.yml .mergify/config.yaml .github/mergify.yml .github/mergify.yaml; do
  git cat-file -e "origin/<default branch>:$f" 2>/dev/null && { echo "$f"; break; }
done
gh api "repos/<SLUG>/rules/branches/<baseRefName>" --jq '[.[] | select(.type == "merge_queue")] | length'
```

- **`enqueue` role:** set in [labels.md](labels.md)'s roles, it is the queue's trigger label: a queue runs, and Enqueue adds that label without reading the Mergify config. Wait as `github` when the ruleset count is above 0, else as `mergify`.
- **Mergify:** the first file found (Mergify reads only that one, and only from the default branch) has `queue_rules`, or `extends:` a config that has. A Mergify config without queue rules is not a queue.
- **GitHub's merge queue:** the ruleset count is above 0.
- **Neither:** no queue; step 8 merges as it says.

<a id="repo-command"></a>**The repo's queue command.** A repo may wrap its queue in a command of its own (e.g. `bash scripts/pr-queue.sh <N> <head>`) that knows its config's quirks. Where a queue runs and the release target documents one, Enqueue runs it in place of its own label and comment steps. It must take the PR number and the head it may queue, since it replaces Enqueue's head pin; a command without a head argument (`gh pr merge --auto`, a bare `@mergifyio queue`) is not one. First hit, read from `origin/<release target>`:
1. the `## Skill profile` key `queueCommand`, for a command documented where rule 2 doesn't look;
2. the root `AGENTS.md` (`CLAUDE.md` when it has none) says to queue a PR with such a command, in its own text or in the section it sends merging to (e.g. a tracker doc's `merge-pr`);
3. neither: Enqueue's own steps.

## Enqueue

Only after steps 1–7 pass on `<sha>`: the queue adds a test on the latest base, it replaces none of deliver's gates (hard stops, QA sign-off, CI green on the head, the review proof). In step 8, `DIRTY` is first updated as step 8 says (a conflict needs a [base update](../SKILL.md#update-after-approval) before any queue can test it), and `BLOCKED` with `REVIEW_REQUIRED` takes step 8's non-admin branches (a review already requested: request no one else, `awaiting-review`; none requested: request the first review candidate, `awaiting-review`) unless Mergify [queues it unapproved](#unapproved) or the PR's author is in [`reviewBypassAuthors`](../SKILL.md#review-bypass), which enqueue it and request no one (a queue that still holds the PR for an approval shows in [Wait](#wait); page no one then either); everything else, `BEHIND` included, enqueues without updating the branch. The queue tests on the latest base, so bringing the branch up to date first only spends a CI run.

<a id="already-queued"></a>**Already queued**: skip to [Wait](#wait); a re-run resumes there. Read it from the queue, never from a trigger label, which a PR can carry while other conditions keep it out:
- Mergify: its queued label is on (`merge_queue.queued_label`, default `queued`; `null` sets none), or the "Mergify Merge Queue" check's title is `In merge queue` or `Running merge queue checks`.
- <a id="github-state"></a>GitHub: `isInMergeQueue` is true. `gh pr view` has no such field; read it with GraphQL, as `scripts/queue-wait.sh` does:
  ```bash
  gh api graphql -f query='query($o:String!,$n:String!,$p:Int!){repository(owner:$o,name:$n){pullRequest(number:$p){id isInMergeQueue autoMergeRequest{enabledAt}}}}' -f o=<o> -f n=<r> -F p=<N>
  ```

<a id="run-repo-command"></a>**The repo has a [queue command](#repo-command):** it replaces the label and comment steps below, `dequeued` label included (the command may read it to decide on a requeue). One thing it can't know: on Mergify, when the [last queue command](#last-queue-command) is a `dequeue` (Disarm's), post `@mergifyio queue` first. Then run it with the PR number and `<sha>` where its docs place them. A command that runs one self-contained script in the repo runs the release target's copy, never the PR head's, which is unmerged code the docs don't describe; copy it, then run the copy with the documented interpreter and arguments (a script that loads files beside it runs as documented):
```bash
git fetch origin <release target> && git show origin/<release target>:<script path> > .context/deliver/queue-command
bash .context/deliver/queue-command <N> <sha>
```
A failed copy is `blocked: cannot read the queue command`; never run an empty one. Its wait can outlast a foreground call, so run it as a background job (Claude Code: `run_in_background`, timeout 7200000). When it exits, wait 60 s (a command may withdraw the PR as it exits, and the queue takes a moment to show it), read the PR (`gh pr view <N> --json state,headRefOid,mergeCommit`, and whether it reads [already queued](#already-queued) as that section says), and take the first hit:
- `MERGED`: `merged <mergeCommit.oid>`, as [Wait](#wait) handles it;
- `CLOSED`: `blocked: closed while queued`;
- a head other than `<sha>`: [disarm](../SKILL.md#disarm), then step 2 on it, which runs the command again from step 8 once the head is re-proven;
- it reads [already queued](#already-queued), or the host stopped the job first: [Wait](#wait);
- exit 0 (a command that queues and returns, before the queue picked it up): [Wait](#wait);
- otherwise: `dequeued`, handled as Wait says, with the command's output as the reason (Wait's reason read only when it names none). Where that requeues, run the command again.

**The `enqueue` role is set:** `<X>` is that label; add it as below, whichever queue runs.

**Mergify.** The enqueue trigger comes from the config, never a guess. First hit:
1. `merge_protections_settings.auto_merge_conditions` holds `label = <X>` (or `label=<X>`, or inside an `or:`);
2. a `pull_request_rules` entry with a `queue` action whose `conditions` hold `label = <X>`;
3. neither: the `@mergifyio queue` command.

<a id="label-free"></a>**Label-free auto-queue:** Mergify would queue this PR with no trigger label on it: `auto_merge_conditions` is `true`, or it or a `queue` action's `conditions` match this PR with its trigger labels removed and its checks passing. Evaluate each condition against the PR (`author`, `base`, `files`, …); only a `label = <X>` outside an `or:` gates it, never `-label` or `label !=`. An auto-queued PR rejoins the queue after an update while its conditions match, and Mergify's docs don't say whether a `dequeue` command still holds it out after a push, so [Disarm](../SKILL.md#disarm) fails closed.

<a id="unapproved"></a>**Mergify queues it unapproved** when the config (with what `extends:` brings in; read it even when the `enqueue` role is set) admits the PR without an approval at every gate, judged on the queue rule it would enter, the first whose other `queue_conditions` it meets:
- that rule sets `branch_protection_injection_mode: none`. Otherwise Mergify copies GitHub's review requirement into its conditions as `github-review-approved`, which `REVIEW_REQUIRED` says the PR lacks;
- its `queue_conditions` and `merge_conditions`, and any `merge_protections` `success_conditions`, hold no approval condition (`github-review-approved`, `github-review-decision = APPROVED`, `approved-reviews-by`, `#approved-reviews-by>=…`), or each sits in an `or:` beside `author = <the PR's author>`;
- the trigger needs none: its conditions (case 1's `auto_merge_conditions`, case 2's rule `conditions`) hold no approval condition, or `commands_restrictions.queue` admits the account deliver comments as (`gh api user --jq .login`), e.g. through `sender = <login>` beside the approval in an `or:`. Unset, it admits anyone with `sender-permission >= write`.

Otherwise step 8's review branches apply.

Other conditions beside the label must hold too; Mergify's check run names any that don't. Remove a `dequeued` label left by an earlier attempt (`merge_queue.dequeued_label`, default `dequeued`), then:

```bash
"${CLAUDE_SKILL_DIR}/scripts/add-label.sh" <SLUG> <N> <X>   # role or 1–2; e.g. auto_merge_conditions: [label = queue] → queue
gh pr comment <N> --body "@mergifyio queue"                    # 3, or after the label as below
```

Post the command after the label too when:
- the [last queue command](#last-queue-command) was a `dequeue`: a PR the command dequeued never rejoins the queue on its own, label or not;
- the trigger's conditions (case 1's `auto_merge_conditions`, case 2's rule `conditions`) need one the PR lacks, such as an approval on a PR Mergify [queues unapproved](#unapproved) or whose author is in `reviewBypassAuthors`. The label alone then queues nothing; the command does, once `queue_conditions` match.

<a id="last-queue-command"></a>**Last queue command:** the last `queue` or `dequeue` command among the PR's comments. Mergify reads a command only at the start of a comment, `@Mergifyio` or `@Mergify` in any case, one space before the name:

```bash
gh pr view <N> --json comments --jq '[.comments[].body | select(test("^@mergify(io)? (de|re)?queue\\b"; "i")) | test("^@mergify(io)? dequeue\\b"; "i")] | last'
# false: a queue; true: a dequeue; null: none
```

A `queue` there may no longer hold the PR: a push by anyone but Mergify cancels a pending command, or takes a queued PR out.

`missing <X>` (the repo has no such label) is `blocked: enqueue label <X> missing`, not a label to create.

**GitHub.** `gh pr merge <N> --match-head-commit <sha>`: no strategy flag (the queue's own method applies) and no `--admin`. It queues the PR, or turns on auto-merge until required checks pass.

**Never `--admin` while a queue is configured**, nor any other way past it: that skips the test on the latest base the queue exists for, and an admin's review bypass goes with it. The one exception is the owner's own message telling you to bypass the queue for this PR, an emergency; a Deliver click is not that message.

## Wait

The queue's CI is a CI wait: hand it to one subagent on the host's cheapest model, as [Waiting on CI](../SKILL.md#waiting-on-ci) does, with this brief:

> Run `"<${CLAUDE_SKILL_DIR}, expanded>/scripts/queue-wait.sh" <mergify|github> <SLUG> <N> <sha> 540 <dequeued label> <queued label, '' when null>` with the tool timeout at 600000 ms. While it prints `waiting`, run it again, at most 10 times. Reply with its last line only.

On its reply:
- `merged <oid>`: back to step 8 after the merge command: delete the remote branch, run Phase 7b, then step 9 with `<oid>` as the merge commit.
- `waiting` after 10 runs (90 min): report `awaiting-queue`, `Now: waiting on the merge queue`, with what the queue's check says it waits on (read it as for `dequeued` below). The PR stays queued; a re-run resumes the wait.
- `head <new>`: in-place queues update the branch themselves. Run same-change(`<sha>`, `<new>`): same change, wait again on `<new>`; changed, [disarm](../SKILL.md#disarm) it, since an [update after approval](../SKILL.md#update-after-approval) counts only once re-proven, then step 2.
- `closed`: `blocked: closed while queued`.
- `dequeued`: read why, from the queue check's text and Mergify's latest dequeue report. Mergify edits its status comment in place and answers each command in a new one, so its newest comment is often not the dequeue: take the last `mergify:report` whose `kind` is `merge_queue.status` and `state` is `dequeued`, by `updated_at` (else its latest comment's text):
  ```bash
  gh api "repos/<SLUG>/commits/<sha>/check-runs" --jq '.check_runs[] | select(.name | test("Mergify|[Mm]erge queue")) | {name, conclusion, title: .output.title, summary: .output.summary}'
  gh api --paginate --slurp "repos/<SLUG>/issues/<N>/comments?per_page=100" | jq '[.[][] | select(.user.login | test("^mergify"))] | sort_by(.updated_at)
    | ([.[].body | capture("<!-- mergify:report (?<r>.*) -->").r | try fromjson catch empty | select(.kind == "merge_queue.status" and .state == "dequeued")] | last
      | select(.) | {title, reason: .dequeue_reason, waiting_for}) // (last | .body)'
  ```
  A failed check (`checks-failed`) is red CI on the latest base: Phase 6 fixes it and pushes it after [disarm](../SKILL.md#disarm), then step 2, which re-proves it through steps 5–7 before step 8 enqueues it again. An interrupted or timed-out check (`checks-interrupted`, `checks-timeout`): requeue once. Mergify: remove the dequeued label, then `@mergifyio queue`; GitHub: `gh pr merge` again; a [repo command](#run-repo-command): run it again, leaving the dequeued label to it. A conflict: update the branch as step 8's `DIRTY` does, then enqueue again. Anything else, or a second dequeue: `blocked: dequeued: <reason>`.

Never merge a dequeued PR directly to get it through.
