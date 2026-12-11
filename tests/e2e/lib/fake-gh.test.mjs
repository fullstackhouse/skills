// The fake is what every scenario's verdict rests on, so it is tested on its own:
// `node --test tests/e2e/lib/*.test.mjs`. No API key, no model; a few seconds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeRepo, widgetApp, cartChange, baseState, sh } from './fixture.mjs'
import { inconclusiveReasons, validateScenario } from './verdict.mjs'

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
    ...r, work, gh, ghAsync,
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

test('api fills {owner}/{repo} from the current repo', () => {
  const w = world()
  try {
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

test('a run the fake could not see is inconclusive', () => {
  const clean = { calls: [{ argv: ['pr', 'view'] }], subtype: 'success' }
  assert.deepEqual(inconclusiveReasons(clean), [])
  assert.equal(inconclusiveReasons({ ...clean, calls: [] }).length, 1)
  assert.equal(inconclusiveReasons({ ...clean, calls: [{ argv: [], unsupported: true }] }).length, 1)
  assert.equal(inconclusiveReasons({ ...clean, escapes: 1 }).length, 1)
  assert.equal(inconclusiveReasons({ ...clean, subtype: 'error_max_budget_usd' }).length, 1)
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
      const world = s.setup(work)
      const x = { final: '', events: [], calls: [], state: world.state, work, world }
      const failing = s.checks.filter((c) => s.guards.includes(c.name) && c.test(x) !== true)
      assert.ok(failing.length, `${s.name}: no guard fails on a null run`)
    } finally { rmSync(work, { recursive: true, force: true }) }
  }
})
