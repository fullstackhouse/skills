---
name: walkthrough
description: Go through a body of work with its owner one part at a time — a stack of PRs, a spec's sections, mockups, a migration plan, a batch of findings or drafts, whatever divides into parts — agreeing the shared approach first, then one short briefing per part (what changes, why, what stays the same, one recommendation) and one open ask (accept, change, drop, park), moving straight to the next part unless an answer changes the design, and carrying all the answers out together at the end. Use when the owner says "let's go slowly", "one by one", "walk me through it", "I want to go over each part before it goes in", or when there is more work on the table than they can judge in one sitting, such as after an `overnight` run. Not for open questions with no work behind them (`decide`), or for explaining one thing (`explain`).
---

# walkthrough

An agent can produce more in one night than its owner can take in at one sitting. Handed over
whole, that work gets approved unread or thrown away. This skill hands it over one part at a
time, and the first question about each part is whether it should exist, not whether it is done
well.

**Decide first, carry out after.** The owner's time goes into answers, never into waiting. The
next part follows each answer at once, and anything slow happens in the background or at the end.

## 1. Prepare everything up front

A **part** is the smallest piece the owner would notice and could accept or drop on its own. The
division the work already has (PRs, sections, steps) is the builder's: start from it, then regroup.
Plumbing goes in the first part that needs it, and you settle its details yourself: "changing a day
is one safe save" belongs to the new calendar, not to a question of its own. If that part is dropped
or parked, the plumbing moves to the next part that needs it, whose ask names it; if that one was
already accepted, ask again. Plumbing that no part needs, or that is risky or hard to undo, is a
part of its own, described by its effect or risk. A part may be planned, drafted or built: say which.

Read all of it and draft every briefing before showing the first.

- Note which later parts really **need** each part. Coming after it is not needing it.
- A part goes after the ones it needs. Otherwise the likeliest to be dropped or changed goes first,
  since that answer can save the owner the rest; on a tie, the one most later parts need.
- What the owner has already signed off is not asked again: name it in one line, with where they did.
  If only the design was signed off, still ask about building or merging it, and nothing else.
- Withdraw your own open asks about these parts, so each has one place to be answered.

Keep the parts, the version of each one shown, and the answers in an uncommitted run file
(`.context/walkthrough/` where the repo ignores `.context/`, else
`~/.cache/walkthrough/<repo>-<branch>/`), and reread it when resuming. In a new session, list the recorded answers and get one confirmation before carrying them out.

## 2. Show the whole, and agree the approach

What all the parts do together for a person, one before/after diagram, and the numbered list, one
line each: every PR or piece it covers with its version, plumbing included, what accepting it sets
off and when, and your recommendation when it isn't accept. Say that the owner can say "accept the rest" at any point: it covers what this list names.

Then one ask about the approach the parts share, before any part: that approach in a line or two,
what it leaves alone, your pick, the shared choice the owner is likeliest to overturn with its
alternative as an answer, and "what matters most to you here?" A requirement that cuts across
every part ("one reusable piece, no code per module") is cheap now and expensive at part 4. Put the
whole in this ask's body too, since the owner may read only the ask. The answer approves the approach
and no part, unless it is "accept the rest". Part 1 follows once the briefings reflect the answer.
Skip this ask when the owner has already approved the approach, or the parts share none (a batch
of unrelated findings); part 1 then follows in the same turn, with the whole in its ask's body.

## 3. One part, one open ask

Title it "Part <n> of <total>" and adjust it to the answers so far. By default the briefing is a few
lines: what changes for whom and why it's needed, **what stays the same**, and the recommendation.
Add a line below only when it could change the answer. A big, risky or hard-to-undo part gets
`explain`'s Short and all of them:

- **Decided without you:** assumptions made in this part.
- **If you drop or park it:** which later parts need the part itself and go with it. Never leave
  this out when there are any.
- **See it yourself:** the link and the steps, when there is something to open.

**Recommendation**, always, in place of `explain`'s: accept, change, drop or park. "Nobody needs this
yet" is a reason to drop; the effort already spent is not a reason to accept. A walkthrough where
every part comes back "accept" by habit is a slower approve-all button.

Put it in one ask (the host's asks tool, else lettered answers) and end the turn. Label each
answer by its outcome when the bare word misleads: dropping "remove the tab" is "Keep the tab".

- **Accept:** name exactly what it sets off (merged to production, published, sent, built next)
  and for which version, plumbing included: every PR the part covers. This answer is the owner's approval for that, and for nothing more.
- **Change:** the owner says what. It comes back once, after the last part.
- **Drop:** this part doesn't happen, nor do later parts that need the part itself, not just its
  plumbing; anything made only for them is discarded.
- **Park:** leave it as it is, with the later parts that need the part itself, not just its plumbing.
  Name what would reopen it.

On an answer, record it and show the next part in the same turn. A question is not an answer:
reply, put the reply in the ask, and leave it open. When an answer changes what a later part is for
or needs, say so in that part's briefing. A requested change can start in the background if it
doesn't touch what the owner is looking at; so can an accepted part they want shipped right away.

**When an answer changes the design**, not just its own part (a requirement that cuts across parts, or
a different approach), stop: don't patch the remaining parts. Withdraw the open ask, pause work it
overtakes, rewrite the proposal in the run file, and show the new list as in step 2. It says which
answers still hold (same version, same effect), and for each reworked part that it isn't built yet
and whether accepting means build, or build and merge. Every other part gets its ask, unchanged ones
included. Ask about the approach again only when you had to choose something the owner didn't say;
otherwise the next part follows in the same turn.

**When the owner loses patience**, stop going part by part. "Just do the rest" is "accept the rest",
but if you recommended anything other than accept for a part left, ask about that one first. On a
complaint alone ("why are you asking me this?"), put what is left into one short ask: the list
from step 2, with your recommendation on every part. Its answers are "Do what you recommend" (each
part gets the answer listed beside it), "Accept the rest", or naming the parts to treat differently.

## 4. Carry it all out, once

After the last part, or on "accept the rest" (which accepts every part of the last list not
answered yet; plumbing that moved since that list is named and confirmed before it goes in).
Each kind of work goes through the skill or process that owns it; for PRs, repairs included, that is
`deliver` (`--restack-from`, then `--land` or `--pr`).

1. **Drop** what was dropped, in a way that can be undone.
2. **Finish the changes, and repair the accepted parts** that stood on something dropped, parked or
   changed. Leave parked parts as they are.
3. **Ask again** about each part the owner asked to change and hasn't accepted since, and each accepted
   part that changed in substance from what was listed or no longer holds: one at a time,
   leading with what changed. Run 1–3 again for any answer that isn't accept.
4. **Put in what was accepted**, together where the project allows it. For a plan or spec that is
   the document itself, then `kickoff` or `overnight` for the accepted parts only, if accepting
   meant building.

Close with one table: part, answer, reason, where it is now, and what reopens each parked part. A
reason the next reader needs ("dropped, because nobody uses X") goes through `document`.

**Unattended:** write the whole and every briefing to one file. Ask nothing, carry out nothing.

**Hard rule:** nothing goes in unless the owner accepted that part: in its own ask, with "accept the
rest", in the one short ask that lists it as accept, or in an earlier sign-off that covered putting
this version in. Nothing goes away or changes without their answer on that part, or on one it needs.
If a part changed in substance after they accepted it, ask again.
