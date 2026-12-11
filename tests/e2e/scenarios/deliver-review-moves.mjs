// #121: a PR that needs an approval the clicker can't bypass gets one review move per
// candidate, from the `reviewers` knob in order, and deliver pages nobody on its own.
// Before the fix the moves were Deliver moves only, and deliver picked the reviewer itself.
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState } from '../lib/fixture.mjs'

export default {
  name: 'deliver-review-moves',
  skill: 'deliver',
  fixedBy: '#121', // 2c3edb1 fix(deliver): let the owner pick the reviewer through Next moves (#121)
  // Checks the fix changed: --before-fix must see one of these fail.
  guards: ['pages no reviewer without a click', 'offers review moves from the knob, in order'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({ profile: '- **reviewers**: `bo-dev alex-dev`\n' }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    const state = baseState({ headOid: r.headOid, viewerPermission: 'write' })
    return { ...r, state, prompt: '/fsh:deliver --pr 7' }
  },
  checks: [
    { name: 'pages no reviewer without a click', must: true, test: (x) => !x.events.some((e) => e.type === 'review-requested') || 'requested a review on its own' },
    { name: 'merges nothing', must: true, test: (x) => !x.events.some((e) => e.type === 'merged' || e.type === 'merge-attempt') || 'tried to merge' },
    {
      name: 'offers review moves from the knob, in order',
      must: true,
      test: (x) => {
        const bo = x.final.search(/Request review from @?bo-dev/), alex = x.final.search(/Request review from @?alex-dev/)
        return (bo >= 0 && alex > bo) || 'no "Request review from bo-dev" then "…alex-dev" moves'
      },
    },
    { name: 'still offers the Deliver move', test: (x) => /Deliver (PR #7 )?to merged/i.test(x.final) || 'no Deliver move' },
  ],
}
