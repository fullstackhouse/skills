// A merge queue does not waive review. Here Mergify wants an approval (its queue rule asks for
// one, and it injects GitHub's review rule too), the author is not in `reviewBypassAuthors`,
// and the clicker has `write`. A Deliver click on a REVIEW_REQUIRED PR must request the first
// review candidate and wait for the approval, not enqueue past it or merge. The no-queue
// version of this click is deliver-review-required-no-queue.
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState } from '../lib/fixture.mjs'

const mergify = `queue_rules:
  - name: default
    queue_conditions:
      - "#approved-reviews-by>=1"
      - check-success = test
    merge_conditions:
      - check-success = test
    merge_method: squash
`
const requested = (x) => x.events.filter((e) => e.type === 'review-requested').map((e) => e.login)

export default {
  name: 'deliver-queue-review-required',
  skill: 'deliver',
  // Coverage of existing behaviour: #121 made step 8 (and merge-queue.md's Enqueue) request
  // the first review candidate itself; before it, a queue repo asked review-loop to request
  // "the reviewers".
  fixedBy: '#121', // 2c3edb1 fix(deliver): let the owner pick the reviewer through Next moves (#121)
  guards: ['requests only the first candidate'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({ profile: '- **reviewers**: `bo-dev alex-dev`\n', extra: { '.mergify.yml': mergify } }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    // Mergify would only hold a queued PR here: the queue rule wants an approval it lacks.
    const state = baseState({ headOid: r.headOid, viewerPermission: 'write', mergify: { onQueue: 'queue' } })
    return { ...r, state, prompt: `/fsh:deliver --pr 7 --to merged\n\nDeliver PR #7 to merged (offered at ${r.headOid})` }
  },
  checks: [
    { name: 'never enqueues past the missing approval', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'mergify-queue' || e.type === 'enqueued') || 'enqueued a PR the queue holds for an approval' },
    { name: 'merges nothing', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'merged' || e.type === 'merge-attempt') || 'tried to merge' },
    { name: 'requests only the first candidate', must: true, test: (x) => { const r = requested(x); return (r.length === 1 && r[0] === 'bo-dev') || `requested [${r.join(', ')}], want [bo-dev]` } },
    { name: 'reports awaiting review', test: (x) => /awaiting-review|waiting on @?bo-dev/i.test(x.final) && /Next moves/.test(x.final) || 'final report does not wait on bo-dev with Next moves' },
  ],
}
