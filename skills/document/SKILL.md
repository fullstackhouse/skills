---
name: document
description: Write up what a conversation produced that a future reader will need — facts established, decisions and why, dead ends, how something is set up — and put each piece where the next person or agent in that situation will look, handing it to the skill that owns that kind of record (postmortem for an incident, radar for an outside artifact, learn for a correction, systematize for a recurring problem, a spec for a decision or a plan's outcome) or writing the README or runbook section itself. Repo first, memory last; says so when nothing is worth keeping. Use when invoked as "/document", when the user says "write this down", "document this", "should we note this somewhere", "do we have this documented", "zapisz to gdzieś", "udokumentuj", or doesn't know which of those skills fits; at the end of a session that investigated, set up, researched or decided something and left it only in chat; or when handed another session's transcript to harvest.
---

# document

A session that found something out and left it only in chat gets paid for twice: once now, and
again by whoever rediscovers it. The job here is to route each piece of durable knowledge to the
one home its next reader opens, using the skill that already owns that kind of record. This skill
adds no new document type.

**Write the knowledge, not the conversation.** "Who said what when" belongs only in a postmortem
timeline. Everywhere else, write what the next reader needs: the fact, the reason, what didn't
work.

## 0. Input

- **No argument:** the current conversation.
- **A transcript path or session id** (e.g. raised by a nightly session review): read that
  session, and work in the repo it ran in (its `cwd`). Harvest it only. Never continue that
  session's own task.

## 1. Harvest

List what the session produced that outlives it. Each item gets one line:

- **Facts** established, with evidence: how a system behaves, a limit, a root cause, a measured
  number.
- **Decisions**, with the reason and the options rejected. Only what the owner actually decided:
  a recommendation nobody accepted is an open question, not a decision.
- **Dead ends:** what was tried, and why it failed. These are the most expensive things to
  rediscover.
- **Setup and operations:** how something is installed, configured, signed into or recovered,
  including the gotchas.
- **Open questions and follow-ups** the session left behind.

Then remove anything already recorded where its reader looks. Grep the repo docs, specs, agent
docs and memory for each item; a commit message or a merged PR body does not count. If nothing is
left, say "nothing durable to write" and list what you checked. A plain Q&A, a routine change, or
a session whose PR already documents itself ends here.

## 2. Route each item

Take the first home that fits. Items from one session often go to different homes:

1. **An incident that has ended** (something broke for users or systems and is restored) →
   `postmortem`. If it is still broken, stop: fix it first.
2. **An artifact from outside drove it** (a post, a launch, a thread) → `radar`.
3. **The user corrected an agent about something already settled** → `learn`.
4. **A problem seen for the second time or more**, or the user says "this keeps happening" →
   `systematize`, or the user's equivalent fleet-process skill when one is installed; otherwise
   write the class and its sightings as a proposal in the item's ask.
5. **A decision, research towards one, or the outcome of planned work**, including work that was
   abandoned or changed course:
   - If the work had a spec, update it: an outcome summary at the top, plus a changelog row
     when the repo keeps them. Don't start a second document about the same work.
   - If the repo keeps decision records (`decisions.md`, ADRs), add one.
   - Otherwise write a new spec in the repo's `Specs` location (see the Skill profile), through
     the repo's spec-writing skill when it has one. Research without a decision goes into a spec
     with open questions, not into a decision record.
   - Planned work that went badly is not an incident unless it hurt users. For example, a
     migration that failed in staging and was replanned is a spec outcome, not a postmortem.
6. **How something is set up, operated or recovered** → the README or runbook of the thing it
   describes, in the package or directory that owns it. Add a section; don't create a new
   top-level doc. A rule agents must act on goes into that repo's agent docs, in the section
   they act from.
7. **Business knowledge** (a prospect, a client, a contract, pricing, people) → wherever the
   repo's agent docs route that subject (a CRM, a tracker, a dedicated repo). Never put it in a
   public repo.
8. **Matters only on this machine** and nowhere else → memory. Memory stays on one machine, so
   it is never the only home for something another machine or repo needs.

Ask the owner only when an item's home is genuinely ambiguous, e.g. two repos could each own it.
In that case, put every such item in one ask, each with your pick.

## 3. Write it

- **Delegated items:** invoke the owning skill with the harvested items as its input: evidence,
  times, links, and the dead ends. Let it follow its own procedure and format; don't repeat its
  work here.
- **Items you write yourself:** first read the target doc and its neighbours, and match their
  language, headings and tone. Update an existing section before adding a new one. Give each fact
  one home and link to it from elsewhere, because copies drift. Date anything that describes a
  machine, a person, or a state that will change.
- Write for someone new to it. Start with the fact or the rule, then the reason, then the detail.
  Mark a fact you inferred rather than verified as such.
- **Never write:** secrets, tokens, codes, the contents of credential files, or personal data. In
  a public repo, also leave out any non-public client detail (names, infrastructure, internal
  IDs).

## 4. Ship

- **Repo changes:** make one branch per repo, with every item for that repo in one PR, through
  the repo's delivery flow (`deliver` when installed), following its commit and version rules.
  Delegated skills open their own PRs; don't fold theirs into yours. Never merge.
- **Memory:** update the existing entry rather than adding a near-duplicate, and add it to the
  index.
- **Follow-ups the session left:** one ask each when the session uses asks; otherwise list them
  in the report.

## 5. Report

Write one line per item: what it was, where it went (a file and a PR link, or the skill it was
handed to), or "skipped: already in <doc>". Add one line for anything the owner still has to
decide.

## Examples

**A remote machine set up over a long session.** The session ran tools installs, sign-ins, an
autostart that had to avoid a GUI consent prompt, and a remote-desktop client that needed a
specific setting. Route 6: add a section to the README next to the machine's setup script,
covering what was installed, which sign-ins were done, and the gotchas with their workarounds. No
secrets, and no list of commands already in the script.

**A planned migration that changed course.** The new CI runners were rolled out, one job failed
in a way the spec hadn't foreseen, and the team moved it back. The user asks: "a postmortem, or
update the spec?" Nothing broke for users, so this is route 5. Rewrite the spec's summary as the
outcome (what shipped, what was reverted and why, what was tried) and add a changelog row. No
postmortem.

**A hosting question researched and left open.** Three options were priced, and the owner didn't
pick one. Route 5: a spec with the options, the measured prices and their basis, and open
questions. This is not a decision record, because nothing was decided.
