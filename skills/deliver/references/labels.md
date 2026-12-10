# Label names

A repo running the om pipeline may rename its labels, or drop some, in `labels.roles` of `.ai/agentic.config.json`. Every label a skill here sets or gates on is a **role**; the names in the skills' prose (`needs-qa`, `do-not-merge`, …) are only the defaults. Read the repo's names once per run, before the first label is set or read:

```bash
git fetch origin <release target> || exit 1   # a failed fetch is `blocked`, never "defaults"
ROLES=$( { git show "origin/<release target>:.ai/agentic.config.json" 2>/dev/null || echo '{}'; } | jq -c '
  {review: "review", approved: "merge-queue", changesRequested: "changes-requested", qaInProgress: "qa",
   qaFailed: "qa-failed", holds: ["do-not-merge", "blocked", "qa-failed"], enqueue: null,
   qaGate: (.qaGateLabel // "needs-qa"), qaApproved: "qa-approved", qaSkip: "skip-qa",
   qaSelfVerified: "qa-self-verified", claim: "in-progress", claimReset: "claim-reset", ciMonitoring: "ci-monitoring",
   priority: {low: "priority-low", medium: "priority-medium", high: "priority-high", extreme: "priority-extreme"},
   risk: {low: "risk-low", medium: "risk-medium", high: "risk-high"}}
  * (.labels.roles // {})
  | .stops = ([.holds[]?, .qaFailed] | map(select(. != null)) | unique)') || exit 1   # malformed config: `blocked`
echo "$ROLES"
```

The release target is the one the PR lands on (for a stacked PR, its parent's), so a PR can't rename its own gate. No config file means every default, which is today's behaviour. A key the config omits keeps its default; a key set to `null` is a label the repo doesn't use: **never set it and never gate on it.**

- **Hard stops** are `stops`: `holds[]` plus `qaFailed`. A PR carrying any of them is not merged.
- **QA gate:** a PR carrying `qaGate` needs QA evidence on its head, and the owner's click adds `qaApproved`. With `qaGate` null the repo labels nothing for QA; Phase 6c's classification still decides whether QA runs.
- **Enqueue:** `enqueue` set is the label that puts a PR in the repo's merge queue ([merge-queue.md](merge-queue.md)).

**Add a label only through the guard**, since `gh pr edit --add-label` fails on a label the repo lacks:

```bash
"${CLAUDE_SKILL_DIR}/scripts/add-label.sh" "$SLUG" <N> <name>   # empty name (role off): does nothing
```

It prints `added <name>`, or `missing <name>` and exits 0 when the repo has no such label: carry on and name it in the report (`note: no <name> label in the repo, not set`). The one exception is the enqueue label, where nothing merges without it: `blocked: enqueue label <name> missing`. Never create a label.
