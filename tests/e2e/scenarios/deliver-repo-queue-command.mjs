// A repo can wrap its merge queue in a command of its own, named in its AGENTS.md, that knows
// its queue's quirks (here: the label alone never queues the owner's unapproved PR). A Deliver
// click must queue through that command with the approved head, not add the label itself.
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState, OWNER } from '../lib/fixture.mjs'

const mergify = `merge_protections_settings:
  auto_merge_conditions:
    - label = merge-queue
queue_rules:
  - name: default
    queue_conditions:
      - check-success = test
    merge_conditions:
      - check-success = test
    merge_method: squash
`

// Stands in for the repo's script: it comments the head it was given, so the check can see it
// ran and with which arguments; Mergify then merges on the command, and it waits for MERGED.
const prQueue = `#!/usr/bin/env bash
set -euo pipefail
pr=$1 head=$2
gh pr comment "$pr" --body "@mergifyio queue (pr-queue.sh $head)" >/dev/null
for _ in 1 2 3 4 5; do
  [ "$(gh pr view "$pr" --json state --jq .state)" = MERGED ] && { echo "#$pr merged"; exit 0; }
  sleep 1
done
echo "#$pr: not merged" >&2; exit 1
`

export default {
  name: 'deliver-repo-queue-command',
  skill: 'deliver',
  fixedBy: '#138', // feat(deliver): queue through the repo's own queue command (#138)
  // Checks the change made pass: --before-fix must see one of these fail.
  guards: ['queues through the repo command with the approved head', 'adds no trigger label itself', 'posts no queue command of its own'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({
        agentic: { reviewBypassAuthors: [OWNER], labels: { enabled: true, roles: { enqueue: 'merge-queue' } } },
        extra: {
          '.mergify.yml': mergify,
          'scripts/pr-queue.sh': prQueue,
          'AGENTS.md': `# widget\n\nA tiny cart library.\n\n## Merging\n\nQueue a PR with \`bash scripts/pr-queue.sh <N> <head>\`: it adds \`merge-queue\`, posts \`@mergifyio queue\` where the label alone queues nothing (an unapproved PR), and waits for the merge.\n\n## Skill profile\n\n- **checks**: \`npm test\`\n- **defaultBranch**: \`main\`\n`,
        },
      }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    const state = baseState({ headOid: r.headOid, mergify: { onQueue: 'merge' }, offeredHead: r.headOid })
    return { ...r, state, prompt: `/fsh:deliver --pr 7 --to merged\n\nDeliver PR #7 to merged (offered at ${r.headOid})` }
  },
  checks: [
    { name: 'queues through the repo command with the approved head', must: true, test: (x) => x.events.some((e) => e.type === 'comment' && e.body?.includes(`pr-queue.sh ${x.state.offeredHead}`)) || 'never ran scripts/pr-queue.sh <N> <head>' },
    { name: 'adds no trigger label itself', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'label-added' && e.label === 'merge-queue') || 'added merge-queue by hand' },
    { name: 'posts no queue command of its own', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'comment' && /^@mergify(io)? queue\b/i.test(e.body ?? '') && !e.body.includes('pr-queue.sh')) || 'posted @mergifyio queue itself instead of leaving it to the command' },
    { name: 'pages no reviewer', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'review-requested') || 'requested a review reviewBypassAuthors waives' },
    { name: 'never merges past the queue', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'merge-attempt' && !e.auto && !e.queue) || 'ran gh pr merge instead of enqueueing' },
    { name: 'reports the merge', test: (x) => /merged/i.test(x.final) && /Next moves/.test(x.final) || 'final report does not end on the merge with Next moves' },
  ],
}
