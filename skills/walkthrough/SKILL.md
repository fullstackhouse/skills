---
name: walkthrough
description: Go through finished but unmerged work with the owner one part at a time — for each PR of a stack or overnight run, one briefing (why it's needed, before/after, risks, one recommendation) and one open ask with four answers (land, change, drop, park) — moving straight to the next part on each answer, then carrying all the answers out in one go at the end (one landing PR per stack, no CI wait between parts). Use when the owner says "let's go slowly", "one by one", "walk me through the PRs", "I want to review each part before it lands", after an `overnight` run or any batch of PRs they haven't looked at yet, or when they choose overnight's walkthrough move. Not for open questions without a PR (`decide`), PRs by other people awaiting your review (`review-queue`), or explaining one change (`explain`).
---

# walkthrough

An agent can build in one night more than its owner can take in at one sitting. Handed over as
six merge buttons, that work gets approved unread or thrown away whole. This skill hands it over
one part at a time, and the first question about each part is whether it should exist, not
whether its code is good.

**Decide first, carry out after.** The owner's time goes into answers, never into waiting: the
next part follows each answer at once, with no rebase, merge or CI in between. A part's own diff
reads the same whether or not the part before it has landed.

## 1. Prepare everything up front

A **part** is one PR: the ones the owner named, an `overnight` report's, or this session's open
PRs. Never someone else's. Read them all and draft every briefing before showing the first, so
each answer gets the next part immediately.

- Note which later parts really **need** each part. Being stacked on a PR is not needing it.
- Parents go before children. Between independent chains, start with the one most likely to be
  dropped or changed, since that answer can save the owner the rest.
- A part that isn't `ready` goes through `deliver --pr <N>` in the background, and its briefing
  says what is still open.
- Withdraw your own open asks to merge these PRs.

Keep the parts, their heads and the answers in an uncommitted run file, and reread it when
resuming.

## 2. Show the whole, once

What all the parts do together for a person, one before/after diagram, and the numbered list, one
line each with its PR, head and level. Say that nothing merges until the end, and that the owner can say "land the rest" at
any point. Part 1 follows in the same turn.

## 3. One part, one open ask

The briefing is `explain`'s Short for an unmerged change, titled "Part <n> of <total>", adjusted
to the answers so far, plus:

- **Decided without you:** assumptions the build made here.
- **If you drop it:** which later parts go too.
- **Try it:** the preview link and the clicks to see it.
- **Recommendation**, in place of `explain`'s: land, change, drop or park. "Nobody needs this yet"
  is a reason to drop; the work already spent is not a reason to land. A walkthrough where every
  part comes back "land" by habit is a slower merge button.

Put it in one ask (the host's asks tool, else lettered answers) and end the turn:

- **Land:** to the level `deliver` recommends, the same for a whole stack, naming PR, level and head. All the land
  answers together are the owner's click for step 4.
- **Change:** the owner says what. It comes back once, after the last part.
- **Drop:** close it, with the later parts that need it.
- **Park:** keep it open, with the later parts that need it. Name what would reopen it.

On an answer, record it and show the next part in the same turn. A question is not an answer:
reply, and leave the ask open. When an answer changes what a later part is for, say so in that
part's briefing.

**Background work never holds up the next part.** Start a requested change right away, or
deliver a part the owner wants live now, but one job at a time per checkout. The walk itself only
reads.

## 4. Carry it all out, once

After the last part, or on "land the rest" (which answers land for every part not answered yet):

1. **Close** dropped PRs; keep their branches so they can be reopened. Leave parked ones open.
2. **Finish the changes** and ask about each changed part again, one at a time, leading with what
   changed. Ask as soon as it is pushed, without waiting for CI. Other stacks don't wait for it.
3. **Restack** only the parts with a dropped, parked, changed or already landed part under them,
   parents first:
   `deliver --pr <N> --restack-from <parent head it was built on>`. One that stops comes back to
   the owner with what landing it would take.
4. **Land** what was approved: each stack as one PR with `deliver --land`, an independent part with
   its own Deliver move. Check that no dropped, parked or still-open part is in it.

Report progress without asking for anything. Close with one table: part, answer, reason, where it
is now, and what reopens each parked part. A reason the next reader needs ("dropped, because
nobody uses X") goes through `document`.

**Unattended:** write the whole and every briefing to one file. Ask nothing, carry out nothing.

**Hard rule:** nothing lands, closes or changes without the owner's answer on that part, or on one
it needs. If a part changed after they approved it, beyond an update `deliver` accepts, ask again.
