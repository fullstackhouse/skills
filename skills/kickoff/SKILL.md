---
name: kickoff
description: Take an idea, a brainstorm brief, or a ticket and drive it autonomously to a ready-for-review PR — decide the plan depth yourself (spec first, or straight to code), implement with tests, then run deliver, which handles local checks, the local review-and-fix loop, the PR, and CI, stops at ready, and ends with a Next moves block (one move per level the repo deploys to). Use when asked to "kick off X", "start work on X", or turn an idea into a PR that's ready for review. Never merges.
---

# kickoff

You are running the **kickoff** skill. Goal: from an idea to a PR sitting **ready for review** — reviewed and hardened locally, findings fixed, CI green — with the human's remaining job being the review and one decision on deliver's Next moves: how far to deliver it, nothing else.

This is `deliver`'s front half's missing counterpart: `deliver` ships a branch that already exists; `kickoff` starts from nothing and stops where the merge decision begins.

## Project specifics — read these first

This skill is repo-agnostic. Gather from the consuming repo's `AGENTS.md` / `CLAUDE.md` (the `## Skill profile` section is the curated source):

- **Specs** — where feature specs live (repo directory + naming pattern, or a tracker/Notion location) and how deep they're expected to go. No knob → look for a discoverable convention (`docs/specs/`, `specs/`, `rfcs/`, `design/`); none → the plan embeds in the tracker ticket (when a Tracker is configured) or the PR description. Writing it into the ticket is **this skill's own write** in Phase 2 — `deliver` moves ticket statuses, never bodies.
- **Tracker** — used to link the ticket that spawned this work; status moves are `deliver`'s job, not yours.
- **Check commands, baseBranch** — consumed by `deliver`; you don't need to re-derive them, but the implementation must follow the same repo conventions its checks enforce. The one exception is `--base` below: when the caller names a base, this skill has to know it too, because it decides what to branch *from*.

## Arguments

One of:

- **A brainstorm or pickup brief path** — the richest input: its Resolved unknowns and Non-goals are decisions already made; don't re-litigate them. The brief is an uncommitted working file: never `git add` it or link its path from the PR — carry what the reviewer needs (decisions, assumptions, non-goals) into the spec or PR body.
- **A tracker ticket URL/ID** — read it; treat its body as the goal and its claims as claims.
- **A free-text idea** — restate the goal in one sentence before proceeding.
- **Empty** — ask what to kick off. Do not guess.

Plus one optional modifier:

- **`--base <branch>`** — build this work on top of `<branch>` instead of the repo's base branch, and target it as the PR's base. Use it to stack: `<branch>` is typically another PR that is still open, and the resulting PR shows only this step's increment. Phase 3 branches from it and Phase 5 forwards it to `deliver` — both, or the branch and the PR disagree about what this work sits on.

## Phases

### 1. Ingest & scope

Read the input and the relevant code. Write down: the goal in one sentence, the observable outcome that proves it works (define verification *before* implementing), known constraints, and open unknowns.

For each unknown: if the repo/docs/ticket can answer it, answer it there. If it's a **product decision that materially forks the work** and the input doesn't settle it, ask the user now — one batched round of questions, then proceed. Everything else: pick the reasonable default and **record the assumption** in the Phase 2 plan artifact — the spec, the ticket body, or the PR description — instead of asking. The point of this skill is that the user fed in an idea and walked away.

### 2. Depth decision — spec or straight to code?

Go **straight to code** when a reviewer wouldn't want a design to react to: the change is small and local, its shape is obvious from the input, and naming the affected areas took no real work.

**Write a spec first** when any of these hold: multiple plausible approaches with different trade-offs; new module/service/schema boundaries; naming the affected areas took actual investigation; or the brief/ticket flags design risk. Put it at the Specs location (see Project specifics) — when that location is the tracker, update the source ticket's body (or post a comment, per the repo's tracker conventions) yourself now; when it's the PR description, carry the plan into the PR body at Phase 5, its assumptions under ⚠️ Worth knowing. Keep it lean — problem, chosen approach and the alternative it beat, affected areas, verification plan, recorded assumptions. Carry the brief's Resolved unknowns in verbatim; they are answers, not suggestions.

A spec that lives in the repo gets committed on the work branch, so it ships (and gets reviewed) with the implementation.

**A screen comes before code, whichever depth you chose.** If the work changes a screen's design (a new page, panel or dialog, a new or moved menu entry, or a changed layout, flow, fields or actions) and no approved atlas already covers it, run `fsh-internal:design-atlas` (or the repo's own design step) through stage 3, the clickable atlas, and get the owner's sign-off before writing code. That sign-off is the one wait this skill makes after Phase 1; link the atlas from the spec or PR. Fixes and polish within the existing design (a bug, spacing, an icon, copy) need no atlas.

### 3. Branch

Never work on the default branch. If the current checkout is already an isolated feature branch/worktree dedicated to this task (e.g. a Conductor workspace), use it; otherwise create a fresh branch off the base branch with a conventional name.

With `--base <branch>`, that branch is what you branch from — fetch it first, and branch from the remote-tracking ref (`origin/<branch>`) rather than a local copy that may be stale. Reusing a checkout that is *not* descended from the requested base is the one case where "the current branch is already isolated" stops being good enough: the work would sit beside its parent instead of on top of it, and the PR would replay the parent's commits as if they were its own. Rebase onto the base, or branch fresh.

### 4. Implement

Work the plan: implementation plus the tests that prove the Phase 1 verification, in the repo's own idiom (match surrounding code, comment density, naming). Commit in coherent Conventional Commits as you go — not one squashed blob, not thirty fixups. Respect the input's Non-goals: no gold-plating, no scope beyond the brief.

If mid-implementation the approach turns out wrong (the plan fights the codebase, sunk steps keep needing patches), stop and re-derive rather than grinding — the `zoom-out` skill exists for exactly this.

### 5. Deliver — up to ready

Invoke the **deliver** skill — with `--base <branch>` when this run had one, so the PR targets the parent rather than the repo default. It owns everything from here: scoped local checks, the confidentiality gate, the local review-and-fix loop that hardens the branch before the first push, push, PR open with a body in the [house format](../pr-polish/references/pr-description.md) (link the source ticket; name the spec if one was written), the CI loop, browser QA where the repo gates on it, and the tracker's move to *in review* — stopping at `ready` and ending with its Next moves: one move per level the repo's workflows reach ("Deliver to dev", "Deliver to prod"). That ask replaces any merge ask of this skill's own. The owner's click on it runs `deliver --pr <N> --to <level>`, not this skill.

Do not reimplement any of that here, and never merge from this skill — not even when the diff is tiny and green. How far to deliver is the human's decision by design.

### 6. Report

Final message must include: the PR URL and its state (ready-for-review / awaiting-CI / blocked, per deliver's report), deliver's Next moves and the levels they offer, where the spec or plan lives, **every assumption made in the user's absence**, and anything deliberately left out (non-goals honored, follow-ups worth filing).

## Hard rules

1. **Never merge.** Ready-for-review, with deliver's Next moves listed, is this skill's terminal state; ignoring that turns kickoff into an unattended `deliver`.
2. **Never work on or push to the default branch.**
3. **Ask once, early, only for forking product decisions.** Everything else is a recorded assumption. An unanswerable blocking question mid-flight → park cleanly: commit, push, report what's blocked and why.
4. **Don't silently expand scope** beyond the brief/ticket; new ideas discovered en route become follow-up notes in the report, not extra diff.
5. **All publishing goes through `deliver`** — which enforces the client-confidentiality gate. Don't push or open PRs by hand around it.
6. **A brief's Resolved unknowns are decisions.** Re-opening them without new evidence wastes the conversation that produced them.
