---
name: walkthrough
description: Go through finished but unmerged work with the owner one part at a time — for each PR of a stack or overnight run, one briefing (the problem, why it's needed, before/after, risks, one recommendation) and one open ask with four answers (land, change, drop, park) — and show the next part only once the current one is settled and the next is rebased onto the result and re-checked. Use when the owner says "let's go slowly", "one by one", "walk me through the PRs", "I want to review each part before it lands", after an `overnight` run or any batch of PRs they haven't looked at yet, or when they choose overnight's walkthrough move. Not for open questions without a PR (`decide`), PRs by other people awaiting your review (`review-queue`), or explaining one change (`explain`).
---

# walkthrough

An agent can build in one night more than its owner can take in at one sitting. Handed over as
six merge buttons, that work gets approved unread or thrown away whole. This skill hands it over
one part at a time, and the first question about each part is whether it should exist, not
whether its code is good.

**One part, one open ask, then stop.** It owns only the order, the ask and what an answer means
for the later parts. `explain` writes each briefing; `deliver` rebases, proves and merges.

## 1. Collect the parts

A **part** is one PR: the ones the owner named, an `overnight` report's, or this session's open
PRs. Never someone else's.

Per part, note the parent PR, the exact parent commit it was **built on** (`git merge-base`, taken
now: after the parent is rebased it gives a wrong answer), and which later parts really **need**
it. Being stacked on a PR is not the same as needing it.

Parents go before children. Between independent chains, start with the one most likely to be
dropped or changed, since that answer can save the owner the rest.

Keep the parts, commits and answers in an uncommitted run file (the repo's `paths.runs`,
`.context/` or `/tmp/`, with the repo in the name), and reread it when resuming. Withdraw your own
open asks to merge these PRs: from here each part's ask is the only list of moves for its PR.

## 2. Show the whole, once

What all the parts do together for a person, one before/after diagram, and the numbered list, one
line each. Say that the owner can stop or land the rest together at any point. Part 1 follows in
the same turn.

## 3. Brief one part and ask

Run `deliver --pr <N>` first if the part isn't `ready`. The briefing is `explain`'s Short for an
unmerged change, titled "Part <n> of <total>", plus what a walkthrough adds:

- **Do we need it at all?** Who hits the problem and how often. "Nobody yet" is a finding: say it.
- **Decided without you:** assumptions the build made here.
- **If you drop it:** which later parts go too.
- **Try it:** the preview link and the clicks to see it.
- **Recommendation:** land, change, drop or park. A walkthrough where every part comes back "land"
  by habit is a slower merge button.

Put it in one ask (the host's asks tool, else lettered answers) and end the turn:

- **Land:** `deliver`'s moves for this PR, copied exactly, except the ones that land several PRs.
- **Change:** the owner says what.
- **Drop:** close it, with the later parts that need it.
- **Park:** keep it open and move on. Name what would reopen it.

A question is not an answer: reply, and leave the ask open. If the head moves, update the ask.

## 4. Settle it, then prepare the next

Record the answer. If land was clicked earlier and the answer is now something else, run
`deliver`'s *Disarm* first, or the queued PR still merges.

- **Land:** settled once merged, whatever happens to a later level.
- **Change:** make it on the part's branch and run `deliver` from there (`--pr` would read the old
  pushed head). Then ask about **the same part again**, leading with what changed.
- **Drop:** close the PR, keep its branch so it can be reopened.
- **Park:** leave the PR open; later parts that need it are parked too.

When a part is settled, prepare **only the next one**, since rebasing the whole stack each time
costs a CI run per part:

1. If it was stacked on a settled part, run `deliver --pr <M> --restack-from <built on>`.
2. If that stops, brief the part as it is, without a land answer, and say what landing it would
   take. A change the owner then asks for is made as part of the restack.
3. Check that the remaining parts still make sense after the answer, and say what changed.

## 5. Finish

- **"Land the rest"** covers unsettled parts only. Restack those whose parent is settled or was
  rebased, then offer one ask with `deliver`'s moves for them. Check that no dropped or parked PR
  is in it: a land move follows the stack and would take a parked parent along.
- **Close with one table:** part, answer, reason, where it is now; then what reopens each parked
  part, and any part that still needs a restack, with its **built on** commit.
- A reason the next reader needs ("dropped, because nobody uses X") goes through `document`.

**Unattended:** write the whole and every briefing to one file. Ask nothing, settle nothing.

## Hard rules

1. **One open ask at a time.** Not six with a suggested order.
2. **Nothing lands, closes or changes without the owner's answer on that part.** Starting the
   walkthrough approves only restacks and the fixes `deliver` needs to reach `ready`; the briefing
   names those fixes.
3. **Sunk work is not a reason to land.**
