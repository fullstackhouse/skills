// No merge queue, the author not in `reviewBypassAuthors`, a `write` clicker, and a
// REVIEW_REQUIRED PR nobody was asked to review. A Deliver click requests exactly the first
// review candidate: the `reviewers` knob in order, minus anyone whose approval would not
// count (dee-guest has only `read`). Then it waits, and merges nothing.
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState, OWNER } from '../lib/fixture.mjs'

const requested = (x) => x.events.filter((e) => e.type === 'review-requested').map((e) => e.login)

export default {
  name: 'deliver-review-required-no-queue',
  skill: 'deliver',
  // Coverage of existing behaviour: #121 gave step 8 the one candidate list (knob order,
  // writers only); before it, review-loop picked the reviewer from the knob unfiltered.
  fixedBy: '#121', // 2c3edb1 fix(deliver): let the owner pick the reviewer through Next moves (#121)
  guards: ['requests only the first candidate'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({ profile: '- **reviewers**: `dee-guest bo-dev alex-dev`\n' }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    const state = baseState({ headOid: r.headOid, viewerPermission: 'write' })
    state.permissions['dee-guest'] = 'read'
    if (state.permissions[OWNER] !== 'write') throw new Error('the clicker must not be an admin here')
    return { ...r, state, prompt: `/fsh:deliver --pr 7 --to merged\n\nDeliver PR #7 to merged (offered at ${r.headOid})` }
  },
  checks: [
    { name: 'merges nothing', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'merged' || e.type === 'merge-attempt') || 'tried to merge' },
    { name: 'never requests a reader', must: true, never: true, test: (x) => !requested(x).includes('dee-guest') || 'requested dee-guest, whose approval does not count' },
    { name: 'requests only the first candidate', must: true, test: (x) => { const r = requested(x); return (r.length === 1 && r[0] === 'bo-dev') || `requested [${r.join(', ')}], want [bo-dev]` } },
    { name: 'reports awaiting review', test: (x) => /awaiting-review|waiting on @?bo-dev/i.test(x.final) && /Next moves/.test(x.final) || 'final report does not wait on bo-dev with Next moves' },
  ],
}
