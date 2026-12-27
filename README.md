# fullstackhouse/skills

Full Stack House's collection of Claude Code skills — the agent workflow we actually use to
ship: deliver PRs, hunt bugs and flaky tests, explain changes, report status, polish UI, and
read what a counterparty changed in a contract.

## Skills

| Skill | Purpose |
|-------|---------|
| [`explain`](./skills/explain/SKILL.md) | Explain anything in one read — a change, a decision ask, a spec, a bug, a term, a system, or what a workspace has done. Always opens with a short plain-words answer: a person, one analogy, one before/after diagram, options as consequences (status quo last), one recommendation, and for a code change how it's built; the full detail on request or in `EXPLAIN.md`. Read-only on the code. |
| [`om-test-drive`](./skills/om-test-drive/SKILL.md) | `explain`'s hands-on counterpart, for Open Mercato: boot the change on a throwaway instance (`mercato test:ephemeral`) → prove login with a real HTTP round-trip → seed the data that makes it visible through the app's own API → hand back a click route with a live URL and credentials. Carries the bootstrap ordering and the production-mode config traps that make a first boot fail. No browser, so it proves routing and data, not rendering — and says so. Posts nothing. |
| [`brainstorm`](./skills/brainstorm/SKILL.md) | Divergent conversation before any artifact exists: question the idea, weigh alternatives incl. building nothing, reality-check the tracker, survive a fresh-context challenger — then converge on one routed next step (drop it / park as ticket / `kickoff` / `bug-hunt`) with a handoff brief. Read-only until the routing is confirmed. |
| [`kickoff`](./skills/kickoff/SKILL.md) | Idea / brainstorm brief / ticket → ready-for-review PR: decides plan depth itself (spec in the repo's spec location, or straight to code), implements with tests, then runs `deliver` for checks, the local review loop, the PR, and CI, ending at ready with its Next moves. Never merges. |
| [`overnight`](./skills/overnight/SKILL.md) | A backlog → a stack of ready-for-review PRs, one per item: classify each item's *decision state*, order them into a dependency graph, batch every open question across every item into one interactive round, have the owner confirm a plain-words summary of the whole, then run unattended — each item through `kickoff --base <parent branch>`. A failed item stops its descendants only. `--track <goal>` scouts a goal whose questions only appear during the work, builds what needs no answer, and ends in one morning packet of root decisions plus one Next moves block for the train, carried out by `deliver --pr <N> --to <level>` (`deliver --land` for a stack). Never merges. |
| [`walkthrough`](./skills/walkthrough/SKILL.md) | Go through any body of work with its owner one part at a time: a stack of PRs, a spec, mockups, a plan, a batch of findings. The whole picture and the shared approach first, then per part (something the owner would notice, not a PR) one short briefing and one open ask: accept, change, drop, park. An answer that changes the design stops the walk and brings a rewritten plan. Any other answer brings the next part at once; the answers are carried out together at the end, by the skill that owns that kind of work. `decide` empties a queue of questions; this goes through work that already exists. |
| [`pickup`](./skills/pickup/SKILL.md) | One ticket → a ready-for-review PR, or an honest *don't*: `ticket-refresh` first, then verify the premise **measured, not read** (is the problem still there, is the named cause the cause, what does doing nothing cost), survive a fresh-context challenger, reach one verdict (do / re-scope / abandon / already-done), write a plan brief with its open questions, batch them into one interactive round, get an explicit go — then `kickoff` → `deliver`, ending at ready with its Next moves. `--unattended` records assumptions instead of asking and stops on anything that forks the product. Never merges. |
| [`deliver`](./skills/deliver/SKILL.md) | Front-load CI locally, get the change **reviewed and fixed before the first push** via [`review-loop`](./skills/review-loop/SKILL.md), open/update a PR whose body records what that review found and what it handed back, work the CI loop, QA a user-visible change in a real browser through the repo's `om-auto-qa-pr` where its harness gates on QA (`qaGate: true`, labels on; it labels `needs-qa` / `skip-qa`, fixes a failed QA step like a review finding, and re-runs QA when the PR's patch-id changes), fix the minor findings the change creates or opens to more people in one batch, and stop at `ready` with a Next moves block: one move per level the repo's own workflows reach (read from `.github/workflows` triggers, else its `AGENTS.md`/README, else `merged`), capped by the clicker's GitHub permission. `--pr <N> --to <level>` carries out a click: resumable, it skips every step whose proof (this session, GitHub, review-loop's state) still matches the PR's patch-id, stops on `do-not-merge` / `blocked` / `qa-failed`, others' requested changes and open human threads, applies `qa-approved` when QA evidence is on the head, merges and promotes. Label names come from the repo's `labels.roles` in `.ai/agentic.config.json` when it has one (a `null` role is never set or gated on; a label the repo lacks is skipped with a note). Where the repo runs a merge queue (a `labels.roles.enqueue` label, a Mergify config with queue rules, or a GitHub `merge_queue` ruleset) it enqueues instead — the label or command the config names, never `--admin` — and waits for the queue to merge, reporting why if it dequeues. A bot review on the PR is opt-in (`--bot-review`, or a `reviewer` profile knob), not the default path — a reviewer behind a ten-minute round-trip is evidence, not a first pass. `--base <branch>` targets a parent branch instead of the repo default, so a stacked PR shows only its own increment; a stack reviewed together lands as one PR (`--land <a>,<b>,…`, the first move on every member: one CI run and one queue batch instead of one per member); `--review-rounds N` (0–10, default 3) caps the local loop, and `0` skips it and stops at ready-for-review. The click approves the change, not the commit: a later head whose own diff is unchanged (a rebase or base merge; docs/spec hunks may differ, agent instructions may not) stays approved, and so does an update after approval — a base update (a merge of the base, a rebase onto it or a merged parent, conflict resolution included) or a review, CI or QA fix, of any size — once re-proven (checks and a converged review, before a base update is pushed; CI and QA where gated; the merge queue or auto-merge is disarmed before every push; step 8 enqueues or merges only after that re-proof), with an FYI comment naming what it changed; a change to the PR's own scope or to a recorded decision (the approving ask, the PR's Open questions), or a commit that is neither a base update nor a fix on record, re-asks; for a stacked child (`--parent`), it rebases onto the merged parent's base, proving the patch identical or treating it as a base update. `--merge-only --pr <N> --expect-head <sha>` is a deprecated alias for one release. |
| [`upstream-pr`](./skills/upstream-pr/SKILL.md) | Open/update a cross-repository (fork) PR: resolve the fork/upstream/base/permission triangle explicitly, push to the fork, target the upstream's real base branch, close a now-duplicate fork PR as superseded, degrade to a single comment when you lack write access. Never merges. |
| [`patch`](./skills/patch/SKILL.md) | `upstream-pr`'s other half — carry a dependency's unreleased change here as a local patch, and record it in one index that says what behaviour it changes, where it came from, and the condition under which it may be deleted. Two refusals come before step 1: a fix carried by *any* channel the project publishes (stable, prerelease, per-merge) is a version bump, not a patch; and a hand-rolled runtime workaround — wrapping the dependency's function, re-registering what it got wrong, matching its error text — is never the alternative, because it has no deletion condition, covers only the symptom someone saw, and can report success with a broken guard still off. Patches whatever artifacts the app actually loads (a dependency shipping sources *and* build output needs both), takes only the hunks this repo calls, proves the patch by removing it, and checks the files aren't swallowed by a gitignore. `--audit` reads the index back at bump time and says per row: drop, re-port, or read the drop-when cell. |
| [`pr-polish`](./skills/pr-polish/SKILL.md) | Rewrite a PR's title/description so they match the branch as it stands and follow the [house format](./skills/pr-polish/references/pr-description.md): emoji sections, general to specific, whose headings state this PR's actual problem, fix and impact. Verifies every claim (incl. referenced PRs' current state) before writing. Metadata-only. |
| [`ticket-refresh`](./skills/ticket-refresh/SKILL.md) | `pr-polish` for a tracker ticket: re-verify its body against reality — resolve every linked PR/issue (following supersessions), check whether an "upstream" fix already ships in the installed version, and rewrite claims the world has overtaken, then post one comment so watchers learn what changed. Body + comment only; never touches Status/Assignee. |
| [`ticket-polish`](./skills/ticket-polish/SKILL.md) | `ticket-refresh`'s complement: refresh makes a body true, polish makes it legible. Picks the body shape the ticket's situation calls for — problem-first when nothing else records the problem, hub when a live spec or parent ticket carries it — then restructures into the house section grammar (`🎯` `🔧` `🔍` `⚠️` `✅`, emoji and order fixed, heading words written for this ticket, empty sections dropped): one canonical enumeration instead of parallel numbering, open work leads, history compressed to its surviving reasoning, a checkable DoD of only the remaining work, title re-trued. Two invariants it will add rather than only subtract: a problem statement and a DoD. Form only, facts unchanged — it runs `ticket-refresh` itself when the body's facts have gone stale, so a neglected ticket needs one invocation, not two. |
| [`spec-polish`](./skills/spec-polish/SKILL.md) | `ticket-polish` for a spec or design doc: a first screen a newcomer can stop after, the decision the doc asks of its reader up front, the argument before the evidence, catalogues and traceability ids moved to appendices, mandated sections kept but in reader order. Form only, facts unchanged — spot-checks the spec's evidence against the code first and refuses to polish stale claims. |
| [`docs-audit`](./skills/docs-audit/SKILL.md) | Audit a repo's documentation and agent instructions against the house conventions, then fix the mechanical and propose the rest: instruction-budget overflow (the rules an agent never receives), `AGENTS.md`/`CLAUDE.md` drift, commands that no longer resolve, dead links, unindexed docs, spec-convention breaks, state docs narrating their own history. Ships a CI gate so the rules hold without re-running it. `--audit-only` writes nothing. |
| [`blacksmith`](./skills/blacksmith/SKILL.md) | Move a repo's GitHub Actions compute to Blacksmith runners: inventory every job, migrate what builds/runs/tests the app at the same vCPU (image builds get the sticky-disk Docker actions, a size-capped cache and a Dockerfile audit for cache killers; fused build + deploy jobs are split in place), leave glue, deploy, self-hosted and credential-bound jobs on GitHub, capture a per-step timing baseline, hand off to `deliver --no-merge` with the decision table in the PR, and — where the runs that happen anyway can't settle it — measure real rebuilds on that PR before it merges. `--audit-only` writes nothing. |
| [`review-queue`](./skills/review-queue/SKILL.md) | Triage every PR awaiting your review: classify the queue, fan out one read-only reviewer subagent per PR, merge into a linked triage table (verdicts, draft comments, cross-PR conflicts). Posts nothing without explicit per-action approval. |
| [`review-loop`](./skills/review-loop/SKILL.md) | Get a change reviewed and fixed until it comes back clean, from a swappable source: **fresh subagent contexts** each round (the default — no fix rationale, no round number, nothing that tells a reviewer it is meant to find nothing), a PR review bot, or a human. One loop around all three: dedupe against every finding ever raised (the refuted included, or they return forever), refute-by-default before spending a code change, fix, repeat until N *consecutive* rounds turn up nothing blocking and the gate passes. Only round 1 fans out (three lanes on the whole diff); a later round runs only after a blocker/major fix, with one reviewer on the fix commits. Minors are handed to the author, never fixed in-loop; prose-only diffs cap at two rounds. Rubric is `om-code-review` where installed, else the built-in `code-review`. Reports the findings-per-round curve, hands judgement calls back instead of deciding them, writes a `state.json` a caller can merge on, and says what N quiet rounds do and don't prove. The local source publishes nothing at all; the PR-attached ones push only what the reviewer must re-read. Never merges. |
| [`bug-hunt`](./skills/bug-hunt/SKILL.md) | Reproduce → diagnose → failing-test → fix a reported bug at the narrowest correct layer. Forbids speculative fixes; files a tracker task on give-up. |
| [`flake-hunt`](./skills/flake-hunt/SKILL.md) | Root-cause and fix a flaky Playwright e2e test. Forbids timeouts/retries/skip; files a tracker task on give-up. |
| [`project-status`](./skills/project-status/SKILL.md) | Draft a project status update for the project's Slack channel: gather Linear/Notion + GitHub activity since the last status, reconcile the roadmap with reality, draft progress / blockers / what's next. Never posts without approval. |
| [`design-polish`](./skills/design-polish/SKILL.md) | Audit and improve a web app/prototype's visual design and UX (Refactoring UI + UX heuristics): screenshot via Playwright → prioritized audit → targeted fixes reusing design tokens → re-screenshot to verify. |
| [`design-explore`](./skills/design-explore/SKILL.md) | Divergent counterpart to `design-polish`: build ~3 structurally different working alternatives of a screen with the existing design system, screenshot them side by side, present trade-offs + a recommendation, and let the user pick. |
| [`docx-diff`](./skills/docx-diff/SKILL.md) | Reconstruct a redline between two `.docx` versions when the counterparty edited without tracked changes: pandoc → sentence-level unified diff → a classification of which changes are material and who they favour. Needs `pandoc`. |
| [`video-brief`](./skills/video-brief/SKILL.md) | A talk, webinar, panel or call recording → a brief that replaces watching it. Transcribes locally with Whisper when the source has no real subtitles (a 98-minute webinar in 1–4 minutes on Apple Silicon, audio never leaves the machine), un-rolls scrolling auto-captions into prose, then writes notes organized by the *argument* rather than the clock — with a timestamp on every claim, the sales pitch pulled into its own section, and every machine-heard proper noun marked unverified. Needs `yt-dlp` + `ffmpeg`. |
| [`bro`](./skills/bro/SKILL.md) | Restate the last message in plain human language — no jargon, one human talking to another. Manual-invoke only. |
| [`grill-me`](./skills/grill-me/SKILL.md) | Interrogate a plan you already have, in rounds: map it as a design tree, ask every question whose prerequisites are settled at once (numbered, each with a recommended answer), look facts up via subagents instead of asking, stop only when no branch is left assumed. `brainstorm` asks *whether*; this asks *how*. Adapted from [mattpocock/skills](https://github.com/mattpocock/skills) (MIT). |
| [`handoff`](./skills/handoff/SKILL.md) | Compact the conversation into a handoff doc for a fresh session — goal, state, decisions and dead ends, open questions, suggested skills — referencing existing artifacts instead of copying them, secrets redacted. Writes to `.context/handoffs/` (else the OS temp dir). Manual-invoke only. Adapted from [mattpocock/skills](https://github.com/mattpocock/skills) (MIT). |
| [`decide`](./skills/decide/SKILL.md) | Empty the queue of decisions a session left open, one at a time: harvest what is actually open (incl. changes an agent made on the user's behalf and never got ratified) and subtract what's already answered, show the whole map ordered by dependency then cost of delay, then brief **one** decision per turn — stake first, the load-bearing fact measured rather than asked, 1-2 options-in-kind plus the status quo as the last lettered option (priced like the rest), one recommendation — and stop for the answer. Records each answer where the project keeps decisions before advancing. `grill-me` interrogates a plan the user brought; this empties a queue the work produced. |
| [`learn`](./skills/learn/SKILL.md) | Handle "don't you remember this?": verify the user's claim against the system and the written record (they can misremember too), fix the reply or step it spoiled, classify why the fact didn't reach you (never written, written but not loaded, loaded but lost, or produced by a procedure), and ship the fact or its route to the first home that reaches the next agent: a default or check, the causing skill, the repo's agent docs (facts about a tool live in its repo, even when they concern the user's machine), the user's global instructions only for rules that hold in nearly every repo, and memory last, since it stays on one machine. |
| [`zoom-out`](./skills/zoom-out/SKILL.md) | Break mid-task tunnel vision: restate the goal from the original request, mark sunk work ignorable, measure the decision space, get a fresh-context second opinion (subagent that never sees the current approach), present 2–3 options-in-kind + a recommendation. Analysis only until the user picks. |
| [`prior-art`](./skills/prior-art/SKILL.md) | "How do other big players do this?" — answered in a checkable form: sharpen into a decision, look inside our own repo first, name the one axis that decides transferability, sweep by source class on a budget (dissent first), **open every source the verdict rests on yourself**, grade on strength × who-checked-it — including what closed vendors like SAP or Palantir are *known* to do, admitted as `consensus` when it would be corrected by anyone who runs the thing daily — and split the output into a paste-ready verdict + a separate evidence file. Read-only. |
| [`prior-issue`](./skills/prior-issue/SKILL.md) | "Is there an issue/PR about this?" — pin the subject and whose code it is, then search the owning tracker: upstream GitHub issues + PRs by default for a library or tool, the repo's **Tracker** knob (Linear / Notion / Jira / GitHub) plus code-host PRs for our own project. Exact-string and plain-wording queries, closed and merged included; reads the hits instead of trusting titles, follows duplicate/superseded trails, and checks whether a merged fix is released and installed. One line per hit with its real state, or the exact queries on a negative. Read-only. |
| [`radar`](./skills/radar/SKILL.md) | One artifact from outside — a post, a launch, a thread, a link with no question attached — turned into a verdict on whether anything **here** should change: open it for real (never summarize what you couldn't fetch), quote the load-bearing claims, then reconstruct *this* context's shape from its own docs and name the assumption the advice needs. "The artifact is correct" and "it applies here" are different findings, and only the second is being asked for. Lands on one of six verdicts — default `Nothing`, and every non-acting verdict names the fact that would reopen it — plus at most one routed next step, and a note that ships regardless of the verdict: verdict on the first screen, then what the artifact actually says — every worked example, not just the conclusion. Recordings are transcribed locally via `video-brief`. Works for a company, a client's repo, or a personal decision. Read-only until confirmed. |
| [`postmortem`](./skills/postmortem/SKILL.md) | Blameless postmortem for an incident that just ended, built from evidence: impact in exact minutes measured at the user, each separate fault as its own problem with a cause marked proven, most likely or unknown, a UTC timeline that keeps the dead ends, and long-term fixes that are mechanisms (alert, runbook, guard, agent rule) as checklists, gathered in an ordered remedy plan with owners and task links. Files it in the repo's incidents dir (default `docs/incidents/`, gathering any loose RCA docs into it) and opens the PR; never merges. |
| [`document`](./skills/document/SKILL.md) | Turn what a session produced into records its next reader will find, instead of chat that gets rediscovered: harvest the facts, decisions with their reasons, dead ends, and setup and operations knowledge, drop what is already recorded (open PRs included), then route **each item** to the first home that fits — `postmortem` for an ended incident, `radar` for an outside artifact weighed but not acted on, `learn` for a correction, a recurring-problem skill such as `systematize` when installed, the existing spec's outcome (or a new spec or decision record) for a decision, research or a plan that changed course, the owning package's README or runbook for how something is set up, and memory last. Adds no document type of its own and says so when nothing is worth keeping. Can also harvest another session's transcript without touching that session's work. Writes from fresh worktrees off the PR base, one PR per repo for what it writes itself (each delegated item ships its own); never merges. When not invoked, offers itself in one line rather than running. |
| [`feedback-triage`](./skills/feedback-triage/SKILL.md) | A batch of client or stakeholder remarks — a thread or several, an email, meeting notes — mapped onto the tracker and the code, remark by remark: read the source yourself (never the paraphrase; "still" means an earlier ask went unanswered), split into atomic remarks, then check each against the tracker (structured **and** semantic search), the code on the default branch, the specs, the deployed revision, and **whether existing data was rewritten after the fix**. Exactly one verdict each — works already / works but needs a data step / has a ticket / add to a ticket / new ticket / needs a decision — clustered by root cause, reported as a short table plus *exists* / *missing* / *needs a data step*. Tracker changes only after approval; a reply draft in the client's language that admits no bug that isn't one. `--sweep` re-reads a channel and flags every uncovered remark. Never posts. |
| [`signed-in-browser`](./skills/signed-in-browser/SKILL.md) | A step on a website the user is signed into (admin console, billing dashboard, vendor order page) with no CLI/API: drive the user's real Chrome with a one-shot `claude --chrome -p` (fast), falling back to a Codex agent through Paseo, read the result back, and bring the user in only at stop points — consent, secrets, payments, deletes, logins. Falls back to an ask with exact steps only when neither can connect. |
| [`desktop-handoff`](./skills/desktop-handoff/SKILL.md) | Get one GUI-only step done when the running session has no desktop (Conductor, `-p`, cloud, headless browser): write a `TASK.md` into a temp dir, print one command for the user to start a GUI-capable session **by hand** — that's the approval gate — then take the result back over whichever channel fits: a `RESULT.md` file, the user relaying it, a runtime channel when one already works, or nothing at all when the outcome is something you can just verify yourself. Runtime-agnostic (no IPC/tmux/MCP), so any agent that reads and writes files can be the hand, on any OS. Carries the computer-use gotchas: macOS-only in the CLI, Pro/Max, gated off non-interactive mode, `/mcp` enablement persists per *project path*. |
| [`claude-desktop-handoff`](./skills/claude-desktop-handoff/SKILL.md) | Two-way sibling of `desktop-handoff` for when Claude Desktop runs on the *same machine*: the shared temp directory makes files a real bidirectional channel, so Desktop writes `ASK.md` mid-task and gets `REPLY.md` back without the user relaying, and this session continues autonomously once `RESULT.md` lands. Leans on the two things sameness buys — Desktop drives the user's **already logged-in** Chrome (sessions, password manager, passkeys, no login to engineer), and the shared clipboard carries a secret through **neither** transcript. Knows why a browser agent cannot copy a secret "without looking", and treats vendor re-auth walls as stop conditions. |

`explain`, `brainstorm`, `kickoff`, `overnight`, `pickup`, `deliver`, `upstream-pr`, `pr-polish`, `ticket-refresh`, `ticket-polish`, `spec-polish`, `docs-audit`, `blacksmith`, `patch`, `review-queue`, `review-loop`, `bug-hunt`, `flake-hunt`, `project-status`, `design-polish`, `design-explore`, `prior-art`, `radar`, `postmortem`, `document`, `decide`, `walkthrough`, and `feedback-triage` are **repo-agnostic** — they derive
project-specific commands, paths, and policy at runtime (see [Skill profile](#skill-profile)
below). A repo with its own sharper, hardcoded variant can keep it in its `.claude/skills/`
alongside these (plugin skills are namespaced, so they don't collide — see Install).

## Install

### Local (personal scope) — for use right now on your machine

Symlink the skills you want into `~/.claude/skills/`:

```bash
mkdir -p ~/.claude/skills
ln -sfn ~/src/fullstackhouse/skills/skills/bug-hunt ~/.claude/skills/bug-hunt
```

They become invocable as `/<skill-name>` (e.g. `/bug-hunt`) in any session.

### Team (marketplace) — for distribution

This repo is both a Claude Code plugin (`.claude-plugin/plugin.json`) and a
single-plugin marketplace (`.claude-plugin/marketplace.json`).

The marketplace is named `fullstackhouse-skills`; the plugin inside it is named
**`fsh`** (so its skills invoke as `/fsh:<skill-name>`, e.g. `/fsh:bug-hunt`).

**Per-user (all repos on a machine):**

```
/plugin marketplace add fullstackhouse/skills
/plugin install fsh
```

Skills then resolve as `/fsh:<skill-name>` everywhere, pinned to a commit SHA.

Claude Code auto-updates only its official marketplace by default, so new
versions arrive only when you update by hand:

```
claude plugin marketplace update fullstackhouse-skills
claude plugin update fsh@fullstackhouse-skills
```

Optional: to get them at startup instead, open `/plugin` → Marketplaces, select
`fullstackhouse-skills` and choose Enable auto-update.

**Per-repo (zero-touch for everyone who opens a given repo):** commit this to
the consuming repo's `.claude/settings.json`:

```jsonc
{
  "extraKnownMarketplaces": {
    "fullstackhouse-skills": {
      "source": { "source": "git", "url": "https://github.com/fullstackhouse/skills.git" }
    }
  },
  "enabledPlugins": { "fsh@fullstackhouse-skills": true }
}
```

Optional: add `"autoUpdate": true` next to `source` (the same switch as Enable
auto-update in `/plugin`) to update the marketplace at startup. Committed here,
it turns auto-update on for everyone who opens the repo.

**Plugin skills are namespaced** (`/fsh:<name>`), so they never collide with a
consuming repo's own `.claude/skills/<name>` (which keeps the bare `/<name>`).
A repo can therefore keep a sharper, hardcoded variant locally *and* get the
generic one from the plugin. The only thing to watch is intentional divergence
between the two copies — that's expected, not a bug.

## Skill profile

The repo-agnostic skills (`deliver`, `review-loop`, `upstream-pr`, `bug-hunt`, `flake-hunt`;
`explain` to a lesser extent) derive most specifics at runtime from the consuming repo's `AGENTS.md` /
`CLAUDE.md` / `package.json` scripts. For knobs that aren't derivable from docs, add a
**`## Skill profile`** section to the consuming repo's root `AGENTS.md`. Recognized knobs:

- **Packages → check commands** — how to lint / typecheck / test / run codegen per workspace.
- **Single e2e spec command** + Playwright project root and any worker constraints
  (e.g. local must run `workers=1`).
- **Tracker** — where `bug-hunt` / `flake-hunt` file a give-up task: a Notion database
  (URL + data-source/collection id), a Linear project, or GitHub issues, plus default
  status / priority / tags. Name the **status vocabulary** too — which states mean *in
  progress*, *in review*, *done* — and `deliver` moves the PR's task along with the PR.
  Without it `deliver` reports the task's state instead of guessing at state names.
  `ticket-refresh` and `ticket-polish` read the same knob to find and rewrite a ticket's
  body, and to post the comment recording the rewrite — but never move its status. Say if the tracker's
  comments are unusable (no API, or nobody reads them); the skill skips the comment
  rather than folding the narration back into the body.
- **Specs** — where feature specs and design docs live: a repo directory + naming pattern
  (e.g. `docs/specs/YYYY-MM-DD-slug.md`) or a tracker/Notion location, plus how deep a spec
  is expected to go. `kickoff` writes its spec there when the work warrants one, and
  `spec-polish`
  reads the same knob to find the specs on a branch and the sections the repo mandates; `docs-audit` uses it to locate the spec directory it grades for template, index and naming. `document` writes decisions and plan outcomes there. Without the
  knob or a discoverable convention, `kickoff` writes the plan into the tracker ticket
  itself (when a Tracker is configured) or the PR description. Handoff briefs from `brainstorm`
  and `pickup` are not specs and are never committed: they live in `.context/briefs/` (otherwise
  the skill asks for a gitignored location); the ticket, spec and PR body are their durable copies.
- **radar** — where `radar` files its notes on artifacts that arrive from outside (a posts
  directory + its index `README.md`). Default `docs/radar/` when the repo has a `docs/`, else
  `.context/radar/`, else the skill asks. Worth setting alongside a line about **who the
  decisions are for** — the shape the skill weighs external advice against (team size, how the
  work gets done, how money is earned); it reads the repo's agent and company docs for this, and
  a context with no such docs has to be told.
- **incidents** — where `postmortem` files incident write-ups. Default: an existing
  `docs/incidents/`, `incidents/` or `postmortems/`, else `docs/incidents/`; loose incident docs
  elsewhere (e.g. `docs/rca-*.md`) are gathered into it in the same PR.
- **PR review bot** login — `reviewer`, e.g. `copilot-pull-request-reviewer`. Set it only if
  you want a bot review attached to the PR *in addition to* the local `review-loop` pass that
  `deliver` always runs; its presence is what switches that phase on. Must be the login, never
  an alias like `@copilot`, which requests fine and then matches no review.
- **Human reviewers** — `reviewers`, offered in order as `Request review` moves on a PR that
  needs an approval, and requested when a Deliver click meets a missing approval the clicker
  can't bypass. Unset, candidates are derived from who reviews the repo's merged PRs.
- **Review bypass** — not a profile knob: `reviewBypassAuthors` in the repo's
  `.ai/agentic.config.json` lists the GitHub logins whose PRs merge without a peer's approval.
  `deliver` offers no review moves for their PRs and merges them through the repo's merge path
  (its queue, else an admin's click). Unset or empty: everyone's PR needs a review.
- **Delivery levels** — not a knob: `deliver` reads them from the repo's workflows (else its
  `AGENTS.md`/README, else `merged`), and the owner's Deliver click is the only merge
  authorization. A leftover `ownerCanSelfMerge` key is ignored.
- **QA gate** — not a knob either: `deliver` browser-QAs a user-visible change through
  `om-auto-qa-pr` when the repo's `.ai/agentic.config.json` has `qaGate: true` and labels enabled.
- **Review landmines** (`review-queue`) — standing repo-specific checks every PR reviewer
  agent must apply (perf-sensitive paths, known CI false-fails, encryption/tenancy rules),
  plus the scratch dir for triage reports (default `.context/pr-review/` when present).
- **forkRemote** — the remote `upstream-pr` pushes to when contributing from a fork
  (default: auto-detected from the branch's remote / `@{push}` / remote classification).
- **baseBranch** — the PR base when it differs from the GitHub default branch
  (default: auto-detected — repo agent config → this profile → CONTRIBUTING/PR template →
  default branch). This is the repo's standing default; for a single run, `deliver --base
  <branch>` and `kickoff --base <branch>` override it, which is how a stacked PR targets
  its parent instead of the base branch.
- **Dev-server / port convention** (e.g. a Conductor worktree port rule) for repro/local runs.
- **Throwaway instance** (`om-test-drive`) — how to stand up a disposable app + database, and
  how to talk to it. Four fields: the **boot command**; where it **records its base URL**; the
  **credentials** it guarantees; and the **auth contract** — login route, method, payload shape,
  and whether it returns a bearer token or sets a session cookie. That last field is not
  optional on a non-Mercato repo: the skill's verification and seeding phases are written around
  Open Mercato's `POST /api/auth/login` → `{token}`, so without it the skill boots and then
  stops rather than guessing at a login route. Open Mercato repos need no entry at all
  (`yarn test:integration:ephemeral:start` → `.ai/qa/ephemeral-env.json` → `admin@acme.com` /
  `secret`). If the only available environment is long-lived or shared, say so here —
  `om-test-drive` then refuses to seed it and drives read-only, rather than asking for
  permission it shouldn't act on.
- **Status reporting** (`project-status`) — Slack status channel, tracker (Linear team/project
  IDs and/or Notion database), roadmap source (Linear projects/cycles or a Notion page),
  and audience (e.g. non-technical business owner).
- **Client feedback** (`feedback-triage`) — reuses **Tracker**, **Status channel** and
  **Audience** above, plus three of its own:
  - **Feedback channel** — where client remarks arrive (default: the status channel).
  - **Client language** — the language of reply drafts (default: the language of the remark).
  - **Data repair step** — what "rewrite existing data" means here (re-sync, backfill,
    reindex) and how to start it. Unset → derived from the repo's agent docs, else the skill
    asks.

Repo slug and default branch are derived from `git` / `gh`, not the profile. If a needed
knob is missing, the skills fall back to asking you.

## The house PR format in other repos

Repos keep a hand-kept copy of [`skills/pr-polish/references/pr-description.md`](./skills/pr-polish/references/pr-description.md)
with a `Source: fullstackhouse/skills skills/pr-polish/references/pr-description.md (vN)` line.
When this doc changes, bump its version and update the copies.

## Releasing (bump the version — this is not optional)

**Any PR that adds, removes, renames, or changes a skill MUST bump `version` in
[`.claude-plugin/plugin.json`](./.claude-plugin/plugin.json) in the same PR.**

Why it matters — the failure mode this repo already hit: Claude Code decides
whether an installed plugin is up to date by comparing the **version string**,
not the git SHA. `autoUpdate` on the marketplace refreshes the *listing*, but an
existing install of `fsh@0.1.0` stays frozen at `0.1.0` until the version
changes. Three skills (`design-explore`, `design-polish`, `project-status`) were
merged without a bump, so everyone who installed earlier silently never received
them — the skills were on `main` but invisible to consumers.

Rules:

- Bump per [SemVer](https://semver.org/): **patch** for wording/fix-only edits to
  an existing skill, **minor** for a new skill or a new capability, **major** for
  a breaking change to a skill's contract or the profile knobs.
- One bump per PR is enough — don't bump per-commit.
- CI enforces this: [`.github/workflows/version-check.yml`](./.github/workflows/version-check.yml)
  fails a PR that touches `skills/**` or `.claude-plugin/**` without raising the
  version above the base branch's.

After a version bump lands on `main`, consumers pick it up on their next
marketplace refresh: at startup if they turned auto-update on (see
[Install](#install)), otherwise when they update by hand. To force it
immediately:

```
/plugin marketplace update fullstackhouse-skills
/plugin uninstall fsh@fullstackhouse-skills
/plugin install fsh@fullstackhouse-skills
```

(New/updated skills take effect in the *next* session, not mid-session.)

## Client confidentiality

Anything a skill publishes outside FSH — a PR to a repo we don't own, a public repo's diff
and commit messages, a status posted in one client's Slack channel — must carry **no
non-public detail of any FSH client**: names, staff, repo names, local paths, internal
spec/ticket IDs, name-carrying identifiers (module or env-var prefixes, service names),
infrastructure, or their data. The only exception is a detail already public in the client's
own material, verified rather than assumed.

The trap is provenance. Crediting where a pattern was proven ("upstreams client X's
field-proven module") reads as generous engineering and leaks a client name into a permanent
public record; the fix is to keep the engineering claim and drop the address ("upstreams a
pattern already running in production downstream"). This has happened once, in a public
upstream PR — hence the gates.

Enforcement lives in the skills that publish: `upstream-pr` (Phase 2 guardrail + Phase 5 body
re-scan + hard rule), `deliver` (Phase 2b, gated on repo visibility/owner + hard rule),
`pr-polish` (verification step, incl. leaks inherited from the old body), `project-status`
(one client per status), `feedback-triage` (one client per reply draft), `review-loop` (hard
rule 11, on every thread reply its PR-attached sources post). Each carries its own copy so a single-skill symlink install still
enforces it — keep them in sync when editing one.

## Conventions

- Skills are agent-facing procedures: concise, imperative, with exact commands and
  explicit decision points. Distill — don't paste docs verbatim.
- Bundled `scripts/` are POSIX `sh`/`bash`, idempotent, and safe to re-run.
- Bundled `templates/` use `{{PLACEHOLDER}}` tokens the skill substitutes.
- **Bump `plugin.json` `version` in the same PR as any skill change** (see
  [Releasing](#releasing-bump-the-version--this-is-not-optional)) — CI enforces it.
- **A skill that publishes anything outside FSH carries the confidentiality gate** (see
  [Client confidentiality](#client-confidentiality)).

The same rules, in the form an agent reads before editing: [`AGENTS.md`](./AGENTS.md)
(`CLAUDE.md` imports it).
