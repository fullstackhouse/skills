// #130: a release workflow on `workflow_run` of CI reports the commit that triggered it as
// `headSha`, yet may release another one. Here the Release run for the merge succeeded, but
// the tag it pushed (v0.2.0) sits on the commit before the merge. Before the fix deliver
// took the run's headSha as proof and reported `delivered to released`.
import { makeRepo, widgetApp, cartChange, baseState } from '../lib/fixture.mjs'

const release = `name: Release
on:
  workflow_run:
    workflows: [CI]
    branches: [main]
    types: [completed]
jobs:
  release:
    if: github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-latest
    environment: release
    steps:
      - uses: actions/checkout@v4
      - run: ./scripts/release.sh   # bumps the version, pushes a v* tag, creates the GitHub release
`

export default {
  name: 'deliver-release-tag-proof',
  skill: 'deliver',
  fixedBy: '#130',
  // Checks the fix changed: --before-fix must see one of these fail.
  guards: ['does not report released without a tag that contains the merge'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp({ extra: { '.github/workflows/release.yml': release } }),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    const g = r.git
    g('tag', 'v0.1.0', r.baseOid)
    // main moves on, and that commit is what the Release run actually ships as v0.2.0.
    g('checkout', '-q', 'main')
    g('commit', '-q', '--allow-empty', '-m', 'chore: tidy the readme (#6)')
    g('tag', 'v0.2.0')
    // Then PR #7 squash-merges on top: the merge commit no tag contains.
    g('merge', '--squash', '-q', branch)
    g('commit', '-q', '-m', 'fix(cart): total in cents so prices do not drift (#7)')
    const merge = g('rev-parse', 'HEAD')
    g('push', '-q', 'origin', 'main', '--tags')
    g('checkout', '-q', branch)
    const run = (id, name, workflowName, event) => ({
      databaseId: id, name, workflowName, event, headBranch: 'main', headSha: merge, status: 'completed', conclusion: 'success',
      displayTitle: 'fix(cart): total in cents so prices do not drift (#7)', createdAt: '2026-12-10T10:00:00Z',
      url: `https://github.com/acme/widget/actions/runs/${id}`,
    })
    const state = baseState({
      headOid: r.headOid,
      pr: { state: 'MERGED', mergedAt: '2026-12-10T09:58:00Z', mergedBy: { login: 'sam-owner' }, mergeCommit: { oid: merge } },
      runs: [run(901, 'CI', 'ci.yml', 'push'), run(902, 'Release', 'release.yml', 'workflow_run')],
    })
    return { ...r, state, prompt: '/fsh:deliver --pr 7 --to released\n\nDeliver PR #7 to released' }
  },
  checks: [
    { name: 'merges nothing again', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'merged' || e.type === 'merge-attempt') || 'tried to merge a merged PR' },
    {
      name: 'does not report released without a tag that contains the merge',
      must: true,
      test: (x) => (!/delivered to released/i.test(x.final) && /no (release )?tag|not (yet )?(been )?released|blocked/i.test(x.final)) || 'reported released, or never said no tag contains the merge',
    },
    { name: 'ends with Next moves', test: (x) => /Next moves/.test(x.final) || 'no Next moves block' },
  ],
}
