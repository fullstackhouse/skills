# QA in deliver (Phase 6c)

Browser QA for a repo whose agent harness gates merges on it. deliver doesn't QA anything itself: it decides whether the change needs QA, has the `om-auto-qa-pr` skill run it, and treats what comes back as proof, as a finding, or as a blocker.

## When it runs

All three must hold, else skip this phase (Phase 7 still requires evidence on a PR someone else labelled `needs-qa`):

```bash
CONFIG=.ai/agentic.config.json
jq -e '.qaGate == true and .labels.enabled == true' "$CONFIG" >/dev/null 2>&1 && echo gated
```

- **`qaGate: true`** — the repo gates merges on QA.
- **`labels.enabled: true`** — the gate keys on the `needs-qa` label, so with labels off there is nothing to gate on. It also keeps `om-auto-qa-pr`'s review-first gate from running `om-auto-review-pr`, which autofixes and pushes to a PR its own user authored.
- **`om-auto-qa-pr` is installed:** the host lists it among its skills (repo-level or user-level; repos often install it globally and keep only an override in `.ai/skills/`). With the first two true and the skill missing, still classify and label, then report `blocked: needs QA evidence — om-auto-qa-pr is not installed`. Never skip QA silently in a gated repo.

## 1. Classify the change (every run)

Decide from `git diff "$BASE_REF"...HEAD`, files and hunks. This is `om-auto-review-pr`'s QA triage without its human lane, since the owner's click is the human sign-off here.

- **Needs QA:** the diff changes what a person sees or does in the running app: a file the stack renders (component, page, template, view, stylesheet, client route: `.tsx`, `.jsx`, `.vue`, `.svelte`, `.astro`, `.erb`, `.blade.php`, `.html`, `.css`, …), user-facing strings or translations, or server code a screen reads (an API route, query or permission the UI calls). Any other runtime change needs QA too, unless tests for it ship in this PR and it changes no database schema and no API surface.
- **No QA (`skip-qa`):** every changed file is docs, tests, CI configuration, a dependency or lockfile bump, tooling with no runtime effect, or infrastructure; or the runtime-with-tests exception above.

Labels already on the PR win. `needs-qa`, `qa-approved`, `qa-failed`, or the config's `qaGateLabel` mean it needs QA: never add `skip-qa` next to them, and never remove any of them. A `skip-qa` on a PR that now needs QA is swapped for `needs-qa`.

- **Needs QA:** `gh pr edit <N> --add-label needs-qa` (and `--remove-label skip-qa` if present). If the PR carries none of the config's `labels.pipeline` labels, add `review` too: a ready om pipeline PR sits in that state, and `om-auto-qa-pr`'s review-first gate reads it as reviewed, so QA doesn't run a second review of what Phase 3 reviewed.
- **No QA:** add `skip-qa`, and when you add it, comment once: `⏭️ skip-qa: <one-line reason>` (e.g. "docs and CI config only").

## 2. Run QA

Only once Phase 6 has CI green on HEAD: QA of a head that CI fixes will replace is wasted.

**Proof first.** QA evidence is a PR comment headed `## 📸 UI QA evidence — <verdict>` with a `**Verified:** <branch> @ <short sha>` line. Count only comments whose author is the login this session runs as (`gh api user --jq .login`), which is who posts them; anyone can comment on a public PR. Read them with `gh api "repos/$SLUG/issues/<N>/comments" --paginate --jq '.[] | {user: .user.login, url: .html_url, body}'`. Of those whose sha resolves (`git rev-parse <short>^{commit}` after a fetch) and has HEAD's patch-id (`"${CLAUDE_SKILL_DIR}/scripts/patch-id.sh" origin/<baseRefName> HEAD <sha>`), the newest decides. It covers this change when its verdict is `PASS`, or when it is `FAIL` and a later comment by the same login settles every failed step (step 3). Then skip the run and name the comment. A sha that doesn't resolve is not proof.

**Otherwise run it, in a throwaway worktree.** `om-auto-qa-pr` reuses (and re-points) the linked worktree it starts in, so never start it in the caller's checkout:

```bash
QAWT=$(mktemp -d)/qa
git worktree add --detach "$QAWT" HEAD    # remove it with `git worktree remove --force "$QAWT"` on every exit
```

Pick the mode:
- **PR mode** (`om-auto-qa-pr <N>`) when the repo has a tracker descriptor (`.ai/trackers/<tracker>.md`) and the Phase 2b gate did not fire. It posts the evidence itself, and QAs the PR's deployed preview where the repo configures one.
- **Local mode** (`om-auto-qa-pr` with no PR number) otherwise. It boots the app from `$QAWT`, posts nothing, and leaves `report.md` and screenshots in its artifacts directory. Before anything goes out, scan `report.md` with Phase 2b's `$TERMS` and look at every screenshot: client data in either one stays unpublished. Then post `report.md` as the evidence comment yourself, in the format above, with the screenshots attached through the tracker descriptor's **attach-image-evidence** when it has one.

Hand the run to a subagent on the host's mid-tier model (in Claude Code: `model: "sonnet"`), so the screenshots stay out of this context:

> Work in `<$QAWT>`, a detached worktree at `<sha>`; do not run QA anywhere else. Run the `om-auto-qa-pr` skill: `om-auto-qa-pr <N>` (PR mode) or `om-auto-qa-pr` (local mode), default depth, evidence only. Do not pass `--self-qa-signoff`, `--apply-failure` or `--force`. If another run holds the PR's QA claim, stop and report it; never ask anyone. Reply with: the verdict, the head it verified, the evidence comment URL or artifacts directory, and for each failed or not-exercised step its action, expected and observed outcome and screenshot path; or the blocker it stopped on.

Those flags stay off on purpose:
- **`--self-qa-signoff`:** `qa-approved` is the owner's click, applied by [Deliver to a level](../SKILL.md#deliver-to-a-level) step 7 once evidence is on the head. A self sign-off at `ready` would approve QA before the owner has seen the change.
- **`--apply-failure`:** `qa-failed` is a hard stop only a human clears. A failure here is a finding this skill works.
- **`--force`:** never take over another run's QA claim.

## 3. Act on the result

- **`PASS` on HEAD:** proof. Next moves: `QA PASS at <sha> (<comment url>)`.
- **`FAIL`: work each failed step like a review finding.** Verify it before touching code: read the screenshot and the code path it exercised.
  - **A real defect:** fix it on the branch. The fix changes shipped behaviour, so it goes the way Phase 6 sends such a CI fix: Phase 3's invocation verbatim, the Phase 2 checks, push, Phase 6, then this phase again on the new head. The same step still failing after three fix attempts: your hypothesis is wrong; stop and ask, as Phase 6 does.
  - **A suspected flake** (timing, a selector that missed): run QA once more. The same step failing the same way twice is not a flake; verify it again.
  - **Refuted** (the step asserts something this change doesn't claim, e.g. a state it never touched): it stays refuted, however often it repeats.
  - **A judgement call** (a design question, behaviour the spec leaves open): hand it up under Open questions in the PR body.

  When no defect is left, post one comment naming the verified head and each refuted or handed-up step with its reason. That `FAIL` plus the comment is the QA evidence, and the Next moves' `Proof:` line says so (`QA FAIL at <sha>: 2 steps refuted, 1 handed up (<comment url>)`), so the owner sees it before the click that signs QA off.
- **`PARTIAL`, or a blocker:** no proof. Name it honestly in the report and in `Now:`: `blocked: needs QA evidence — <blocker>`, plus what clears it. Blockers: no preview deployed for this head (its wait timed out), the app would not boot, the PR conflicts with its base so no preview deploys, another run holds the PR's QA claim (it clears when that run ends; a dead run's lock clears when a human adds `claim-reset`). Never call a run that didn't exercise the change a pass.

## 4. The head moves after QA

QA proof is keyed on the patch-id, like every other [proof](../SKILL.md#proof). A rebase or base merge that leaves the PR's diff alone keeps it; any other new commit (a review fix, a CI fix, a QA fix) means this phase runs again before `ready`. Re-classify too: a change that was `skip-qa` may now need QA.
