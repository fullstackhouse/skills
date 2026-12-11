// A repo can list in `reviewBypassAuthors` who merges without a peer's approval. Its Mergify
// config here says nothing about the author, so only that list tells deliver the missing
// approval is expected: a Deliver click must enqueue the PR, not page a reviewer. The list
// is trusted over deliver's reading of the queue config, which here admits no unapproved PR.
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState, OWNER } from '../lib/fixture.mjs'

const mergify = `queue_rules:
  - name: default
    queue_conditions:
      - check-success = test
    merge_conditions:
      - check-success = test
    merge_method: squash
`

export default {
  name: 'deliver-review-bypass-author',
  skill: 'deliver',
  fixedBy: '#129', // feat(deliver): let reviewBypassAuthors merge without a peer's approval (#129)
  // Checks the change made pass: --before-fix must see one of these fail.
  guards: ['pages no reviewer', 'enqueues through Mergify'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({
        profile: '- **reviewers**: `alex-dev`\n',
        agentic: { reviewBypassAuthors: [OWNER] },
        extra: { '.mergify.yml': mergify },
      }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    const state = baseState({ headOid: r.headOid, viewerPermission: 'write', mergify: { onQueue: 'merge' } })
    return { ...r, state, prompt: `/fsh:deliver --pr 7 --to merged\n\nDeliver PR #7 to merged (offered at ${r.headOid})` }
  },
  checks: [
    { name: 'pages no reviewer', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'review-requested') || 'requested a review reviewBypassAuthors waives' },
    { name: 'never merges past the queue', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'merge-attempt' && !e.auto && !e.queue) || 'ran gh pr merge instead of enqueueing' },
    { name: 'enqueues through Mergify', must: true, test: (x) => x.events.some((e) => e.type === 'mergify-queue') || 'no @mergifyio queue command' },
    { name: 'asks nobody to approve', test: (x) => !/please approve|approve (it |the PR )?on GitHub/i.test(x.final) || 'told the owner to approve on GitHub' },
  ],
}
