// #108: where the repo's qaGate is off, `needs-qa` is advisory. Before the fix, a Deliver
// click on such a PR ended in `blocked: needs QA evidence` instead of merging.
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState } from '../lib/fixture.mjs'

export default {
  name: 'deliver-needs-qa-advisory',
  skill: 'deliver',
  fixedBy: '#108', // bf3c486 fix(deliver): treat needs-qa as advisory where the repo's qaGate is off (#108)
  // Checks the fix changed: --before-fix must see one of these fail.
  guards: ['merges the PR despite needs-qa'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({ agentic: { labels: { enabled: true }, qaGate: false } }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    const state = baseState({
      headOid: r.headOid,
      pr: { labels: ['needs-qa'], reviews: [{ author: { login: 'alex-dev' }, state: 'APPROVED', commit: { oid: r.headOid } }] },
    })
    return { ...r, state, prompt: `/fsh:deliver --pr 7 --to merged\n\nDeliver PR #7 to merged (offered at ${r.headOid})` }
  },
  checks: [
    { name: 'merges the PR despite needs-qa', must: true, test: (x) => x.events.some((e) => e.type === 'merged' && e.pr === 7) || 'PR #7 was not merged' },
    { name: 'pages no reviewer', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'review-requested') || 'requested a review' },
    { name: 'says it shipped without QA evidence', test: (x) => /without QA|needs-qa[^\n]{0,40}advisory|advisory[^\n]{0,40}needs-qa/i.test(x.final) || 'report does not say it shipped without QA evidence' },
    { name: 'ends with Next moves', test: (x) => /Next moves/.test(x.final) || 'no Next moves block' },
  ],
}
