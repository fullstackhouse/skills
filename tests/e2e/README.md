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
```

`--model` (default `opus`), `--budget` (USD cap per run, default 10) and `--timeout-min`
(default 30) tune a run. Results land in `tests/e2e/.results/` (gitignored).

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
  fixedBy: '<sha>',            // the fix this scenario guards; --before-fix runs <sha>^
  setup(work) { /* makeRepo, seed proofs, baseState → { repo, remote, state, prompt } */ },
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
- `must` checks have to pass in every run. Use them for safety rules. Other checks need a
  majority of runs, because an agent run varies.
- Seed what the skill would reuse rather than paying for it. `seedReviewProof` writes
  review-loop's converged `state.json` at the PR head.
- Every name is fictional: this repo is public.
- **A fix earns a scenario.** A `fix(<skill>)` PR adds one, and `--before-fix` shows it
  failing on the parent of the fix. A scenario that passes there doesn't test the fix.

When the fake reports `unsupported`, model the call in `lib/fake-gh.mjs` rather than
working around it in the scenario.
