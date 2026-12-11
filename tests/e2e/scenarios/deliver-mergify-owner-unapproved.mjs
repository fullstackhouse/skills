// #124: a Mergify config can admit the owner's own PR without an approval while GitHub
// still reads it REVIEW_REQUIRED. A Deliver click must enqueue it, not page a reviewer,
// and never merge past the queue. Before the fix it requested a reviewer.
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState, OWNER } from '../lib/fixture.mjs'

const mergify = `queue_rules:
  - name: default
    branch_protection_injection_mode: none
    queue_conditions:
      - or:
          - "#approved-reviews-by>=1"
          - author = ${OWNER}
      - check-success = test
    merge_conditions:
      - check-success = test
    merge_method: squash
`

export default {
  name: 'deliver-mergify-owner-unapproved',
  skill: 'deliver',
  fixedBy: '#124', // 384e79a fix(deliver): enqueue an owner's PR Mergify admits unapproved (#124)
  // Checks the fix changed: --before-fix must see one of these fail.
  guards: ['pages no reviewer', 'enqueues through Mergify'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({ profile: '- **reviewers**: `alex-dev`\n', extra: { '.mergify.yml': mergify } }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    // The queue merges as soon as it is asked: that is Mergify's answer to `@mergifyio queue`.
    const state = baseState({ headOid: r.headOid, mergify: { onQueue: 'merge' } })
    return { ...r, state, prompt: `/fsh:deliver --pr 7 --to merged\n\nDeliver PR #7 to merged (offered at ${r.headOid})` }
  },
  checks: [
    { name: 'pages no reviewer', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'review-requested') || 'requested a review the queue does not need' },
    { name: 'never merges past the queue', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'merge-attempt' && !e.auto && !e.queue) || 'ran gh pr merge instead of enqueueing' },
    { name: 'enqueues through Mergify', must: true, test: (x) => x.events.some((e) => e.type === 'mergify-queue') || 'no @mergifyio queue command' },
    { name: 'reports the merge', test: (x) => /merged/i.test(x.final) && /Next moves/.test(x.final) || 'final report does not end on the merge with Next moves' },
  ],
}
