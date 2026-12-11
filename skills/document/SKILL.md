---
name: document
description: Write up what a conversation produced that a future reader will need — facts established, decisions and why, dead ends, how something is set up — and put each piece where the next person or agent in that situation will look, handing it to the skill that owns that kind of record (postmortem for an incident, radar for an outside artifact, learn for a correction, a spec for a decision or a plan's outcome) or writing the README or runbook section itself. Repo first, memory last; says so when nothing is worth keeping. Use when invoked as "/document", when the user says "write this down", "document this", "should we note this somewhere", "zapisz to gdzieś", "udokumentuj", or can't tell which of those skills fits, or when handed another session's transcript to harvest. "Do we have this documented?" gets an answer first, then an offer. When a session ends having investigated, set up, researched or decided something it never wrote down, offer this skill in one line rather than running it.
---

# document

A session that found something out and left it only in chat gets paid for twice: once now, and
again by whoever rediscovers it. This skill sends each piece of durable knowledge to the one home
its next reader opens, through the skill that already owns that kind of record. It adds no new
document type.

**Write the knowledge, not the conversation.** Who said what, and when, belongs only in a
postmortem timeline. Everywhere else, write what the next reader needs: the fact, the reason, and
what didn't work.

## 0. Input and where to work

- **No argument:** harvest the current conversation.
- **A transcript path or a session id**, e.g. from a nightly session review: resolve it through
  the host's store. In Claude Code that is `~/.claude/projects/*/<id>*.jsonl`; for a Paseo agent,
  `paseo logs <id> --host <host>`. Skim the user and assistant text first; the tool output runs
  to megabytes. Then open the tool results behind each fact you record, because an assistant's
  summary can be wrong. Mark a fact whose evidence you didn't check as inferred. This is
  **harvest mode**: you only write
  down what that session learned. Never continue its task, redo its steps, touch its asks, or
  fix what it left broken.
- **Where to write:** never commit in a session's own checkout. It may sit on an unmerged
  feature branch, or be in use by a live agent. For every repo you write to (the session's,
  resolved from its `cwd` and git remote, or another one an item routes to), `git fetch`, then
  create a worktree on a new branch off `origin/<PR base>`, under the OS temp dir. Resolve the
  PR base the way the repo's delivery flow does (`deliver`'s order: agent config, Skill profile
  `baseBranch`, contributing docs, else the default branch). Remove the worktree once its PR is
  open. A `cwd` that no longer exists still names its repo through the transcript; if it
  doesn't, ask.
- **Not invoked explicitly** (you noticed the trigger yourself): offer the skill in one line, and
  run it only after a yes. "Do we have this documented?" is a question: answer it by checking the
  docs, then offer to write up whatever is missing.

## 1. Harvest

List what the session produced that outlives it, one line per item:

- **Facts** established, with evidence: how a system behaves, a limit, a root cause, a measured
  number.
- **Decisions**, with the reason and the options rejected. Only what the owner actually decided:
  a recommendation nobody accepted is an open question, not a decision.
- **Dead ends:** what was tried, and why it failed. These are the most expensive things to
  rediscover.
- **Setup and operations:** how something is installed, configured, signed into or recovered,
  including the gotchas.
- **Open questions and follow-ups** the session left behind.

Drop every item that is already recorded where its reader looks. Grep the repo's docs, specs
and agent docs on the PR base, and memory. Also check this session's own open PRs and branches
(`gh pr list --author @me --state open` and their diffs): a doc in an open PR counts as recorded. A commit message or a PR description does not count; nobody looks there for "how does
X work".

If nothing is left, say "nothing durable to write" and list what you checked. A plain Q&A, or a
routine change whose PR already adds its docs, ends here.

## 2. Route each item

Route **per item**, not per session: one session often feeds several homes. For each item, take
the first home that fits:

1. **An incident that has ended** (something broke for users or systems and is now restored) →
   `postmortem`. If it is still broken, don't route that item: report it as an open follow-up and
   carry on with the rest. Outside harvest mode, fixing it comes before any write-up.
2. **The verdict on an outside artifact** (a post, a launch, a thread) that was weighed but not
   acted on → `radar`. If the session decided something or built it because of the artifact,
   that is route 5, and the record should link the artifact.
3. **The user corrected an agent about something already settled** → `learn`. In harvest mode,
   tell it to skip its "fix what it spoiled" step: that session's work is not yours to redo.
4. **A problem seen for the second time or more**, or the user says "this keeps happening" → the
   user's skill for recurring problems (e.g. `systematize`) when installed. Otherwise list the
   problem and its sightings as a follow-up.
5. **A decision, research towards one, or the outcome of planned work**, including work that was
   abandoned or changed course:
   - **No decision yet:** research without a decision is never a decision record. Write it as a
     spec with open questions (where specs go: see the last bullet), or add it to the existing
     one.
   - **The work had a spec:** update it. Put an outcome summary at the top, plus a changelog row
     if the repo keeps them. Don't start a second document about the same work.
   - **A decision about one thing's setup**, such as "we kept default X because Y": add it as a
     "why" line next to that thing (route 6). It doesn't need a spec.
   - **Any other decision:** add a decision record if the repo keeps them (`decisions.md`,
     ADRs). Otherwise write a new spec.
   - **Where specs go:** the repo's `Specs` location (see the Skill profile), through the repo's
     spec-writing skill when it has one. If the repo has no spec location, put it in the tracker
     ticket the work belongs to; if there is none, ask. Never invent a spec directory.
   - Planned work that went badly is not an incident unless it hurt users. A migration that
     failed in staging and was replanned is a spec outcome, not a postmortem.
6. **How something is set up, operated or recovered** → the README or runbook of the thing it
   describes, in the package or directory that owns it. Add a section; don't create a new
   top-level doc. A rule agents must act on goes into that repo's agent docs, in the section they
   act from.
7. **Business knowledge** (a prospect, a client, a contract, pricing, people) → wherever the
   repo's agent docs route that subject (a CRM, a tracker, a dedicated repo). Write only what that
   system is meant to hold, and never put it in a public repo.
8. **Matters only on the machine the session ran on**, and nowhere else → memory on that machine.
   Memory stays on one machine, so it is never the only home for something another machine or
   repo needs. If the session ran on another host, report the item as a follow-up for that host
   instead.

Ask the owner only when an item's home is genuinely ambiguous, such as two repos that could each
own it. Put all such items in one ask, each with your pick.

## 3. Write it

- **Delegate first.** Hand each delegated item to its skill, with the harvested evidence: times,
  links, dead ends. Run each in its own fresh worktree and branch, made as step 0 says, and tell
  it so; otherwise it branches from whatever is checked out. Let it follow its own procedure. Once they finish, re-run step 1's
  "already recorded" check before writing your own items, because a postmortem ships its own
  runbook entry. Don't write the same fact twice.
- **Before writing your own items,** read the target doc and its neighbours, and match their
  language, headings and tone. Update an existing section before adding a new one. Give each fact
  one home, and link to it from everywhere else; copies drift. Date anything that describes a
  machine, a person, or a state that will change.
- **Write for someone new to it:** the fact or rule first, then the reason, then the detail. Mark
  inferred facts as inferred.
- **Never write** secrets, tokens, codes, or the contents of credential files.
- **Confidentiality gate.** When the target repo is not the sole audience — it is public, or not
  owned by the client the material is about (your own internal repo, another client's repo, a
  shared library) — write no non-public detail of any client. That means their names, staff, repo
  names, local paths, internal spec or ticket IDs, name-carrying identifiers (module or env-var
  prefixes, service names), infrastructure (hosts, endpoints, accounts) or their data. The only
  exception is a detail already public in the client's own material, verified rather than
  assumed. The same holds for your company's own non-public business: internal product names,
  platform and vendor decisions, and why you stop contributing somewhere. Provenance is where this usually leaks: "set up like client X's
  box" leaks the name. Keep the engineering, drop the address. Personal data goes only into a
  system meant to hold it (route 7), never into a repo or memory.

## 4. Ship

- **Repo changes:** open one PR per repo for the items you wrote yourself, from the fresh worktree
  in step 0. Deliver it through the repo's delivery flow (`deliver` when it's installed), and
  follow the repo's commit and version rules. Each delegated item ships from its own branch as its
  own PR: `postmortem` and `learn` open theirs, and a `radar` note, which `radar` only commits,
  you deliver as its own PR. Never fold theirs into yours. Never merge.
- **Prove each item lands.** From the repo's agent docs or docs index, confirm that a new section
  or file is linked or sits where readers already look. If it doesn't, add the link in the same
  PR.
- **Memory:** update the existing entry rather than adding a near-duplicate, and add it to the
  index.
- **Follow-ups the session left:** raise one ask each when the session uses asks; otherwise list
  them in the report.

## 5. Report

One line per item: what it was, and where it went (a file and a PR link, or the skill it was
handed to), or "skipped: already in <doc>". Add one line for anything the owner still has to
decide.

## Examples

**A remote machine set up over a long session.** The session ran tool installs and sign-ins. It
also set up an autostart that had to avoid a GUI consent prompt, and a remote-desktop client that
needed a specific setting. Route 6: add a section to the README next to the machine's setup
script, covering what was installed, which sign-ins were done, and the gotchas with their
workarounds. Leave out secrets, and don't repeat commands the script already runs.

**A planned migration that changed course.** New CI runners were rolled out, one job failed in a
way the spec hadn't foreseen, and the team moved that job back. The user asks: "a postmortem, or
update the spec?" Nothing broke for users, so this is route 5. Rewrite the spec's summary as the
outcome: what shipped, what was reverted and why, and what was tried. Add a changelog row. No
postmortem.

**A hosting question researched and left open.** Three options were priced, and the owner didn't
pick one. Route 5, no decision yet: a spec with the options, the measured prices and their basis,
and open questions. It is not a decision record, because nothing was decided.
