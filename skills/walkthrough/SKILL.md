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
  (`git merge-base <part head> <parent head>`). Step 5 rebases from this commit. Never update it
  when the parent moves, and never recompute it later: once the parent is rebased, `merge-base`
  gives an older commit, and the parent's changes leak into this part.
- **Needs:** which later parts use what this one adds, read from the code. Being stacked on a PR
  is not the same as needing it.
- **Ready or not:** whether `deliver`'s Next moves call it `ready`, or waiting only on its parent.
  Get any other part there with `deliver --pr <N>` when its turn comes. If that fails, its
  briefing says what blocks it and has no land answer.

**Order:** parents before children. Finish one chain before starting another. Between independent
chains, take the one whose first part is most likely to be dropped or changed: that answer can
save the owner the rest.

Keep the list, the heads and every answer in `<runs>/walkthrough/<first PR number>.md`, where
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
  pipeline's instruction instead. Offer no land move for several parts here.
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
  If `deliver` stops on something only the owner or a reviewer can clear, say so in the same ask,
  and offer park beside it.
- **Change:** start from the remote branch (`git fetch origin`, then
  `git switch -C <branch> origin/<branch>`), because an earlier rebase moved only that one. Commit
  the change and run `deliver --base <the PR's current base>` from the branch. Not `--pr`: it works
  on the pushed head and would prove the old code. Then update the same ask to the new head and
  reopen it, leading with what changed. Settled only by a later land, drop or park.
- **Drop:** close the PR with the comment "Dropped by the owner in a walkthrough." and keep its
  branch: the PR can then be reopened, and children still based on it stay open. Later parts that
  need it, which the ask named, are closed the same way. Settled when closed.
- **Park:** leave the PR open. Later parts that need it are parked too. Settled at once.

### Prepare the next part

1. **Rebase it** when it was stacked on a part that is now settled, whichever way. Run `deliver`'s
   *Rebase-and-prove* with `<from>` = its **built on** commit from step 1 and `<onto>` = the
   release target. Skip it if the land already rebased this part. Record the new base and head.
   - A child of a **dropped or parked** part must work without it. Run the local checks
     (`deliver`'s Phase 2) after that procedure's step 2, before its step 3 retargets and pushes.
     A conflict or failure that comes from the missing code means the part did need its parent:
     rework it only if the fix is small. Otherwise stop there, with nothing pushed.
   - When the rebase stops, for that reason or because it would change what the part does, the part
     keeps its old base and head. Brief it there without a land answer, saying what landing it
     would take.
2. **Re-check it:** `deliver --pr <M>` proves `ready` on the new head (local checks, review, CI,
   QA where the repo gates on it) and gives the current moves.
3. **Re-read the rest** against the answer. Does a later part still make sense, does its reason
   still hold, does the order? Update the list and say in one line what changed. Rebase the parts
   after the next one only at their own turn: rebasing the whole stack after every answer costs a
   CI run per part each time.

Then brief it: back to step 3. While CI runs, the state is "working, nothing needed from you".

## 6. Done

When every part is settled, or the owner stops, close with one table: part, answer, reason, where
it is now. Under it: parked parts with what reopens them, and follow-ups that came up and were not
built.

- **"Land the rest"** covers the parts not settled yet; parked ones stay parked, and say so. One
  part left: point to the land answer on its open ask. Several: first rebase each child that no
  longer contains its parent's head, parents first, from its **built on** commit onto the parent's
  branch (the release target when the parent is settled), and run `deliver --pr <N>` on it. Then
  replace the open ask with one that lists `deliver`'s land move per stack and its Deliver move per
  independent part. Its click lands them all.
- When a reason will matter to the next reader ("dropped, because nobody uses X"), run `document`
  to put it in the spec or decision record. An answer that lives only in the chat gets rebuilt.

**Unattended** (`-p`, cron): write step 2 and every briefing to one file, ask nothing, settle
nothing, and say so.

## Hard rules

1. **One open ask at a time.** Not six with a suggested order.
2. **Nothing lands, closes or changes without the owner's answer on that part.** Starting the
   walkthrough approves two things: the rebases in step 5, and the fixes `deliver` needs to get a
   part to `ready`. The briefing names every such fix.
3. **Never past `deliver`.** No merge, force-push or retarget outside its procedures; its hard
   stops hold here too.
4. **"Why is this needed" gets a real answer.** Sunk work is not a reason to land.
5. **The briefing matches the head the owner would land.** If the head moves while the ask is
   open, update the ask before anyone clicks it.
