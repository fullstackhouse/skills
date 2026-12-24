---
name: walkthrough
description: Go through a body of work with its owner one part at a time — a stack of PRs, a spec's sections, mockups, a migration plan, a batch of findings or drafts, whatever divides into parts — with one briefing per part (why it's needed, before/after, risks, one recommendation) and one open ask (accept, change, drop, park), moving straight to the next part on each answer and carrying all the answers out together at the end. Use when the owner says "let's go slowly", "one by one", "walk me through it", "I want to go over each part before it goes in", or when there is more work on the table than they can judge in one sitting, such as after an `overnight` run. Not for open questions with no work behind them (`decide`), or for explaining one thing (`explain`).
---

# walkthrough

An agent can produce more in one night than its owner can take in at one sitting. Handed over
whole, that work gets approved unread or thrown away. This skill hands it over one part at a
time, and the first question about each part is whether it should exist, not whether it is done
well.

**Decide first, carry out after.** The owner's time goes into answers, never into waiting. The
next part follows each answer at once, and anything slow happens in the background or at the end.

## 1. Prepare everything up front

A **part** is the smallest piece the owner can accept or drop on its own. Use the division the
work already has (PRs, sections, screens, steps, items); split or merge only where a piece can't
be judged alone. It may be planned, drafted or built: say which.

Read all of it and draft every briefing before showing the first.

- Note which later parts really **need** each part. Coming after it is not needing it.
- A part goes after the ones it needs. Otherwise start with the one most likely to be dropped or
  changed, since that answer can save the owner the rest.
- Withdraw your own open asks about these parts, so each has one place to be answered.

Keep the parts, the version of each one shown, and the answers in an uncommitted run file
(`.context/walkthrough/`, where the repo has `.context/`), and reread it when resuming.
In a new session, list the recorded answers and get one confirmation before carrying them out.

## 2. Show the whole, once

What all the parts do together for a person, one before/after diagram, and the numbered list, one
line each: its version, what accepting it sets off and when, and your recommendation when it isn't
accept. Say that the owner can say "accept the rest" at any point: it covers what this list names.
Part 1 follows in the same turn.

## 3. One part, one open ask

The briefing is `explain`'s Short, titled "Part <n> of <total>", adjusted to the answers so far,
plus:

- **Decided without you:** assumptions made in this part.
- **If you drop it:** which later parts go too.
- **See it yourself:** the link and the steps, when there is something to open.
- **Recommendation**, in place of `explain`'s: accept, change, drop or park. "Nobody needs this
  yet" is a reason to drop; the effort already spent is not a reason to accept. A walkthrough where
  every part comes back "accept" by habit is a slower approve-all button.

Put it in one ask (the host's asks tool, else lettered answers) and end the turn:

- **Accept:** name exactly what it sets off (merged to production, published, sent, built next)
  and for which version. This answer is the owner's approval for that, and for nothing more.
- **Change:** the owner says what. It comes back once, after the last part.
- **Drop:** discard it, with the later parts that need it.
- **Park:** leave it as it is, with the later parts that need it. Name what would reopen it.

On an answer, record it and show the next part in the same turn. A question is not an answer:
reply, and leave the ask open. When an answer changes what a later part is for, say so in that
part's briefing. A requested change can start in the background if it doesn't touch what the
owner is looking at; so can an accepted part they want shipped right away.

## 4. Carry it all out, once

After the last part, or on "accept the rest" (which accepts every part not answered yet). Each kind
of work goes through the skill or process that owns it; for PRs, repairs included, that is
`deliver` (`--restack-from`, then `--land` or `--pr`).

1. **Drop** what was dropped, in a way that can be undone.
2. **Finish the changes, and repair the accepted parts** that stood on something dropped, parked or
   changed. Leave parked parts as they are.
3. **Ask again** about each part the owner asked to change, and each accepted part that changed in
   substance or no longer holds: one at a time, leading with what changed. Run 1–3 again for any
   answer that isn't accept.
4. **Put in what was accepted**, together where the project allows it. For a plan or spec that is
   the document itself, then `kickoff` or `overnight` for the accepted parts only, if accepting
   meant building.

Close with one table: part, answer, reason, where it is now, and what reopens each parked part. A
reason the next reader needs ("dropped, because nobody uses X") goes through `document`.

**Unattended:** write the whole and every briefing to one file. Ask nothing, carry out nothing.

**Hard rule:** nothing goes in, goes away or changes without the owner's answer on that part, or on
one it needs. If a part changed in substance after they accepted it, ask again.
