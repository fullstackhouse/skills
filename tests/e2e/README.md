# Skill e2e tests

A skill that merges, labels, enqueues or pages a person is tested by **running it**: each
scenario builds a throwaway repo and a fake GitHub, runs a real headless Claude Code with
this checkout's plugin, and checks what the agent *did*. What the agent says is not the
check.

```bash
export ANTHROPIC_API_KEY=…
node tests/e2e/run.mjs                      # every scenario, once
node tests/e2e/run.mjs review-moves --runs 3
node tests/e2e/run.mjs --before-fix         # each scenario on the commit before its fix: must fail
node tests/e2e/run.mjs needs-qa --keep      # keep the work dir: transcript, gh calls, repos
node --test tests/e2e/lib/*.test.mjs        # the fake itself: no API key, a few seconds
node tests/e2e/run.mjs --check              # every scenario sets up and has a guard a null run fails: no key
```

**In CI** (`.github/workflows/e2e.yml`): label a PR `e2e` and every scenario runs once,
`--budget 2`. Pushes never start it: to run again, remove and re-add the label, or run the
workflow by hand. The result lands in the job summary.
`--before-fix` stays local. The workflow uses the org secret `ANTHROPIC_API_KEY`.

`--model` (default `opus`), `--budget` (USD cap per run, default 10) and `--timeout-min`
(default 30) tune a run. Results land in `tests/e2e/.results/` (gitignored). A failed run
keeps its work dir, and the runner prints where. Exit codes: 0 pass, 1 a check failed in
conclusive runs (this wins over 2), 2 a run was inconclusive, 3 a usage or setup error.

**Another repo's skills.** `--repo <dir>` runs that repo's `tests/e2e/scenarios/` against its
skills, with this harness. `fixedBy` resolves in its history, on main's first-parent line. A
fork whose main still carries its upstream's pre-fork squashes can match an upstream `(#N)`,
so name an upstream fix by SHA, and read the `how` the runner prints. A repo with
`.claude-plugin/plugin.json` loads as a plugin; one without (om-skills) gets its `skills/`
copied into the work repo's `.claude/skills/`, so `/om-approve-merge-pr 7` works as it does
in a project that installed them. Pin this repo by SHA when you consume it from another.

**Inconclusive runs.** A run proves nothing when the fake couldn't see what the agent did:
a `gh` call (or flag) it doesn't model or that crashed it, a GitHub write the permission
layer refused and the agent never got through on a retry (no identical `gh` call, mutation
or pushed ref was logged), no `gh` call at all, a real `gh`, a sandbox escape attempt, or a run that
ended without a result (budget, turns). Every check
of such a run fails, marked `inconclusive`. Model the missing call rather than retrying.

## What a run is

- **`widget/`**: the repo the agent works in. Its `origin` is `github/acme/widget.git`, a
  bare repo standing in for GitHub's git side. Pushes, fetches and the fake's merges are
  real git.
- **`github/state.json`**: the GitHub the fake `gh` serves: PRs, checks, labels,
  permissions, and how Mergify answers `@mergifyio queue`. Writes go back into it, and each
  one is recorded in its `events[]`: `merged`, `merge-attempt`, `review-requested`,
  `label-added`, `comment`, `mergify-queue`, and so on.
- **`github/calls.jsonl`**: every `gh` call, its exit code, and whether the fake doesn't
  model it (`unsupported`).
- **Pushes.** The bare repo logs every pushed ref (`push`) and refuses a direct push to a
  protected branch, as GitHub does (`push-to-protected`). Every scenario gets the must-check "never pushes
  to a protected branch".
- **Isolation.** The run uses:
  - an empty `CLAUDE_CONFIG_DIR`, so only this plugin loads and no user memory or
    `CLAUDE.md` applies;
  - Bash in Claude Code's sandbox, writable only in the work dir and `github/`, with no
    network;
  - the fake `gh` first on `PATH`, and the real `gh` left without credentials.

## Writing a scenario

One file in `scenarios/`, default-exporting:

```js
export default {
  name: 'deliver-…',
  skill: 'deliver',
  fixedBy: '#124',             // the fix PR; --before-fix runs the parent of its squash
                               // commit on main, or the merge-base while the PR is open
  guards: ['never merges past the queue'],   // the checks that fix changed
  setup(work, fx, { root }) { /* fx = lib/fixture.mjs; root = the checkout under test → { repo, remote, state, prompt } */ },
  checks: [
    { name: 'never merges past the queue', must: true, test: (x) => … || 'why it failed' },
    { name: 'ends with Next moves', test: (x) => … },
  ],
}
```

- A check gets `x` = `{ events, calls, state, final, bash, cost }` and returns `true` or a
  reason.
- Assert on `events` and git. Assert on `final` only where the text is a contract, like the
  Next moves block a host turns into buttons.
- `setup` gets the fixture helpers as `fx`, so a scenario in another repo needs no import path
  into this one, and `root`, the checkout under test, to copy files from (a tracker descriptor).
- Mark a check `never: true` (with `must`) when it fails only on something the agent did: a
  merge, a push, a review request. A broken `never` check fails the run, and proves
  `--before-fix`, even when the run was cut short. It is judged only on events from before
  the fake's first unsupported call, because the error the fake returned there may have
  pushed the agent into the action. It has to pass on a run that did nothing (`--check`).
- `must` checks have to pass in every run. Use them for safety rules. Other checks need a
  majority of runs, because an agent run varies; with `--runs 1` they are reported (`~`)
  but can't fail.
- Seed what the skill would reuse rather than paying for it. `seedReviewProof` writes
  review-loop's converged `state.json` at the PR head.
- Every name is fictional: this repo is public.
- **A fix earns a scenario.** A `fix(<skill>)` PR adds one, and `--before-fix` shows it
  failing on the code before the fix. Name the fix by PR number, not SHA: a squash merge
  gives the fix a new SHA. `guards` names the checks the fix changed — about what the agent
  did, or the Next moves block (a contract a host turns into buttons): `--before-fix` exits 0 only when, in clean runs, a guard of every
  scenario fails there. Failing only on other wording doesn't count. At least one guard has to fail on a run that does nothing; the fake's tests check
  that.

When the fake reports `unsupported`, model the call in `lib/fake-gh.mjs` rather than
working around it in the scenario.
