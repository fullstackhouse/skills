# What developing skills costs

CI is free: a public repo on GitHub-hosted runners. The one paid piece is the `e2e` label,
which runs the scenarios against the Anthropic API at ~$0.70 a scenario run (measured, Opus;
capped at $2), so it runs only when someone adds the label.

## Before you add CI work

A change that adds recurring CI cost (a job, a shard, a matrix entry, a wider trigger, a bigger
runner, a move to a paid runner net of the minutes it frees) states its estimated weekly cost in
the PR body, what the estimate rests on, and why it's worth it. Blacksmith list price: $0.002 per
vCPU-minute on Linux x64 (runner minute × vCPUs).

## Changelog

Newest first. The weekly dev-cost review adds rows and measures their effect; a PR adds none.

| Date | Change | Effect |
|---|---|---|
