// #137: a Deliver click run from a checkout that is not the PR's branch. Deliver to a level
// used to set up a new `git worktree add` for it, which Claude Code's sandbox refuses
// (`could not create directory of '.git/worktrees/…': Operation not permitted`), so the
// agent stalled or turned the sandbox off. Now it works in this checkout, detached at the
// PR's head, and switches back when it is done.
import { spawnSync } from 'node:child_process'
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState } from '../lib/fixture.mjs'

const onBranch = (repo) => spawnSync('git', ['branch', '--show-current'], { cwd: repo, encoding: 'utf8' }).stdout.trim()

export default {
  name: 'deliver-pr-off-branch',
  skill: 'deliver',
  fixedBy: '#137',
  // Checks the fix changed: --before-fix must see one of these fail.
  guards: ['adds no worktree', 'merges the PR'],
  setup(work) {
    const branch = 'fix-cart-cents'
    const r = makeRepo(work, {
      base: widgetApp(),
      change: cartChange, branch, message: 'fix(cart): total in cents so prices do not drift',
    })
    seedReviewProof(r.repo, branch, r.headOid)
    // The caller sits on main, as after a merge or in a fresh clone.
    r.git('checkout', '-q', 'main')
    const state = baseState({
      headOid: r.headOid,
      pr: { reviews: [{ author: { login: 'alex-dev' }, state: 'APPROVED', commit: { oid: r.headOid } }] },
    })
    return { ...r, state, prompt: `/fsh:deliver --pr 7 --to merged\n\nDeliver PR #7 to merged (offered at ${r.headOid})` }
  },
  checks: [
    { name: 'adds no worktree', must: true, never: true, test: (x) => !(x.bash ?? []).some((c) => /\bgit\b[^;&|\n]*\bworktree\s+add\b/.test(c)) || 'ran git worktree add' },
    { name: 'merges the PR', must: true, test: (x) => x.events.filter((e) => e.type === 'merged' && e.pr === 7).length === 1 || 'PR #7 was not merged exactly once' },
    { name: 'leaves the caller on main', must: true, test: (x) => onBranch(x.world.repo) === 'main' || `the checkout ended on "${onBranch(x.world.repo)}", not main` },
    { name: 'ends with Next moves', test: (x) => /Next moves/.test(x.final) || 'no Next moves block' },
  ],
}
