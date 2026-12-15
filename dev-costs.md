# What developing skills costs

CI is free: a public repo on GitHub-hosted runners. The one paid piece is the `e2e` workflow,
which runs every scenario against the Anthropic API at ~$0.70 each (measured, Opus; capped at
$2 each), so ~$3.50 a run with today's 5 scenarios (estimated). It runs only on demand: when
the `e2e` label is added to a PR that touches `skills/` or `tests/e2e/`, or by manual dispatch.

## Before you add CI work

A change that adds recurring CI cost (a job, a shard, a matrix entry, a wider trigger, a bigger
runner, a move to a paid runner net of the minutes it frees) states its estimated weekly cost in
the PR body, what the estimate rests on, and why it's worth it. Blacksmith list price: $0.002 per
vCPU-minute on Linux x64 (runner minute × vCPUs).

## Changelog

Newest first. The weekly dev-cost review adds rows and measures their effect; a PR adds none.

| Date | Change | Effect |
|---|---|---|
