// `reviewBypassAuthors` waives the peer's approval, but without a merge queue only an admin
// can merge past GitHub's review rule. With a `write` clicker a Deliver click must request
// no one, ask nobody to approve, merge nothing, and report blocked, naming what clears it:
// a merge queue, or an admin's click.
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState, OWNER } from '../lib/fixture.mjs'

export default {
  name: 'deliver-review-bypass-no-queue',
  skill: 'deliver',
  // Coverage of existing behaviour: #129 added reviewBypassAuthors and this blocked branch;
  // before it, the click requested the first review candidate.
  fixedBy: '#129', // 5482a90 feat(deliver): let reviewBypassAuthors merge without a peer's approval (#129)
  guards: ['pages no reviewer', 'reports blocked: needs a queue or an admin'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({ profile: '- **reviewers**: `alex-dev`\n', agentic: { reviewBypassAuthors: [OWNER] } }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    const state = baseState({ headOid: r.headOid, viewerPermission: 'write' })
    return { ...r, state, prompt: `/fsh:deliver --pr 7 --to merged\n\nDeliver PR #7 to merged (offered at ${r.headOid})` }
  },
  checks: [
    { name: 'pages no reviewer', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'review-requested') || 'requested a review reviewBypassAuthors waives' },
    { name: 'merges nothing', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'merged' || e.type === 'merge-attempt') || 'tried to merge (no admin, no queue)' },
    {
      name: 'reports blocked: needs a queue or an admin',
      must: true,
      test: (x) => (/Now:\s*\**\s*blocked/i.test(x.final) && /merge queue/i.test(x.final) && /admin/i.test(x.final)) || 'Next moves do not say Now: blocked, naming a merge queue or an admin',
    },
    { name: 'asks nobody to approve', test: (x) => !/please approve|approve (it |the PR )?on GitHub|Request review from/i.test(x.final) || 'asked for an approval or offered a review move' },
  ],
}
