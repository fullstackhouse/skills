# QA in deliver (Phase 6c)

Browser QA for a repo whose agent harness gates merges on it. deliver doesn't QA anything itself: it decides whether the change needs QA, has the repo's own `om-auto-qa-pr` skill run it, and treats what comes back as proof, as a finding, or as a blocker.

## When it runs

Both must hold, else skip this phase (Phase 7 still requires evidence on a PR someone else labelled `needs-qa`):

```bash
CONFIG=.ai/agentic.config.json
jq -e '.qaGate == true' "$CONFIG" >/dev/null 2>&1                      # the repo gates on QA
ls .claude/skills/om-auto-qa-pr/SKILL.md .agents/skills/om-auto-qa-pr/SKILL.md \
   .codex/skills/om-auto-qa-pr/SKILL.md 2>/dev/null | head -1           # the repo installs the QA skill
LABELS=$(jq -r '.labels.enabled // false' "$CONFIG")
```

`.ai/skills/om-auto-qa-pr/` alone is a repo-local override of the skill, not an install of it.

## 1. Classify the change (every run)

Decide from `git diff "$BASE_REF"...HEAD`, files and hunks. This is `om-auto-review-pr`'s QA triage without its human lane: the owner's click is the human sign-off here.

- **Needs QA:** the diff changes what a person sees or does in the running app: a file the stack renders (component, page, template, view, stylesheet, client route: `.tsx`, `.jsx`, `.vue`, `.svelte`, `.astro`, `.erb`, `.blade.php`, `.html`, `.css`, …), user-facing strings or translations, or server code a screen reads (an API route, query or permission the UI calls). Any other runtime change needs QA too, unless tests for it ship in this PR and it changes no database schema and no API surface.
- **No QA (`skip-qa`):** every changed file is docs, tests, CI configuration, a dependency or lockfile bump, tooling with no runtime effect, or infrastructure; or the runtime-with-tests exception above.

Labels already on the PR win. `needs-qa`, `qa-approved`, `qa-failed`, or the config's `qaGateLabel` mean it needs QA: never add `skip-qa` next to them, and never remove any of them. A `skip-qa` on a PR that now needs QA is swapped for `needs-qa`.

With `LABELS=true`:
- **Needs QA:** `gh pr edit <N> --add-label needs-qa` (and `--remove-label skip-qa` if present). If the PR carries none of the config's `labels.pipeline` labels, add `review` too: an om pipeline PR starts in that state, and `om-auto-qa-pr`'s review-first gate reads it as reviewed, so QA doesn't run a second review of what Phase 3 reviewed.
- **No QA:** add `skip-qa`, and when you add it, comment once: `⏭️ skip-qa: <one-line reason>` (e.g. "docs and CI config only").

With labels off, change no labels; a change that needs QA still gets it, and Phase 7 still requires its evidence.

## 2. Run QA

Only once Phase 6 has CI green on HEAD: QA of a head that CI fixes will replace is wasted.

**Proof first.** `om-auto-qa-pr` posts its evidence as a PR comment headed `## 📸 UI QA evidence — <verdict>`, with a `**Verified:** <branch> @ <short sha>` line. Of the comments whose sha (`git rev-parse <short>^{commit}` after a fetch) has HEAD's patch-id (`scripts/patch-id.sh`), the newest covers this change when its verdict is `PASS`: skip the run and name it. `FAIL` or `PARTIAL` is never proof.

Otherwise hand the run to a subagent on the host's mid-tier model (in Claude Code: `model: "sonnet"`), so the screenshots stay out of this context:

> Run the `om-auto-qa-pr` skill on PR `<N>`: `om-auto-qa-pr <N>`, default depth, evidence only. Do not pass `--self-qa-signoff`, `--apply-failure` or `--force`. Reply with: the verdict, the head it verified, the evidence comment URL, the artifacts directory, and for each failed or not-exercised step its action, expected and observed outcome and screenshot path; or the blocker it stopped on.

Those flags stay off on purpose:
- **`--self-qa-signoff`:** `qa-approved` is the owner's click, applied by [Deliver to a level](../SKILL.md#deliver-to-a-level) step 7 once evidence is on the head. A self sign-off at `ready` would approve QA before the owner has seen the change.
- **`--apply-failure`:** `qa-failed` is a hard stop only a human clears. A failure here is a finding this skill fixes.
- **`--force`:** never take over another run's QA claim.

Evidence is published text: when the Phase 2b gate fired, scan the posted comment for `$TERMS`. A hit is already public, so stop and tell the user, as Phase 2b says.

With labels off, `om-auto-qa-pr`'s review-first gate finds no review state and runs `om-auto-review-pr` first. That is its contract; let it run.

## 3. Act on the result

- **`PASS` on HEAD:** proof. Next moves: `QA PASS at <sha> (<comment url>)`.
- **`FAIL`: a finding, not a report item.** Verify each failed step as Phase 3 verifies a review finding: read the screenshot and the code path it exercised.
  - A real defect: fix it on the branch. The fix changes shipped behaviour, so it goes the way Phase 6 sends such a CI fix: Phase 3's invocation verbatim, the Phase 2 checks, push, Phase 6, then this phase again on the new head.
  - Not a defect (the scenario asserted something the change doesn't claim, a flaky automation step): run QA once more. The same step failing the same way twice is a defect.
  - A judgement call (a design question, behaviour the spec leaves open): hand it up under Open questions in the PR body and report `blocked: QA failed: <step>`.
  - The same step still failing after three fix attempts: your hypothesis is wrong; stop and ask, as Phase 6 does.
- **`PARTIAL`, or a blocker:** no proof. Name it honestly in the report and in `Now:`: `blocked: needs QA evidence — <blocker>`, plus what clears it. Blockers: no preview deployed for this head (its wait timed out), the app would not boot, the PR conflicts with its base so no preview deploys, another run holds the PR's QA claim. Never call a run that didn't exercise the change a pass.

## 4. The head moves after QA

QA proof is keyed on the patch-id, like every other [proof](../SKILL.md#proof). A rebase or base merge that leaves the PR's diff alone keeps it; any other new commit (a review fix, a CI fix, a QA fix) means this phase runs again before `ready`. Re-classify too: a change that was `skip-qa` may now need QA.
