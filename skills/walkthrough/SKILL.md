---
name: walkthrough
description: Go through finished but unmerged work with the owner one part at a time — for each PR of a stack or overnight run, one briefing (the problem, why it's needed, before/after, risks, one recommendation) and one open ask with four answers (land, change, drop, park) — and show the next part only once the current one is settled and the next is rebased onto the result and re-checked. Use when the owner says "let's go slowly", "one by one", "walk me through the PRs", "I want to review each part before it lands", after an `overnight` run or any batch of PRs they haven't looked at yet, or when they choose overnight's walkthrough move. Not for open questions without a PR (`decide`), PRs by other people awaiting your review (`review-queue`), or explaining one change (`explain`).
---

# walkthrough

An agent can build in one night more than its owner can take in at one sitting. Handed over as
six merge buttons, that work gets approved unread or thrown away whole. This skill hands it over
one part at a time, and the first question about each part is whether it should exist, not
whether its code is good.

**One part, one open ask, then stop.** The next part is not shown, linked as an ask, or prepared
as a question until the current one is settled.

It decides nothing and builds little: `explain` writes the briefing, `deliver` proves and merges.

## 1. Collect the parts

A **part** is one PR. Take them from what the owner named: PR numbers, an `overnight` report, a
spec's PRs; with nothing named, this session's open PRs. Never add someone else's PR.

Read each PR's state, base, head and body, and note:

- **Built on:** the parent PR and the exact parent head this branch contains
  (`git merge-base <part head> <parent head>`). Every rebase of this part starts from this commit.
  Don't update it when the parent moves, and don't recompute it: once the parent is rebased,
  `merge-base` gives an older commit, and the parent's changes leak into this part. Only a rebase
  of this part itself changes it ([Move a part](#move-a-part)).
- **Needs:** which later parts use what this one adds, read from the code. Being stacked on a PR
  is not the same as needing it.
- **Ready or not:** whether `deliver`'s Next moves call it `ready`, or waiting only on its parent.
  Get any other part there with `deliver --pr <N>` when its turn comes. If that fails, its
  briefing says what blocks it and has no land answer.

**Order:** parents before children. Finish one chain before starting another. Between independent
chains, take the one whose first part is most likely to be dropped or changed: that answer can
save the owner the rest.

Keep the list, the heads and every answer in `<runs>/walkthrough/<owner>-<repo>-<first PR number>.md`, where
`<runs>` is `paths.runs` from `.ai/agentic.config.json`, else `.context/` if it exists, else
`/tmp/`. Never commit it. A walkthrough outlives a session's context: on resuming, read this file
and the PRs' live state before saying anything.

**Clear competing asks.** Withdraw your own open asks to merge or deliver these PRs, the
land-everything one included. From here each part's ask is the only current list of moves for its
PR: when `deliver` runs inside a walkthrough, its Next moves block is input for that ask. Don't
print it or turn it into a second ask.

## 2. The whole, once

Open with a short message: what all the parts do together for a person, one before/after diagram,
and the numbered list, one line per part. Say that the owner can stop at any point and land the
rest together. Part 1's briefing follows in the same turn.

## 3. Brief one part

Read the diff and the spec yourself; the PR body is a claim. Follow the evidence rules of
`explain` (checked, attributed, or marked unverified) and its plain-words style: no paths or
identifiers in the briefing.

```
Part <n> of <total>: <what it does for a person> (#<N>)

**Problem** — what goes wrong today, as one concrete example with a named person.
**Why it's needed** — who hits this and how often, measured where it can be; what happens if we
never land it. "Nobody hits this yet" is a finding: say it.
**Before / after** — the same example on both sides. Screenshots for a screen, the caller's code
for an API, a small table or diagram for behaviour.
**How it's solved** — two or three sentences, and the simpler option that was passed over.
**Risks** — what could break and for whom, what no test or browser check covered, how to undo it.
**Decided without you** — assumptions the build made in this part.
**If you drop it** — which later parts go too, and which survive.
➡️ **Recommendation** — land, change, drop or park, the main reason, and your confidence.
Try it: <preview link and the two or three clicks to see it>
```

Leave out a line that has nothing to say, except **Why it's needed**, **Risks** and the
recommendation. Recommend dropping or parking when the evidence points there; a walkthrough where
every part comes back "land" by habit is a slower merge button.

## 4. Ask, then stop

Use the host's asks tool when it has one (Paseo: `ask_create`): one ask holding the briefing.
Otherwise end the message with the four answers, lettered.

- **Land** — one answer per level in `deliver`'s Deliver moves for this PR, with the instruction
  copied exactly, head included. Where the repo delivers through its own skills, use that
  pipeline's instruction instead. If `deliver` lists review moves, offer those too, so the owner
  picks who gets paged. Offer no land move for several parts here.
- **Change** — the owner says what.
- **Drop** — name the later parts that go with it.
- **Park** — keep the PR open and move on. Name what would reopen it.

End the turn. A question from the owner is not an answer: reply to it, correct the briefing if it
was wrong, and leave the same ask open.

## 5. Settle it

Write the answer and its reason into the run file first. A click carries no reason: record the
briefing's main reason, marked as yours, and don't ask for one. Close the part's ask once the part
is settled.

- **Land:** run the chosen `deliver` instruction. Settled when the PR has reached the chosen level.
  When it stops short, fix what `deliver` can fix, then update the same ask at the new head. When
  only the owner or a reviewer can clear it, say so in that ask, with park beside it. A review
  move settles nothing: request the review and keep the ask, now waiting on that person. Merged,
  but a later level failed: the part counts as landed, and the failed level goes to the owner as
  its own problem.
- **Change:** a part that [could not be moved](#move-a-part) is moved first, with this change as
  its rework: the owner asked for it, so resolving a conflict or changing the part's scope that way
  is allowed wherever *Rebase-and-prove* would stop for it, whatever its size, and the part is
  always re-proven before the push. For any other part:
  1. `git fetch origin`. Stop on uncommitted changes, or on commits in `origin/<branch>..<branch>`
     that are neither this change, from an interrupted run, nor old copies from before a rebase.
     Continue from this change's own commits; ask about any others.
  2. Otherwise start from the remote branch, `git switch --no-track -C <branch> origin/<branch>`,
     because an earlier rebase moved only that one. If another worktree holds the branch, work
     there. Check that you are on it before committing.
  3. Commit the change. Make the local base match the remote (`git branch -f --no-track <base> origin/<base>`,
     or `git reset --keep origin/<base>` in the worktree that holds it; ask if it has commits of
     its own), since `deliver` diffs against it. Then run
     `deliver --base <the PR's current base>` from the branch. Not `--pr`: it works on the pushed
     head and would prove the old code.

  Either way, take the moves from `deliver`'s result (for a moved part, run `deliver --pr <N>` after
  the push), then update the same ask to the new head and reopen it, leading with what changed. Settled only
  by a later land, drop or park.
- **Drop:** close the PR with the comment "Dropped by the owner in a walkthrough." and keep its
  branch: the PR can then be reopened, and children still based on it stay open. Later parts that
  need it, which the ask named, are closed the same way. Settled when closed.
- **Park:** leave the PR open. Later parts that need it are parked too. Settled at once.

**Withdraw an earlier land click first.** Before a change, drop or park, run `deliver`'s *Disarm* on
the PR if land was ever clicked on it, and record that click as withdrawn. A queued or
auto-merging PR would otherwise still merge after the owner said no.

### Prepare the next part

1. **Move it** when the part it is stacked on is settled ([below](#move-a-part)), unless the land
   already rebased it.
2. **Re-check it:** `deliver --pr <M>` proves `ready` on the new head (local checks, review, CI,
   QA where the repo gates on it) and gives the current moves.
3. **Re-read the rest** against the answer. Does a later part still make sense, does its reason
   still hold, does the order? Update the list and say in one line what changed. Move the parts
   after the next one only at their own turn: rebasing the whole stack after every answer costs a
   CI run per part each time.

Then brief it: back to step 3. While CI runs, the state is "working, nothing needed from you".

### Move a part

The only way a part changes its base here. Set up as step 3 of `deliver`'s
*Deliver to a level* says, with `<sha>` = the part's current head, and switch back on every exit.
Then run its *Rebase-and-prove* with `<from>` = the part's **built on** commit and `<onto>` = the
release target, or the parent's branch when "land the rest" says so. Between that procedure's
step 2 (compare) and step 3 (retarget and push), ask whether the code under the part is still the
code it was proven on:

- **Yes:** every part below it either landed or is still in `<onto>`, and that part's own diff has
  the patch-id it had when this part was built on it. Equal values keep the old proofs.
- **No:** anything else, such as a part below it that was dropped, parked or changed since. No earlier proof counts, even
  when this part's own diff is identical. Run `deliver`'s Phases 2, 2b and 3 on the rebased head,
  with `origin/<onto>` as `<BASE_REF>`. If something fails because dropped or parked code is missing, the part
  did need it: rework it only if the fix is small, then run the three phases again. QA, where the
  repo gates on it, is redone after the push.

Write down which it was and why. Then retarget and push, and record the new base and head, with
**built on** = the commit it now sits on.

**It could not be moved** when any of this stops, whatever the reason. If the detached head carries
new work (a rework, a resolved conflict), keep it on a local branch named in the run file before
switching back, and continue from it next time. Its **built on** stays the
same; read its base and head from the PR again, since the forge may have retargeted it. Brief it as
it is, without a land answer, saying what stopped it and what landing it would take. If nothing is
left of the part after the rebase, recommend dropping it.

## 6. Done

When every part is settled, or the owner stops, close with one table: part, answer, reason, where
it is now. Under it: parked parts with what reopens them, and follow-ups that came up and were not
built.

- **"Land the rest"** covers the parts not settled yet. Dropped and parked parts stay as they are:
  say so. One part left: point to the land answer on its open ask. Several, parents first:
  1. [Move](#move-a-part) every part whose parent is settled. One that can't be moved stays out,
     with the parts stacked on it.
  2. A part whose parent is also landing but which no longer contains that parent's head: move it
     the same way, with `<onto>` = the parent's branch.
  3. Run `deliver --pr <N>` on each part moved, then replace the open ask with one that lists
     `deliver`'s land move per stack and its Deliver move per independent part. Check that every PR
     in it is one of these parts: a land move follows the stack, and could otherwise take a parked
     parent along. Its click lands them all.
- **The owner stops early:** list each part whose parent was rebased or settled as "needs a rebase
  from `<built on>`", so whoever continues doesn't have to work it out.
- When a reason will matter to the next reader ("dropped, because nobody uses X"), run `document`
  to put it in the spec or decision record. An answer that lives only in the chat gets rebuilt.

**Unattended** (`-p`, cron): write step 2 and every briefing to one file, ask nothing, settle
nothing, and say so.

## Hard rules

1. **One open ask at a time.** Not six with a suggested order.
2. **Nothing lands, closes or changes without the owner's answer on that part.** Starting the
   walkthrough approves two things: moving parts as step 5 says, and the fixes `deliver` needs to get a
   part to `ready`. The briefing names every such fix.
3. **Never past `deliver`.** No merge, force-push or retarget outside its procedures; its hard
   stops hold here too.
4. **"Why is this needed" gets a real answer.** Sunk work is not a reason to land.
5. **The briefing matches the head the owner would land.** If the head moves while the ask is
   open, update the ask before anyone clicks it.
