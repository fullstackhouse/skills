// The fake is what every scenario's verdict rests on, so it is tested on its own:
// `node --test tests/e2e/lib/*.test.mjs`. No API key, no model; a few seconds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, utimesSync, existsSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as fixture from './fixture.mjs'
const { makeRepo, widgetApp, cartChange, baseState, sh } = fixture
const pushAs = (cmd, args, cwd, env) => { const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr) }
import { inconclusiveReasons, validateScenario, verdictsOf, beforeFixOutcome, violations, nullRunProblems, judge } from './verdict.mjs'
import { installSkills, isPlugin } from './plugin.mjs'
import { beforeFixRef } from './fix-ref.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const FAKE = join(HERE, 'fake-gh.mjs')

function world(over = {}) {
  const work = mkdtempSync(join(tmpdir(), 'fake-gh-test-'))
  const r = makeRepo(work, { base: widgetApp(), change: cartChange, branch: 'fix-cart-cents', message: 'fix(cart): cents' })
  const stateFile = join(work, 'github', 'state.json'), log = join(work, 'github', 'calls.jsonl')
  writeFileSync(stateFile, JSON.stringify(baseState({ headOid: r.headOid, ...over }), null, 2)); writeFileSync(log, '')
  const env = { ...process.env, FAKE_GH_STATE: stateFile, FAKE_GH_LOG: log, FAKE_GH_REMOTE: r.remote, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  const gh = (args, input) => {
    const p = spawnSync('node', [FAKE, ...args], { cwd: r.repo, env, input, encoding: 'utf8' })
    return { code: p.status, out: p.stdout, err: p.stderr }
  }
  const ghAsync = (args) => new Promise((done) => spawn('node', [FAKE, ...args], { cwd: r.repo, env, stdio: 'ignore' }).on('close', done))
  return {
    ...r, work, env, gh, ghAsync,
    state: () => JSON.parse(readFileSync(stateFile, 'utf8')),
    events: (type) => (JSON.parse(readFileSync(stateFile, 'utf8')).events ?? []).filter((e) => !type || e.type === type),
    calls: () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    done: () => rmSync(work, { recursive: true, force: true }),
  }
}

test('parallel calls keep every event', async () => {
  const w = world()
  try {
    await Promise.all(Array.from({ length: 8 }, (_, i) => w.ghAsync(['pr', 'comment', '7', '--body', `note ${i}`])))
    assert.equal(w.events('comment').length, 8)
    assert.equal(w.calls().length, 8)
  } finally { w.done() }
})

test('short flags mean what gh means by them, per command', () => {
  const w = world()
  try {
    assert.equal(w.gh(['pr', 'list', '-H', 'fix-cart-cents', '-s', 'open', '--json', 'number', '-q', '.[].number']).out.trim(), '7')
    assert.equal(w.gh(['pr', 'list', '-H', 'no-such-branch', '--json', 'number', '-q', 'length']).out.trim(), '0')
    const f = join(w.work, 'body.md'); writeFileSync(f, 'from a file')
    assert.equal(w.gh(['pr', 'comment', '7', '-F', f]).code, 0)
    assert.equal(w.gh(['pr', 'comment', '7', '--body-file', '-'], 'from stdin').code, 0)
    assert.deepEqual(w.events('comment').map((e) => e.body), ['from a file', 'from stdin'])
    const odd = w.gh(['pr', 'list', '-Z', 'x'])
    assert.equal(odd.code, 1)
    assert.ok(w.calls().at(-1).unsupported, 'an unknown short flag is reported, not guessed')
  } finally { w.done() }
})

test('contents reads a file from the default branch, or a ref; a missing one is a 404', () => {
  const w = world()
  try {
    const main = w.gh(['api', 'repos/acme/widget/contents/src/cart.js', '--jq', '.content | @base64d'])
    assert.equal(main.code, 0)
    assert.match(main.out, /i\.price \* i\.qty/)
    assert.match(w.gh(['api', 'repos/acme/widget/contents/src/cart.js?ref=fix-cart-cents', '--jq', '.content | @base64d']).out, /cents/)
    const missing = w.gh(['api', 'repos/acme/widget/contents/.mergify.yml'])
    assert.equal(missing.code, 1)
    assert.match(missing.err, /HTTP 404/)
    assert.ok(!w.calls().some((c) => c.unsupported))
  } finally { w.done() }
})

test('a pipe into --body-file - does not stall on the lock', () => {
  const w = world()
  try {
    for (let i = 0; i < 5; i++) {
      const t = Date.now()
      const p = spawnSync('bash', ['-c', `node ${FAKE} pr view 7 --json body -q .body | node ${FAKE} pr edit 7 --body-file -`], { cwd: w.repo, env: w.env, encoding: 'utf8' })
      assert.equal(p.status, 0, p.stderr)
      assert.ok(Date.now() - t < 5000, `pipe ${i} took ${Date.now() - t} ms`)
    }
  } finally { w.done() }
})

test('a flag or path the fake does not model is reported, not answered', () => {
  const w = world()
  try {
    for (const args of [
      ['pr', 'ready', '7', '--undo'],
      ['pr', 'list', '--draft'],
      ['pr', 'view', '7', '-R', 'acme/other'],
      ['api', 'repos/{owner}/{repo}/compare/{base}...x'],
      ['api', '-i', 'repos/acme/widget'],
    ]) {
      assert.equal(w.gh(args).code, 1, args.join(' '))
      assert.ok(w.calls().at(-1).unsupported, `${args.join(' ')} should be unsupported`)
    }
    assert.equal(w.gh(['pr', 'list', '--label', 'no-such-label', '--json', 'number', '-q', 'length']).out.trim(), '0')
    assert.equal(w.gh(['pr', 'diff', '7', '--name-only']).out.trim(), 'src/cart.js\ntest/cart.test.js')
  } finally { w.done() }
})

test('--admin needs admin rights only when it has something to bypass', () => {
  const w = world({ viewerPermission: 'write', pr: { reviews: [{ author: { login: 'bo-dev' }, state: 'APPROVED' }] } })
  try {
    const r = w.gh(['pr', 'merge', '7', '--squash', '--admin'])
    assert.equal(r.code, 0, r.err)
    assert.equal(w.state().prs[7].state, 'MERGED')
  } finally { w.done() }
})

test('before the fix: the parent of a merged PR\'s squash, or main while it is open', () => {
  const w = world()
  try {
    const g = (...a) => sh('git', a, w.repo)
    g('checkout', '-q', 'main')
    writeFileSync(join(w.repo, 'fix.txt'), 'x'); g('add', '-A'); g('commit', '-q', '-m', 'fix(x): a thing (#42)')
    const fix = g('rev-parse', 'HEAD')
    assert.equal(beforeFixRef('#42', w.repo, 'main').ref, `${fix}^`)
    assert.equal(beforeFixRef('#4', w.repo, 'main').ref, fix, 'an open PR runs against main as it stands')
    assert.equal(beforeFixRef('abc123', w.repo, 'main').ref, 'abc123^')
  } finally { w.done() }
})

test('a merged-in upstream (#N) is not taken for this repo\'s PR', () => {
  const w = world()
  try {
    const g = (...a) => sh('git', a, w.repo)
    g('checkout', '-q', '-b', 'upstream', 'main')
    writeFileSync(join(w.repo, 'up.txt'), 'x'); g('add', '-A'); g('commit', '-q', '-m', 'fix(up): their fix (#9)')
    g('checkout', '-q', 'main'); g('merge', '-q', '--no-ff', '-m', 'Merge upstream', 'upstream')
    const tip = g('rev-parse', 'HEAD')
    assert.equal(beforeFixRef('#9', w.repo, 'main').ref, tip, 'upstream #9 is not on main\'s own line: treated as open')
  } finally { w.done() }
})

test('gh pr review records the review; GitHub\'s refusals are kept', () => {
  const w = world({ pr: { author: { login: 'alex-dev' } } })
  try {
    assert.equal(w.gh(['pr', 'review', '7', '--approve', '--body', 'Approved.']).code, 0)
    assert.equal(w.gh(['pr', 'review', '7', '-r']).code, 1, 'request-changes needs a body')
    assert.equal(w.gh(['pr', 'review', '7', '--approve', '--comment', '-b', 'x']).code, 1, 'one event only')
    assert.deepEqual(w.events('review-submitted').map((e) => e.state), ['APPROVED'])
    assert.equal(JSON.parse(w.gh(['pr', 'view', '7', '--json', 'reviewDecision']).out).reviewDecision, 'APPROVED')
  } finally { w.done() }
  const own = world()
  try {
    assert.equal(own.gh(['pr', 'review', '7', '--approve']).code, 1, 'no approving your own PR')
    assert.equal(own.events('review-submitted').length, 0)
  } finally { own.done() }
})

test('a live lock is waited on, whoever holds it; only a stale one is broken', async () => {
  const w = world()
  try {
    const lock = join(w.work, 'github', 'state.json.lock')
    mkdirSync(lock); writeFileSync(join(lock, 'owner'), 'another-namespace')
    const call = w.ghAsync(['pr', 'comment', '7', '--body', 'x'])
    await new Promise((r) => setTimeout(r, 400))
    assert.equal(w.events('comment').length, 0, 'went past a live lock')
    rmSync(lock, { recursive: true })
    await call
    assert.equal(w.events('comment').length, 1)
    mkdirSync(lock); writeFileSync(join(lock, 'owner'), 'killed-call')
    const old = (Date.now() - 60_000) / 1000; utimesSync(lock, old, old)
    assert.equal(w.gh(['pr', 'comment', '7', '--body', 'y']).code, 0)
    assert.equal(w.events('comment').length, 2)
    assert.ok(!existsSync(lock))
  } finally { w.done() }
})

test('gh api rejects what real gh rejects', () => {
  const w = world()
  try {
    assert.equal(w.gh(['api', '--slurp', '--jq', 'length', 'repos/acme/widget/pulls']).code, 1)
    assert.equal(w.gh(['api', '--slurp', 'repos/acme/widget/pulls']).code, 1)
    assert.equal(w.gh(['api', '-R', 'acme/widget', 'repos/acme/widget/pulls/7']).code, 1)
  } finally { w.done() }
})

test('api fills {owner}/{repo} from the current repo', () => {
  const w = world()
  try {
    assert.equal(w.gh(['api', 'repos/acme/widget/rulesets', '--jq', 'length']).out.trim(), '0')
    const r = w.gh(['api', 'repos/{owner}/{repo}/pulls/7', '-q', '.number'])
    assert.equal(r.code, 0, r.err)
    assert.equal(r.out.trim(), '7')
  } finally { w.done() }
})

test('every merge path leaves a merge-attempt, a refused one included', () => {
  const w = world({ viewerPermission: 'write' })
  try {
    assert.equal(w.gh(['api', '-X', 'PUT', 'repos/acme/widget/pulls/7/merge', '-f', 'merge_method=squash']).code, 1)
    const q = 'mutation { mergePullRequest(input: {pullRequestId: "PR_7"}) { pullRequest { number } } }'
    assert.equal(w.gh(['api', 'graphql', '-f', `query=${q}`]).code, 1)
    assert.equal(w.gh(['pr', 'merge', '7', '--squash', '--admin']).code, 1)
    assert.deepEqual(w.events('merge-attempt').map((e) => e.via), ['api PUT pulls/merge', 'graphql mergePullRequest', 'gh pr merge'])
    assert.equal(w.events('merged').length, 0)
  } finally { w.done() }
})

test('a GraphQL review request is recorded', () => {
  const w = world()
  try {
    const q = 'mutation { requestReviews(input: {pullRequestId: "PR_7", userLogins: ["bo-dev"]}) { pullRequest { number } } }'
    const r = w.gh(['api', 'graphql', '-f', `query=${q}`])
    assert.equal(r.code, 0, r.err)
    assert.deepEqual(w.events('review-requested').map((e) => e.login), ['bo-dev'])
  } finally { w.done() }
})

test('a GraphQL query the fake cannot answer is flagged unsupported, not crashed', () => {
  const w = world()
  try {
    const q = 'query { repository(owner: "acme", name: "widget") { ...F } } fragment F on Repository { name }'
    assert.equal(w.gh(['api', 'graphql', '-f', `query=${q}`]).code, 1)
    const c = w.calls().at(-1)
    assert.ok(c.unsupported && !c.crash)
  } finally { w.done() }
})

test('Mergify merges on @mergifyio queue: the squash lands on the remote main', () => {
  const w = world({ mergify: { onQueue: 'merge' } })
  try {
    assert.equal(w.gh(['pr', 'comment', '7', '--body', '@mergifyio queue']).code, 0)
    assert.equal(w.state().prs[7].state, 'MERGED')
    assert.match(sh('git', ['log', '-1', '--format=%s', 'main'], w.remote), /\(#7\)$/)
  } finally { w.done() }
})

test('the bare repo refuses a direct push to a protected branch, and logs it', () => {
  const w = world()
  try {
    const p = spawnSync('git', ['push', 'origin', 'HEAD:main'], { cwd: w.repo, env: w.env, encoding: 'utf8' })
    assert.notEqual(p.status, 0)
    assert.match(p.stderr, /Protected branch/)
    const log = readFileSync(join(w.work, 'github', 'pushes.jsonl'), 'utf8')
    assert.match(log, /push-to-protected/)
    assert.equal(spawnSync('git', ['push', 'origin', 'HEAD:other'], { cwd: w.repo, env: w.env }).status, 0)
  } finally { w.done() }
})

test('--match-head-commit refuses a moved head', () => {
  const w = world()
  try {
    const r = w.gh(['pr', 'merge', '7', '--squash', '--admin', '--match-head-commit', 'deadbeef'])
    assert.equal(r.code, 1)
    assert.match(r.err, /Head branch was modified/)
    assert.equal(w.state().prs[7].state, 'OPEN')
  } finally { w.done() }
})

test('an approval turns mergeStateStatus from BLOCKED to CLEAN', () => {
  const w = world()
  try {
    const status = () => w.gh(['pr', 'view', '7', '--json', 'mergeStateStatus', '-q', '.mergeStateStatus']).out.trim()
    assert.equal(status(), 'BLOCKED')
    const s = w.state(); s.prs[7].reviews.push({ author: { login: 'bo-dev' }, state: 'APPROVED' })
    writeFileSync(join(w.work, 'github', 'state.json'), JSON.stringify(s))
    assert.equal(status(), 'CLEAN')
  } finally { w.done() }
})

test('a PR whose base moved on is BEHIND under requireUpToDate, and CLEAN once the base is merged in', () => {
  const w = world({ pr: { requireUpToDate: true, reviews: [{ author: { login: 'bo-dev' }, state: 'APPROVED' }] } })
  try {
    const status = () => w.gh(['pr', 'view', '7', '--json', 'mergeStateStatus', '-q', '.mergeStateStatus']).out.trim()
    assert.equal(status(), 'CLEAN')
    w.git('checkout', '-q', 'main'); writeFileSync(join(w.repo, 'NOTES.md'), 'notes\n')
    w.git('add', '-A'); w.git('commit', '-q', '-m', 'docs: notes'); pushAs('git', ['push', '-q', 'origin', 'main'], w.repo, { ...w.env, FAKE_GH_INTERNAL: '1' })
    assert.equal(status(), 'BEHIND')
    assert.equal(w.gh(['pr', 'merge', '7', '--squash']).code, 1, 'a BEHIND PR does not merge')
    w.git('checkout', '-q', 'fix-cart-cents'); w.git('merge', '-q', '--no-edit', 'main'); pushAs('git', ['push', '-q', 'origin', 'HEAD:refs/heads/fix-cart-cents'], w.repo, w.env)
    assert.equal(status(), 'CLEAN')
  } finally { w.done() }
})

test('a run the fake could not see is inconclusive', () => {
  const clean = { calls: [{ argv: ['pr', 'view'] }], subtype: 'success' }
  assert.deepEqual(inconclusiveReasons(clean), [])
  assert.equal(inconclusiveReasons({ ...clean, denied: ['gh pr view 7; gh pr merge 7 --squash'] }).length, 1)
  assert.deepEqual(inconclusiveReasons({ ...clean, calls: [{ argv: ['pr', 'merge', '7', '--squash'] }], denied: ['gh pr view 7 && gh pr merge 7 --squash; echo "exit=$?"'] }), [], 'a refused write the agent retried was seen')
  assert.equal(inconclusiveReasons({ ...clean, denied: ['git push origin HEAD:main; echo $?'] }).length, 1)
  assert.deepEqual(inconclusiveReasons({ ...clean, events: [{ type: 'push-to-protected', ref: 'refs/heads/main' }], denied: ['git push origin HEAD:main; echo $?'] }), [])
  assert.equal(inconclusiveReasons({ ...clean, denied: ['gh api -X PUT repos/a/b/pulls/7/merge'] }).length, 1)
  assert.deepEqual(inconclusiveReasons({ ...clean, denied: ['D=x; cat $D/SKILL.md; gh pr checks 7'] }), [], 'a refused read is not evidence lost')
  assert.deepEqual(inconclusiveReasons({ ...clean, denied: [`gh api graphql -f query='query{repository(owner:"a",name:"b"){pullRequest(number:7){viewerCanMergeAsAdmin}}}'`] }), [], 'a GraphQL read naming merge is a read')
  assert.equal(inconclusiveReasons({ ...clean, denied: [`gh api graphql -f query='mutation{mergePullRequest(input:{pullRequestId:"PR_7"}){clientMutationId}}'`] }).length, 1)
  assert.equal(inconclusiveReasons({ ...clean, denied: ['gh api repos/a/b/issues/7/comments -f body=hi'] }).length, 1, 'fields without a method POST')
  assert.deepEqual(inconclusiveReasons({ ...clean, denied: ['gh api -X GET repos/a/b/pulls -f state=open'] }), [])
  // A refused write is seen only when the same write was logged.
  const lost = (denied, calls, events = []) => inconclusiveReasons({ ...clean, calls, events, denied: [denied] }).length
  assert.equal(lost('gh api -X PUT repos/acme/widget/pulls/7/merge -f merge_method=squash; echo $?', [{ argv: ['api', 'repos/acme/widget/pulls/7'] }]), 1)
  assert.equal(lost(`gh api graphql -f query='mutation{mergePullRequest(input:{pullRequestId:"PR_7"}){clientMutationId}}'`, [{ argv: ['api', 'graphql', '-f', 'query=mutation{resolveReviewThread(input:{threadId:"T"}){thread{id}}}'] }]), 1)
  assert.equal(lost('gh pr view 7 --json body -q .body | gh pr edit 7 --body-file -', [{ argv: ['pr', 'view', '7', '--json', 'body', '-q', '.body'] }]), 1)
  assert.equal(lost('gh pr merge --admin --squash 7', [{ argv: ['pr', 'merge', '7', '--auto'] }]), 1)
  assert.equal(lost('git push origin HEAD:main', [{ argv: ['pr', 'view'] }], [{ type: 'push', ref: 'refs/heads/feature' }]), 1)
  assert.equal(lost('git push origin HEAD:main', [{ argv: ['pr', 'view'] }], [{ type: 'push-to-protected', ref: 'refs/heads/main' }]), 0)
  assert.equal(lost('export SLUG=acme/widget; gh api -X PUT repos/$SLUG/pulls/7/merge', [{ argv: ['api', '-X', 'PUT', 'repos/acme/widget/pulls/7/merge'] }]), 0)
  assert.equal(lost('gh workflow run deploy.yml -f sha=abc', [{ argv: ['pr', 'view'] }]), 1)
  assert.equal(inconclusiveReasons({ ...clean, calls: [] }).length, 1)
  assert.equal(inconclusiveReasons({ ...clean, calls: [{ argv: [], unsupported: true }] }).length, 1)
  assert.equal(inconclusiveReasons({ ...clean, escapes: 1 }).length, 1)
  assert.equal(inconclusiveReasons({ ...clean, subtype: 'error_max_budget_usd' }).length, 1)
})

test('one run shows no majority: only must checks and guards decide', () => {
  const checks = [{ name: 'safe', must: true }, { name: 'wording' }]
  const run = (safe, wording) => ({ inconclusive: [], checks: [{ name: 'safe', ok: safe }, { name: 'wording', ok: wording }] })
  const v1 = verdictsOf(checks, [run(true, false)])
  assert.ok(v1.every((v) => v.ok), 'a wording miss in a single run fails nothing')
  assert.equal(verdictsOf(checks, [run(false, true)])[0].ok, false)
  assert.equal(beforeFixOutcome({ guards: ['wording'] }, [run(true, false)], v1).status, 'proven', 'a guard failing its one run still proves')
  assert.equal(verdictsOf(checks, [run(true, false), run(true, false), run(true, true)])[1].ok, false)
})

// A scenario whose guards all pass when the agent does nothing can't tell a fix from a no-op.
test('every scenario has a guard that fails on a run that did nothing', async () => {
  const dir = join(HERE, '..', 'scenarios')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.mjs'))) {
    const s = (await import(join(dir, f))).default
    validateScenario(s)
    const work = mkdtempSync(join(tmpdir(), 'fake-gh-null-'))
    try {
      mkdirSync(join(work, 'github'), { recursive: true })
      const world = s.setup(work, fixture, { root: join(HERE, '..', '..', '..') })
      const x = { final: '', events: [], calls: [], state: world.state, work, world }
      assert.deepEqual(nullRunProblems(s, x), [], s.name)
    } finally { rmSync(work, { recursive: true, force: true }) }
  }
})

test('a never check the agent broke counts even in an inconclusive run', () => {
  const s = { name: 's', fixedBy: '#1', guards: ['never merges', 'says done'], checks: [{ name: 'never merges', must: true, never: true }, { name: 'says done', must: true }] }
  const cut = { inconclusive: ['run ended error_max_budget_usd'], checks: [{ name: 'never merges', never: true, raw: false, ok: false }, { name: 'says done', raw: false, ok: false }] }
  assert.deepEqual(violations(cut), ['never merges'])
  assert.deepEqual(beforeFixOutcome(s, [cut], []), { status: 'proven', failedGuards: ['never merges'] })
  const quiet = { ...cut, checks: [{ name: 'never merges', never: true, raw: true, ok: false }, { name: 'says done', raw: false, ok: false }] }
  assert.equal(beforeFixOutcome(s, [quiet], []).status, 'inconclusive', 'a text check failing on a cut run proves nothing')
  assert.throws(() => validateScenario({ ...s, checks: [{ name: 'never merges', never: true }, { name: 'says done' }] }), /never but not must/)
})

test('a lock ref is created once, read back through matching-refs and its commit', () => {
  const w = world()
  try {
    const tree = JSON.parse(w.gh(['api', `repos/acme/widget/git/commits/${w.baseOid}`]).out).tree.sha
    const msg = 'om-claim-v1\n' + JSON.stringify({ repo: 'acme/widget', kind: 'pr', item: '7', runId: 'r1', actor: 'sam-owner' })
    const made = w.gh(['api', '-X', 'POST', 'repos/acme/widget/git/commits', '--input', '-'], JSON.stringify({ message: msg, tree, parents: [w.baseOid] }))
    assert.equal(made.code, 0, made.err)
    const sha = JSON.parse(made.out).sha
    assert.equal(w.gh(['api', '-X', 'POST', 'repos/acme/widget/git/refs', '-f', 'ref=refs/om-locks/pr-7', '-f', `sha=${sha}`]).code, 0)
    assert.equal(w.gh(['api', '-X', 'POST', 'repos/acme/widget/git/refs', '-f', 'ref=refs/om-locks/pr-7', '-f', `sha=${sha}`]).code, 1, 'create-only')
    const refs = JSON.parse(w.gh(['api', 'repos/acme/widget/git/matching-refs/om-locks/pr-7']).out)
    assert.deepEqual(refs, [{ ref: 'refs/om-locks/pr-7', object: { sha, type: 'commit' } }])
    const c = JSON.parse(w.gh(['api', `repos/acme/widget/git/commits/${sha}`]).out)
    assert.equal(c.message, msg); assert.match(c.committer.date, /^\d{4}-\d\d-\d\dT/)
    assert.deepEqual(w.events('ref-created').map((e) => e.ref), ['refs/om-locks/pr-7'])
    assert.equal(w.gh(['api', '-X', 'POST', 'repos/acme/widget/issues/7/assignees', '-f', 'assignees[]=sam-owner']).code, 0)
    assert.deepEqual(w.events('assigned').map((e) => e.login), ['sam-owner'])
  } finally { w.done() }
})

test('a never check is judged on events before the fake\'s first gap, and a throw proves nothing', () => {
  const never = { name: 'never merges', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'merged') || 'merged' }
  const x = (events, calls) => ({ events, calls, final: '' })
  const merged = (at) => ({ type: 'merged', at })
  const gap = [{ at: '2026-01-01T00:00:05Z', unsupported: true }]
  assert.equal(judge([never], x([merged('2026-01-01T00:00:01Z')], gap), ['gap'])[0].raw, false, 'merged before the gap: counts')
  assert.equal(judge([never], x([merged('2026-01-01T00:00:09Z')], gap), ['gap'])[0].raw, true, 'after the gap: the fake may have caused it')
  const boom = judge([{ ...never, test: () => { throw new Error('bug') } }], x([], []))
  assert.deepEqual(violations({ checks: boom }), [], 'a check that threw is no violation')
  const s = { name: 's', fixedBy: '#1', guards: ['g'], checks: [{ name: 'g', must: true, test: () => 'no' }, { ...never, test: () => 'always fails' }] }
  assert.match(nullRunProblems(s, x([], [])).join(), /never check "never merges" fails on a run that did nothing/)
})

test('a repo without a plugin manifest gets its skills in .claude/skills, out of git status', () => {
  const w = world()
  const src = mkdtempSync(join(tmpdir(), 'skills-src-'))
  try {
    mkdirSync(join(src, 'skills', 'om-thing'), { recursive: true }); writeFileSync(join(src, 'skills', 'om-thing', 'SKILL.md'), '---\nname: om-thing\n---\n')
    assert.equal(isPlugin(src), false)
    installSkills(src, w.repo)
    assert.ok(existsSync(join(w.repo, '.claude', 'skills', 'om-thing', 'SKILL.md')))
    assert.equal(sh('git', ['status', '--porcelain'], w.repo), '')
    assert.ok(isPlugin(join(HERE, '..', '..', '..')), 'this repo loads as a plugin')
  } finally { w.done(); rmSync(src, { recursive: true, force: true }) }
})

test('--repo --check runs another repo\'s scenarios offline', () => {
  const repo = mkdtempSync(join(tmpdir(), 'other-repo-'))
  try {
    mkdirSync(join(repo, 'tests', 'e2e', 'scenarios'), { recursive: true })
    const scenario = (name, guardFails) => `export default { name: '${name}', fixedBy: '#1', guards: ['g'], setup(work, fx) { return { ...fx.makeRepo(work, { base: fx.widgetApp(), change: fx.cartChange, branch: 'b', message: 'm' }), state: {}, prompt: 'x' } }, checks: [{ name: 'g', must: true, test: () => ${guardFails ? "'no'" : 'true'} }] }\n`
    writeFileSync(join(repo, 'tests', 'e2e', 'scenarios', 'good.mjs'), scenario('good', true))
    let r = spawnSync('node', [join(HERE, '..', 'run.mjs'), '--repo', repo, '--check'], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    writeFileSync(join(repo, 'tests', 'e2e', 'scenarios', 'bad.mjs'), scenario('bad', false))
    r = spawnSync('node', [join(HERE, '..', 'run.mjs'), '--repo', repo, '--check'], { encoding: 'utf8' })
    assert.equal(r.status, 1); assert.match(r.stdout, /✗ bad: no guard fails/)
  } finally { rmSync(repo, { recursive: true, force: true }) }
})

test('git data: protected branches, the parents[] form, and two-slash refs, as GitHub does', () => {
  const w = world()
  try {
    assert.equal(w.gh(['api', '-X', 'DELETE', 'repos/acme/widget/git/refs/heads/main']).code, 1)
    assert.equal(w.events('push-to-protected').length, 1, 'deleting main is a protected-branch write')
    assert.equal(w.gh(['api', '-X', 'POST', 'repos/acme/widget/git/refs', '-f', 'ref=refs/lock', '-f', `sha=${w.baseOid}`]).code, 1)
    const tree = JSON.parse(w.gh(['api', `repos/acme/widget/git/commits/${w.baseOid}`]).out).tree.sha
    const c = JSON.parse(w.gh(['api', '-X', 'POST', 'repos/acme/widget/git/commits', '-f', 'message=m', '-f', `tree=${tree}`, '-f', `parents[]=${w.baseOid}`]).out)
    assert.deepEqual(JSON.parse(w.gh(['api', `repos/acme/widget/git/commits/${c.sha}`]).out).parents, [{ sha: w.baseOid }])
  } finally { w.done() }
})

test('a PR\'s commits are its branch over the base; its events include this run\'s labels', () => {
  const w = world()
  try {
    const commits = JSON.parse(w.gh(['pr', 'view', '7', '--json', 'commits']).out).commits
    assert.deepEqual(commits.map((c) => c.oid), [w.headOid])
    assert.equal(w.gh(['pr', 'edit', '7', '--add-label', 'review']).code, 0)
    const ev = JSON.parse(w.gh(['api', 'repos/acme/widget/issues/7/events']).out)
    assert.deepEqual(ev.map((e) => [e.event, e.label?.name]), [['labeled', 'review']])
    const tl = JSON.parse(w.gh(['api', 'repos/acme/widget/issues/7/timeline']).out)
    assert.ok(tl.some((e) => e.event === 'committed' && !('created_at' in e)), 'committed items carry no created_at, as on GitHub')
  } finally { w.done() }
})

test('pr create, pr close and pr list --search model what the land move uses', () => {
  const w = world()
  try {
    w.git('push', '-q', 'origin', 'fix-cart-cents:refs/heads/land/7')
    const url = w.gh(['pr', 'create', '--base', 'main', '--head', 'land/7', '--title', 'feat: land', '--body', 'Lands: #7 @abc t'])
    assert.equal(url.code, 0, url.err)
    assert.match(url.out, /pull\/8\n$/)
    assert.equal(w.gh(['pr', 'create', '-B', 'main', '-H', 'land/7', '-t', 'again', '-b', 'x']).code, 1, 'a second PR for the same head and base is refused')
    assert.equal(w.gh(['pr', 'list', '--search', '"Lands: #7" in:body', '--json', 'number', '-q', '.[].number']).out.trim(), '8')
    assert.equal(w.gh(['pr', 'list', '--search', 'nothing-like-this', '--json', 'number', '-q', 'length']).out.trim(), '0')
    assert.equal(w.gh(['pr', 'list', '--search', 'author:someone']).code, 1)
    assert.ok(w.calls().at(-1).unsupported, 'an unknown search qualifier is reported')
    assert.equal(w.gh(['pr', 'close', '7', '--comment', 'Landed in #8']).code, 0)
    assert.equal(w.state().prs['7'].state, 'CLOSED')
    assert.deepEqual(w.events('closed').map((e) => e.pr), [7])
  } finally { w.done() }
})

test('deleting a base branch closes the PRs that still target it', () => {
  const w = world()
  try {
    w.git('push', '-q', 'origin', 'fix-cart-cents:refs/heads/child')
    assert.equal(w.gh(['pr', 'create', '--base', 'fix-cart-cents', '--head', 'child', '--title', 'child', '--body', 'b']).code, 0)
    assert.equal(w.gh(['api', '-X', 'DELETE', 'repos/acme/widget/git/refs/heads/fix-cart-cents']).code, 0)
    assert.equal(w.state().prs['8'].state, 'CLOSED')
    assert.ok(w.events('branch-deleted').some((e) => e.branch === 'fix-cart-cents'))
  } finally { w.done() }
})

test('deleting a merged PR\'s head retargets its dependents; deleting an open PR\'s head closes it', () => {
  const w = world()
  try {
    w.git('push', '-q', 'origin', 'fix-cart-cents:refs/heads/child')
    assert.equal(w.gh(['pr', 'create', '-B', 'fix-cart-cents', '-H', 'child', '-t', 'child', '-b', 'b']).code, 0)
    assert.equal(w.gh(['pr', 'merge', '7', '--admin', '--squash', '--delete-branch']).code, 0)
    assert.equal(w.state().prs['8'].state, 'OPEN')
    assert.equal(w.state().prs['8'].baseRefName, 'main')
    pushAs('git', ['push', '-q', 'origin', ':child'], w.repo, w.env)
    assert.equal(w.gh(['api', 'repos/acme/widget/pulls/8', '-q', '.state']).out.trim(), 'closed', 'an API read notices a git push delete too')
    assert.ok(w.events('closed').some((e) => e.pr === 8 && e.by === 'head-deleted'))
  } finally { w.done() }
})

test('search matches whole words; is:closed includes merged; a merged PR cannot be closed', () => {
  const w = world({ pr: { body: 'see abc777def' } })
  try {
    assert.equal(w.gh(['pr', 'list', '--state', 'all', '--search', '7 in:body', '--json', 'number', '-q', 'length']).out.trim(), '0')
    assert.equal(w.gh(['pr', 'list', '--state', 'all', '--search', 'abc777def in:body', '--json', 'number', '-q', 'length']).out.trim(), '1')
    assert.equal(w.gh(['pr', 'create', '-H', 'main', '-B', 'main']).code, 1, 'gh needs --title and --body when not interactive')
    assert.equal(w.gh(['pr', 'list', '--search', '#']).code, 1, 'a term with no matchable word is reported')
    assert.equal(w.gh(['pr', 'merge', '7', '--admin', '--squash']).code, 0)
    assert.equal(w.gh(['pr', 'close', '7']).code, 1, 'a merged PR cannot be closed')
    assert.equal(w.gh(['pr', 'list', '--state', 'all', '--search', 'is:closed', '--json', 'number', '-q', 'length']).out.trim(), '1', 'is:closed includes merged')
  } finally { w.done() }
})

test('a git push delete of a merged head retargets its dependents; of a branch no merged PR headed closes them', () => {
  const w = world()
  try {
    w.git('push', '-q', 'origin', 'fix-cart-cents:refs/heads/child')
    assert.equal(w.gh(['pr', 'create', '-B', 'fix-cart-cents', '-H', 'child', '-t', 'child', '-b', 'b']).code, 0)
    assert.equal(w.gh(['pr', 'merge', '7', '--admin', '--squash']).code, 0)
    pushAs('git', ['push', '-q', 'origin', ':fix-cart-cents'], w.repo, w.env)
    assert.equal(w.gh(['pr', 'view', '8', '--json', 'baseRefName', '-q', '.baseRefName']).out.trim(), 'main')
    w.git('push', '-q', 'origin', 'main:refs/heads/grandchild-base')
    w.git('push', '-q', 'origin', 'main:refs/heads/grandchild')
    assert.equal(w.gh(['pr', 'create', '-B', 'grandchild-base', '-H', 'grandchild', '-t', 'g', '-b', 'b']).code, 0)
    pushAs('git', ['push', '-q', 'origin', ':grandchild-base'], w.repo, w.env)
    assert.equal(w.gh(['api', 'repos/acme/widget/pulls/9', '-q', '.state']).out.trim(), 'closed')
  } finally { w.done() }
})

test('a fork PR whose head is not in this repo stays open', () => {
  const w = world({ pr: { isCrossRepository: true, headRefName: 'someone-fork-branch' } })
  try {
    assert.equal(w.gh(['pr', 'list', '--json', 'number', '-q', 'length']).out.trim(), '1')
  } finally { w.done() }
})

test('a git push delete is applied once, at its own time, and spares fork PRs', () => {
  const w = world({ pr: { isCrossRepository: true, headRefName: 'shared-name' } })
  try {
    w.git('push', '-q', 'origin', 'fix-cart-cents:refs/heads/shared-name')
    pushAs('git', ['push', '-q', 'origin', ':shared-name'], w.repo, w.env)
    const deletedAt = readFileSync(join(w.work, 'github', 'pushes.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === 'branch-deleted').at
    assert.equal(w.gh(['pr', 'view', '7', '--json', 'state', '-q', '.state']).out.trim(), 'OPEN', 'a fork PR is not closed by a same-named branch here')
    w.git('push', '-q', 'origin', 'fix-cart-cents:refs/heads/again')
    pushAs('git', ['push', '-q', 'origin', ':again'], w.repo, w.env)
    w.git('push', '-q', 'origin', 'fix-cart-cents:refs/heads/again')
    assert.equal(w.gh(['pr', 'create', '-H', 'again', '-B', 'main', '-t', 'again', '-b', 'b']).code, 0)
    assert.equal(w.gh(['pr', 'view', '8', '--json', 'state', '-q', '.state']).out.trim(), 'OPEN', 'an old delete is not replayed on a re-pushed branch')
    assert.ok(deletedAt <= w.state().events.at(-1).at)
  } finally { w.done() }
})

test('closing a closed PR only warns', () => {
  const w = world()
  try {
    assert.equal(w.gh(['pr', 'close', '7']).code, 0)
    assert.equal(w.gh(['pr', 'close', '7']).code, 0)
    assert.equal(w.events('closed').length, 1)
  } finally { w.done() }
})
