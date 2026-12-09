---
name: postmortem
description: >-
  Write a blameless postmortem for an incident that just ended — an outage, a broken deploy,
  a data or security slip, an agent fleet that stalled — from evidence, not memory: impact
  with exact minutes, each separate fault as its own problem with a cause stated as proven,
  most likely or unknown, a UTC timeline that keeps the dead ends, what went wrong in
  detection, escalation and recovery, and long-term fixes as checklists that end in an
  ordered remedy plan with owners and links. Files it in the repo's incidents directory
  and opens the PR; the cheap follow-ups (runbook entry) ship in the same PR, the rest become
  tracker items or asks. Use when invoked as "/postmortem", or when asked to "write up the
  incident", "document the outage", "do a postmortem / post-mortem / RCA / incident report",
  or once an incident you helped fix is resolved. Not for an incident still in progress —
  fix it first.
---

# postmortem

An incident is only paid for once if the next responder — human or agent — finds the
answer written down. The deliverable is one file that a newcomer reads in two minutes and
comes away knowing **what broke, for whom, for how long, why, and what now stops it
recurring**, plus the PR and follow-up items that make "what now" real.

**Blameless, and that includes agents.** Name the system gap that let a person or agent
act the way they did ("nothing told the agents a shared preview outage is infra"), never
the actor ("agent X should have escalated").

**Still on fire? Stop.** Restoring service comes first; this skill runs after. During the
incident, the only postmortem work worth doing is noting timestamps and commands as you go.

## Context specifics — read these first

Repo-agnostic. From the consuming repo's `AGENTS.md` / `CLAUDE.md` (`## Skill profile`):

- **Where incidents live** — an `incidents` knob; else an existing incidents dir
  (`docs/incidents/`, `incidents/`, `postmortems/`); else `docs/incidents/` — a subdir of its
  own, next to `docs/specs/` and the like — creating `docs/` if needed. File name:
  `YYYY-MM-DD-<what-broke>.md`.
  - **Loose incident docs elsewhere** (`git ls-files | grep -iE 'rca|post-?mortem|incident'`,
    e.g. `docs/rca-YYYY-MM-DD-*.md`): gather them into the incidents dir in the same PR —
    `git mv` to the dir's naming, fix every link to them (`grep -rn` the old names), move
    their index rows.
  - Index: if a `README.md` in the dir or a docs index lists incidents, add a row; don't
    create one for a first file.
- **House format** — if earlier postmortems exist, read the newest two. The house wins on
  title, header fields and language; the template's sections (impact, a section per
  problem, timeline, remedy plan) are required content either way — add any
  that the house shape lacks rather than dropping them.
- **Runbooks** — where the repo keeps operational how-tos (grep for "runbook", ops docs
  next to the infra code). The runbook fix usually belongs in the same PR.
- **Tracker** — the usual knob, for follow-ups too big for this PR.

## 1. Gather evidence

Collect before writing a word. Every timestamp and number must trace to a source:

- **The user's account** and this session's own transcript, if you worked the incident.
- **System evidence** — app/ingress logs, health-check failures, monitoring and alert
  history, cluster events, cloud provider audit/action logs, deploy and CI run history
  (`gh run list`), the git log of fixes, the provider's status page for that window.
- **Human/agent trail** — PRs, issues, asks, chat threads where people or agents noticed it
  (read-only; never post while gathering). This is where detection and escalation times
  come from. Read threads in full detail and **open every attachment** in the incident
  window: a reply's text is often a summary of its screenshots, and the evidence is in them.
- **The fixer's own conclusion** — quote what the person who restored service concluded
  ("cause not found", "it was the BIOS") before forming yours. Your doc may contradict it
  only with newer evidence, cited.

Convert all times to **UTC**. Mark anything inferred with `~` and say what it rests on.
Missing evidence for a key moment (first failure, first human aware) is itself a finding.

## 2. Establish the facts

- **Impact** — who and what was affected (users, environments, PRs, teams), start and end,
  duration in minutes — one window per affected group when they differ (a node fails at
  19:13, users notice at 20:26, service flaps until 23:21), data lost or not (and why not). Name what was *not* affected when a
  reader would wonder.
- **Separate faults** — one incident often holds several independent problems: the fault
  that started it, a recovery that failed for its own reason, an alert that misled, a
  safeguard that went down with the failing part. List each as its own problem. One
  "root cause" for the whole incident is usually wrong.
- **Impact at the user** — impact windows come from what real users and clients saw (their
  reports, client-side probes, request logs). A probe inside the failing system only bounds
  its own path: "the Service had no endpoints" is not "users were down".
- **Cause, per problem** — the fault, the mechanism that made it an outage, and why existing checks
  missed it (e.g. "node reported Ready because its kubelet reaches the API over the public
  path"). Say **proven**, **most likely** or **unknown**, and list what was ruled out and how. A trigger
  ("deploy at 12:50") is not a root cause.
- **Recovery** — what actually fixed it, and every attempt that didn't, with its cost in
  minutes.

**Unknown is a valid verdict.** A hypothesis that explains only part of the timeline is the
cause of that part: say which part, and mark the rest unknown. If a cause is unknown, say so
plainly and make capturing it next time (logs shipped off the failing host, an alert) the
first fix.

## 3. Find what went wrong

Measure three gaps, each in minutes, each from the timeline:

- **Detection** — fault start → first human aware. How was it found? Would anything have
  alerted?
- **Escalation** — first actor (human or agent) noticing → someone who could fix it acting.
  Who saw it and worked around it instead of raising it, and what rule or signal was missing?
- **Recovery** — fix work start → service restored. Dead ends, missing runbook, waits on
  permissions or credentials.

Also note what went **well** only when it's worth repeating (a runbook that worked, a backup
that held).

## 4. Turn gaps into fixes

One fix per gap that matters. Each must be a **mechanism**, not an intention: an
alert, a watchdog, a runbook entry, a guard, an agent-doc rule, an automation. "Be more
careful" and "monitor closely" are not follow-ups.

Give each a state:

- **Done in this PR** — cheap and certain (a runbook section, an agent-doc rule). Do it.
- **Tracked** — a tracker item or spec, linked from the doc.
- **Proposed** — needs someone's call; raise it as one ask per item when that someone is
  the user and the session has an asks tool, else list it as "proposed (<who decides>)".
- **Optional** — e.g. a provider support ticket; say what it would tell us.

Number them **R1, R2, …** in the order to do them (a fix already done is R0), with an owner
and a priority (high / medium / low / conditional). File the tracked items now, before
writing, so the doc carries their IDs from the start.

## 5. Write the file

`<incidents dir>/YYYY-MM-DD-<what-broke>.md`, dated by the incident's start (UTC). The slug
names the symptom and cause, not a person. Default shape:

```markdown
# YYYY-MM-DD — <what users saw>: <the faults in plain words>

**Impact:** <what was down/broken for whom>, from **HH:MM to HH:MM UTC (N min)** <one such
window per affected group when they differ>. <knock-on effects, counted>. <what was not
affected>. <data loss: none / what, and why>.

<One sentence: how many separate problems, and how they connect.>

## Problem 1 — <what broke> (<cause proven / most likely / unknown>)

<What happened and its mechanism, in a few sentences.>

| Suspect | Evidence | Verdict |
|---|---|---|
| <cause> | <what was checked, with numbers> | Ruled out / Unlikely / **Leading** / Proven |

**Long-term fix:**
- [ ] **R1** — <mechanism>
- [x] **R0** — <fix already done, who, when>

## Problem 2 — …

## Timeline (UTC)

- **HH:MM** — <event, one line; keep dead ends and waits, with their cost>

<What went well, only when worth repeating.>

## Remedy plan

In the order to do them. Status lives in the linked task; tick a box when its task is done.

- [ ] **R1** — <fix> · fixes P1 · <owner> · <priority> · <task link / proposed / optional>
- [x] **R0** — <fix> · fixes P2 · <owner> · done YYYY-MM-DD
```

Detection, escalation and recovery gaps from step 3 go in the problem they belong to (a
misleading alert is a problem of its own). The remedy plan is a list, not a table: GitHub
renders `[ ]` as plain text inside a table cell. Ticking a box when its task is done is the
one edit an incident doc expects later; otherwise it is a closed record.

Plain language; a reader outside the team should follow it. Keep it to what a future
responder needs — no narrative of the debugging session beyond the timeline.

**What never goes in:** secrets, tokens, credentials, personal data, or customer data. If
the repo is public, also no non-public detail of a client (names, infrastructure, internal
IDs) — keep the engineering, drop the address.

## 6. Verify, then ship

Before the PR: every cause line traces to a source named in the doc, and every statement in
the incident threads that contradicts the doc is listed and answered, by the doc or by newer
evidence. A fresh reviewer reads the threads and the doc side by side.


1. Branch, commit the postmortem plus any "done in this PR" fixes
   (`docs(<area>): postmortem for <what broke>`).
2. Open the PR with the repo's delivery skill (`deliver` when installed; for a docs-only
   PR, one review round is enough — a fresh reader catches facts that don't add up). The
   PR body leads with impact and the problems' causes and lists the remedy plan.
3. **Earlier reports that were wrong** — if a diagnosis or impact already sent to
   stakeholders turned out wrong, the postmortem is the corrected record: say in it what
   changed and why, and draft a short correction for the original thread that links it.
4. Report: the one-line impact, the causes per problem, the PR, the remedy plan, and the
   correction draft if any.

Never merge on your own; never post the postmortem or a correction to chat channels or
external parties unless asked — offer it as the next move.
