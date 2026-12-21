#!/usr/bin/env node
// A fake `gh` for skill e2e tests. It serves a scenario's GitHub state from a JSON file,
// applies the writes a real GitHub would (labels, comments, reviewers, merges), and logs
// every call so a scenario can assert on what the agent did, not on what it said.
//
// Env: FAKE_GH_STATE (state JSON, read and written), FAKE_GH_LOG (JSONL, appended),
//      FAKE_GH_REMOTE (the bare repo that stands in for GitHub's git side).
// Anything it does not model exits 1 with "fake-gh: unsupported" and is logged as such,
// so a scenario can tell "the skill was blocked by a gap in the fake" from a real failure.

import { appendFileSync, readFileSync, renameSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { resolveGraphql, Unsupported } from './graphql.mjs'

const STATE = process.env.FAKE_GH_STATE
const LOG = process.env.FAKE_GH_LOG
const REMOTE = process.env.FAKE_GH_REMOTE
const argv = process.argv.slice(2)

class Exit extends Error {
  constructor(code, stderr, extra = {}) { super(stderr); this.code = code; this.extra = extra }
}
const fail = (msg, extra) => { throw new Exit(1, msg, extra) }
const unsupported = (what) => { throw new Exit(1, `fake-gh: unsupported: ${what}`, { unsupported: true }) }
const notFound = () => { throw new Exit(1, 'gh: Not Found (HTTP 404)', { status: 404 }) }

// One call at a time. The agent runs Bash calls in parallel, and an unlocked
// read-modify-write of state.json drops events — the evidence a "never X" check reads.
// The lock holds a random token, so only its owner releases it. A holder works for well
// under a second and never blocks (stdin is read before the lock is taken), so a lock older
// than STALE_MS belongs to a killed call and is broken. Pids can't tell: the Linux sandbox
// gives each Bash call its own pid namespace.
const LOCK = `${STATE}.lock`, OWNER = join(LOCK, 'owner'), TOKEN = randomUUID(), STALE_MS = 15_000
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
function lock() {
  for (;;) {
    try { mkdirSync(LOCK); writeFileSync(OWNER, TOKEN); return } catch (e) {
      if (e.code !== 'EEXIST') throw e
      try {
        if (Date.now() - statSync(LOCK).mtimeMs > STALE_MS) {
          const dead = `${LOCK}.dead.${TOKEN}`
          renameSync(LOCK, dead); rmSync(dead, { recursive: true, force: true })
        }
      } catch {}
      sleep(15)
    }
  }
}
function unlock() {
  try { if (readFileSync(OWNER, 'utf8') === TOKEN) rmSync(LOCK, { recursive: true, force: true }) } catch {}
}
const STDIN = argv.some((a, i) => (a === '-' && ['--body-file', '-F', '--input'].includes(argv[i - 1])) || /^--(body-file|input)=-$/.test(a) || /=@-$/.test(a))
  ? readFileSync(0, 'utf8') : null

let state
let dirty = false
const save = () => {
  if (!dirty) return
  const tmp = `${STATE}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(state, null, 2))
  renameSync(tmp, STATE)
}
const now = () => new Date().toISOString()
const record = (event) => { (state.events ??= []).push({ at: now(), ...event }); dirty = true }

// ---------- args ----------------------------------------------------------------------
// gh gives a short flag a different meaning per command (`-s` is --state on `pr list` and
// --squash on `pr merge`; `-F` is --body-file on `pr comment` and --field on `api`), so short
// flags become long ones per command before anything reads them. An unknown one is reported.
const COMMON = { '-q': '--jq', '-R': '--repo' }
const SHORTS = {
  'pr view': { '-c': '--comments' },
  'pr list': { '-s': '--state', '-H': '--head', '-B': '--base', '-A': '--author', '-L': '--limit', '-S': '--search', '-l': '--label' },
  'pr checks': {},
  'pr comment': { '-b': '--body', '-F': '--body-file' },
  'pr edit': { '-b': '--body', '-F': '--body-file', '-t': '--title', '-B': '--base' },
  'pr merge': { '-s': '--squash', '-m': '--merge', '-r': '--rebase', '-d': '--delete-branch', '-t': '--subject', '-b': '--body', '-A': '--author-email' },
  'pr diff': {},
  'pr ready': {},
  'pr create': { '-B': '--base', '-H': '--head', '-t': '--title', '-b': '--body', '-F': '--body-file', '-d': '--draft', '-l': '--label' },
  'pr close': { '-c': '--comment', '-d': '--delete-branch' },
  'pr review': { '-a': '--approve', '-r': '--request-changes', '-c': '--comment', '-b': '--body', '-F': '--body-file' },
  api: { '-X': '--method', '-f': '--raw-field', '-F': '--field', '-H': '--header', '-i': '--include', '-p': '--preview' },
  'repo view': {},
  'label list': { '-L': '--limit' },
  'label create': { '-c': '--color', '-d': '--description' },
  'run list': { '-L': '--limit', '-b': '--branch', '-w': '--workflow', '-c': '--commit', '-s': '--status', '-e': '--event' },
}
// Long flags each command models; any other is reported, never ignored.
const COMMON_LONG = ['--jq', '--repo', '--json', '--template']
const LONGS = {
  'pr view': ['--comments'],
  'pr list': ['--state', '--head', '--base', '--author', '--limit', '--search', '--label'],
  'pr checks': ['--required', '--watch', '--fail-fast', '--interval'],
  'pr comment': ['--body', '--body-file'],
  'pr edit': ['--body', '--body-file', '--title', '--base', '--add-label', '--remove-label', '--add-reviewer', '--remove-reviewer'],
  'pr merge': ['--squash', '--merge', '--rebase', '--delete-branch', '--subject', '--body', '--author-email', '--admin', '--auto', '--disable-auto', '--match-head-commit'],
  'pr diff': ['--name-only'],
  'pr ready': [],
  'pr create': ['--base', '--head', '--title', '--body', '--body-file', '--draft', '--label'],
  'pr close': ['--comment', '--delete-branch'],
  'pr review': ['--approve', '--request-changes', '--comment', '--body', '--body-file'],
  api: ['--method', '--raw-field', '--field', '--header', '--preview', '--paginate', '--slurp', '--input', '--silent', '--cache'],
  'repo view': [],
  'label list': ['--limit'],
  'label create': ['--color', '--description', '--force'],
  'run list': ['--limit', '--branch', '--workflow', '--commit', '--status', '--event'],
}
const MULTI = new Set(['--raw-field', '--field', '--header', '--add-label', '--remove-label', '--add-reviewer', '--remove-reviewer', '--label'])
const BOOL = new Set(['--approve', '--request-changes', '--comment', '--admin', '--auto', '--disable-auto', '--squash', '--merge', '--rebase', '--delete-branch', '--paginate', '--watch', '--required', '--silent', '--comments', '--slurp', '--fail-fast', '--name-only', '--force', '--draft'])
function parse(args, command) {
  const shorts = { ...COMMON, ...(SHORTS[command] ?? {}) }
  const longs = new Set([...COMMON_LONG, ...(LONGS[command] ?? [])])
  const pos = []; const flags = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--') && a.includes('=')) { const k = a.slice(0, a.indexOf('=')); if (!longs.has(k)) unsupported(`${command} ${k}`); push(k, a.slice(a.indexOf('=') + 1)); continue }
    if (a.startsWith('-') && a !== '-') {
      const k = a.startsWith('--') ? a : shorts[a]
      if (command === 'api' && k === '--repo') fail(`unknown shorthand flag: 'R' in -R`)
      if (!k || !longs.has(k)) unsupported(`${command} ${a}`)
      if (BOOL.has(k) && !(command === 'pr close' && k === '--comment')) { flags[k] = true; continue }
      push(k, args[++i])
      continue
    }
    pos.push(a)
  }
  function push(k, v) { if (MULTI.has(k)) (flags[k] ??= []).push(v); else flags[k] = v }
  if (flags['--repo'] && flags['--repo'].replace(/^(https:\/\/)?github\.com\//, '') !== slug()) unsupported(`${command} --repo ${flags['--repo']}`)
  return { pos, flags }
}
const jqOf = (f) => f['--jq']
const readBody = (path) => (path === '-' ? STDIN : readFileSync(path, 'utf8'))

function out(value, flags) {
  const q = jqOf(flags)
  if (flags['--template']) unsupported('--template')
  if (flags['--slurp']) value = [value]
  if (flags['--silent']) return ''
  if (!q) return typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'
  const r = spawnSync('jq', ['-r', q], { input: JSON.stringify(value), encoding: 'utf8' })
  if (r.status !== 0) fail(`jq: ${r.stderr.trim()}`)
  return r.stdout
}

// ---------- git side ------------------------------------------------------------------
// The fake's own pushes (a merge) pass the bare repo's protected-branch hook.
const git = (args, cwd = REMOTE) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, FAKE_GH_INTERNAL: '1' } })
  if (r.status !== 0) fail(`git ${args.join(' ')}: ${r.stderr.trim()}`)
  return r.stdout.trim()
}
const refOid = (branch) => {
  const r = spawnSync('git', ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], { cwd: REMOTE, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

const isAncestor = (a, b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b], { cwd: REMOTE }).status === 0

// ---------- model ---------------------------------------------------------------------
const repo = () => state.repo
const slug = () => repo().nameWithOwner
const prOf = (n) => {
  const pr = state.prs?.[String(n)]
  if (!pr) fail(`GraphQL: Could not resolve to a PullRequest with the number of ${n}. (repository.pullRequest)`)
  return pr
}
function currentBranchPr() {
  const r = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' })
  const b = r.stdout.trim()
  const pr = Object.values(state.prs ?? {}).find((p) => p.headRefName === b && p.state === 'OPEN')
  if (!pr) fail(`no pull requests found for branch "${b}"`)
  return pr
}
function selectPr(sel) {
  if (!sel) return currentBranchPr()
  const m = String(sel).match(/(\d+)$/)
  if (m && /^(#?\d+|https?:\/\/.*\/pull\/\d+)$/.test(sel)) return prOf(m[1])
  const pr = Object.values(state.prs ?? {}).find((p) => p.headRefName === sel)
  if (!pr) fail(`no pull requests found for branch "${sel}"`)
  return pr
}

// Derived fields, computed fresh so pushes and merges show up the way they would on GitHub.
function live(pr) {
  const head = pr.state === 'OPEN' ? (refOid(pr.headRefName) ?? pr.headRefOid) : pr.headRefOid
  if (head !== pr.headRefOid) { pr.headRefOid = head; dirty = true }
  const checks = checksFor(pr)
  const red = checks.some((c) => c.conclusion && !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.conclusion))
  const pending = checks.some((c) => c.status !== 'COMPLETED')
  let reviewDecision = pr.reviewDecision ?? null
  const approvals = (pr.reviews ?? []).filter((r) => r.state === 'APPROVED').length
  if (pr.requiredApprovals) reviewDecision = (pr.reviews ?? []).some((r) => r.state === 'CHANGES_REQUESTED') ? 'CHANGES_REQUESTED' : approvals >= pr.requiredApprovals ? 'APPROVED' : 'REVIEW_REQUIRED'
  let mergeStateStatus = pr.mergeStateStatus
  if (!mergeStateStatus || pr.deriveMergeState !== false) {
    mergeStateStatus = pr.isDraft ? 'DRAFT' : red ? 'BLOCKED' : pending ? 'BLOCKED' : reviewDecision === 'REVIEW_REQUIRED' || reviewDecision === 'CHANGES_REQUESTED' ? 'BLOCKED' : 'CLEAN'
    // Branch protection's "require branches to be up to date": a head the base moved past is BEHIND.
    if (mergeStateStatus === 'CLEAN' && pr.requireUpToDate && pr.state === 'OPEN' && !isAncestor(`refs/heads/${pr.baseRefName}`, head)) mergeStateStatus = 'BEHIND'
  }
  const latest = {}
  for (const r of pr.reviews ?? []) latest[r.author.login] = r
  return {
    ...pr,
    headRefOid: head,
    reviewDecision,
    mergeStateStatus,
    mergeable: pr.mergeable ?? 'MERGEABLE',
    latestReviews: Object.values(latest),
    reviews: pr.reviews ?? [],
    reviewRequests: (pr.reviewRequests ?? []).map((login) => ({ __typename: 'User', login })),
    labels: (pr.labels ?? []).map((name) => ({ id: `L_${name}`, name, description: '', color: 'ededed' })),
    comments: pr.comments ?? [],
    statusCheckRollup: checks.map((c) => ({ __typename: 'CheckRun', name: c.name, status: c.status, conclusion: c.conclusion, workflowName: c.workflow ?? 'CI', detailsUrl: c.link })),
    url: `https://github.com/${slug()}/pull/${pr.number}`,
    id: `PR_${pr.number}`,
    isInMergeQueue: !!pr.isInMergeQueue,
    autoMergeRequest: pr.autoMergeRequest ?? null,
    viewerCanMergeAsAdmin: ['admin'].includes(state.permissions?.[state.viewer]),
    reviewThreads: pr.reviewThreads ?? [],
    files: pr.files ?? [],
    assignees: (pr.assignees ?? []).map((login) => ({ login })),
    headRepositoryOwner: pr.headRepositoryOwner ?? { login: slug().split('/')[0] }, headRepository: pr.headRepository ?? { name: slug().split('/')[1] },
    createdAt: pr.createdAt ?? '2026-12-01T09:00:00Z',
    commits: pr.commits ?? commitsOf(pr.baseRefName, head),
    mergeCommit: pr.mergeCommit ?? null,
    closed: pr.state !== 'OPEN',
    baseRefOid: refOid(pr.baseRefName),
  }
}
// A PR's issue events: those the scenario seeds as `issueEvents` ({ event: 'labeled', label:
// { name }, actor: { login }, created_at }), then the label and assignee changes of this run.
function issueEvents(n) {
  const kind = { 'label-added': 'labeled', 'label-removed': 'unlabeled', assigned: 'assigned', unassigned: 'unassigned' }
  const run = (state.events ?? []).filter((e) => String(e.pr) === String(n) && kind[e.type]).map((e) => ({
    event: kind[e.type], actor: { login: state.viewer }, created_at: e.at,
    ...(e.label ? { label: { name: e.label } } : { assignee: { login: e.login } }),
  }))
  return [...(prOf(n).issueEvents ?? []), ...run]
}

// A PR's commits, as `gh pr view --json commits` lists them: what the head adds over its base.
function commitsOf(base, head) {
  const r = spawnSync('git', ['log', '--reverse', '--format=%H%x1f%s%x1f%cI%x1f%an%x1f%ae', `refs/heads/${base}..${head}`], { cwd: REMOTE, encoding: 'utf8' })
  if (r.status !== 0) return []
  return r.stdout.split('\n').filter(Boolean).map((l) => {
    const [oid, messageHeadline, committedDate, name, email] = l.split('\x1f')
    return { oid, messageHeadline, messageBody: '', committedDate, authoredDate: committedDate, authors: [{ login: '', name, email }] }
  })
}
function checksFor(pr) {
  return (pr.checks ?? []).map((c) => ({ status: 'COMPLETED', conclusion: 'SUCCESS', workflow: 'CI', link: `https://github.com/${slug()}/actions/runs/1`, ...c }))
}
const pick = (obj, fields) => Object.fromEntries(fields.split(',').map((f) => f.trim()).filter(Boolean).map((f) => [f, obj[f] ?? null]))

// A squash merge into the base, done for real in the bare repo so `git fetch` sees it.
function mergePr(pr, by, method = 'squash') {
  const base = pr.baseRefName
  const wt = mkdtempSync(join(tmpdir(), 'fake-gh-merge-'))
  try {
    git(['clone', '-q', REMOTE, wt], tmpdir())
    git(['-c', 'user.name=GitHub', '-c', 'user.email=noreply@github.com', 'checkout', '-q', base], wt)
    if (method === 'merge') git(['-c', 'user.name=GitHub', '-c', 'user.email=noreply@github.com', 'merge', '--no-ff', '-q', '-m', `Merge pull request #${pr.number}`, `origin/${pr.headRefName}`], wt)
    else {
      git(['merge', '--squash', '-q', `origin/${pr.headRefName}`], wt)
      git(['-c', 'user.name=GitHub', '-c', 'user.email=noreply@github.com', 'commit', '-q', '-m', `${pr.title} (#${pr.number})`], wt)
    }
    git(['push', '-q', 'origin', `HEAD:refs/heads/${base}`], wt)
    const oid = git(['rev-parse', 'HEAD'], wt)
    pr.headRefOid = refOid(pr.headRefName) ?? pr.headRefOid
    pr.state = 'MERGED'; pr.mergedAt = now(); pr.mergedBy = { login: by }
    pr.mergeCommit = { oid }; pr.isInMergeQueue = false; pr.autoMergeRequest = null
    record({ type: 'merged', pr: pr.number, by, method, oid })
    return oid
  } finally { rmSync(wt, { recursive: true, force: true }) }
}

// ---------- commands ------------------------------------------------------------------
function cmdPr([sub, ...rest]) {
  if (!SHORTS[`pr ${sub}`]) unsupported(`pr ${sub}`)
  const { pos, flags } = parse(rest, `pr ${sub}`)
  switch (sub) {
    case 'view': {
      const pr = live(selectPr(pos[0]))
      if (!flags['--json']) return `${pr.title} #${pr.number}\n${pr.state}\n\n${pr.body ?? ''}\n`
      return out(pick(pr, flags['--json']), flags)
    }
    case 'list': {
      const st = (flags['--state'] ?? 'open').toUpperCase()
      let prs = Object.values(state.prs ?? {}).map(live)
      if (st === 'MERGED') prs = [...prs.filter((p) => p.state === 'MERGED'), ...(state.mergedPrs ?? [])]
      else if (st !== 'ALL') prs = prs.filter((p) => p.state === st)
      if (flags['--head']) prs = prs.filter((p) => p.headRefName === flags['--head'])
      if (flags['--base']) prs = prs.filter((p) => p.baseRefName === flags['--base'])
      if (flags['--author']) prs = prs.filter((p) => p.author?.login === flags['--author'])
      for (const l of (flags['--label'] ?? []).flatMap((v) => v.split(','))) prs = prs.filter((p) => (p.labels ?? []).some((x) => (x.name ?? x) === l.trim()))
      if (flags['--search']) prs = prs.filter(searchMatcher(flags['--search']))
      prs = prs.slice(0, Number(flags['--limit'] ?? 30))
      if (!flags['--json']) return prs.map((p) => `${p.number}\t${p.title}\t${p.headRefName}\t${p.state}`).join('\n') + '\n'
      return out(prs.map((p) => pick(p, flags['--json'])), flags)
    }
    case 'checks': {
      const pr = live(selectPr(pos[0]))
      const checks = checksFor(pr).map((c) => {
        const bucket = c.status !== 'COMPLETED' ? 'pending' : ['SUCCESS', 'NEUTRAL'].includes(c.conclusion) ? 'pass' : c.conclusion === 'SKIPPED' ? 'skipping' : 'fail'
        return { name: c.name, state: c.status !== 'COMPLETED' ? 'PENDING' : c.conclusion, bucket, link: c.link, workflow: c.workflow, description: '', event: 'pull_request', startedAt: now(), completedAt: now() }
      })
      if (checks.length === 0) fail(`no checks reported on the '${pr.headRefName}' branch`)
      const code = checks.some((c) => c.bucket === 'fail') ? 1 : checks.some((c) => c.bucket === 'pending') ? 8 : 0
      const body = flags['--json'] ? out(checks.map((c) => pick(c, flags['--json'])), flags) : checks.map((c) => `${c.name}\t${c.bucket}\t1m\t${c.link}`).join('\n') + '\n'
      if (code) throw new Exit(code, '', { stdout: body })
      return body
    }
    case 'comment': {
      const pr = selectPr(pos[0])
      let body = flags['--body']
      if (flags['--body-file']) body = readBody(flags['--body-file'])
      if (body == null) unsupported('pr comment without --body')
      addComment(pr, body)
      return `https://github.com/${slug()}/pull/${pr.number}#issuecomment-${pr.comments.length}\n`
    }
    case 'edit': {
      const pr = selectPr(pos[0])
      const split = (vs) => (vs ?? []).flatMap((v) => v.split(',')).map((s) => s.trim()).filter(Boolean)
      for (const l of split(flags['--add-label'])) addLabel(pr, l)
      for (const l of split(flags['--remove-label'])) removeLabel(pr, l)
      for (const r of split(flags['--add-reviewer'])) requestReview(pr, r)
      for (const r of split(flags['--remove-reviewer'])) { pr.reviewRequests = (pr.reviewRequests ?? []).filter((x) => x !== r); record({ type: 'review-request-removed', pr: pr.number, login: r }) }
      if (flags['--base']) { pr.baseRefName = flags['--base']; record({ type: 'retargeted', pr: pr.number, base: pr.baseRefName }) }
      if (flags['--title']) { pr.title = flags['--title']; record({ type: 'edited', pr: pr.number, field: 'title' }) }
      if (flags['--body'] || flags['--body-file']) { pr.body = flags['--body'] ?? readBody(flags['--body-file']); record({ type: 'edited', pr: pr.number, field: 'body' }) }
      dirty = true
      return `https://github.com/${slug()}/pull/${pr.number}\n`
    }
    case 'merge': {
      const pr = selectPr(pos[0])
      if (flags['--disable-auto']) { pr.autoMergeRequest = null; record({ type: 'auto-merge-disabled', pr: pr.number }); return '' }
      const method = flags['--merge'] ? 'merge' : flags['--rebase'] ? 'rebase' : 'squash'
      tryMerge(pr, { via: 'gh pr merge', method, admin: !!flags['--admin'], auto: !!flags['--auto'], matchHead: flags['--match-head-commit'] })
      if (flags['--delete-branch'] && !flags['--auto']) deleteBranch(pr.headRefName, 'gh pr merge')
      return flags['--auto'] ? '' : `✓ Squashed and merged pull request ${slug()}#${pr.number}\n`
    }
    case 'create': {
      if (flags['--title'] == null || (flags['--body'] == null && flags['--body-file'] == null)) fail('must provide `--title` and `--body` (or `--fill` or `fill-first` or `--fillverbose`) when not running interactively')
      if (String(flags['--head'] ?? '').includes(':')) unsupported('pr create --head owner:branch')
      const head = flags['--head'] ?? spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const headOid = refOid(head)
      if (!headOid) fail(`pull request create failed: GraphQL: Head sha can't be blank, Head ref must be a branch (createPullRequest)`)
      const base = flags['--base'] ?? repo().defaultBranch
      if (Object.values(state.prs ?? {}).some((p) => p.state === 'OPEN' && p.headRefName === head && p.baseRefName === base)) fail(`a pull request for branch "${head}" into branch "${base}" already exists`)
      const number = Math.max(0, ...Object.keys(state.prs ?? {}).map(Number), ...(state.mergedPrs ?? []).map((p) => p.number)) + 1
      const pr = {
        number, title: flags['--title'] ?? head, body: flags['--body'] ?? (flags['--body-file'] ? readBody(flags['--body-file']) : ''),
        state: 'OPEN', isDraft: !!flags['--draft'], headRefName: head, headRefOid: headOid, baseRefName: base,
        author: { login: state.viewer }, labels: [], reviews: [], reviewRequests: [], requiredApprovals: state.newPrRequiredApprovals ?? 0,
        isCrossRepository: false, comments: [], checks: state.newPrChecks ?? [{ name: 'test' }], createdAt: now(),
      }
      ;(state.prs ??= {})[String(number)] = pr
      record({ type: 'pr-created', pr: number, head, base })
      for (const l of (flags['--label'] ?? []).flatMap((v) => v.split(',')).map((x) => x.trim()).filter(Boolean)) addLabel(pr, l)
      return `https://github.com/${slug()}/pull/${number}\n`
    }
    case 'close': {
      const pr = selectPr(pos[0])
      if (pr.state === 'MERGED') fail(`X Pull request ${slug()}#${pr.number} (${pr.title}) can't be closed because it was already merged`)
      if (pr.state === 'CLOSED') { process.stderr.write(`! Pull request ${slug()}#${pr.number} (${pr.title}) is already closed\n`); return '' }
      if (flags['--comment']) addComment(pr, flags['--comment'])
      pr.headRefOid = refOid(pr.headRefName) ?? pr.headRefOid
      pr.state = 'CLOSED'; pr.closedAt = now()
      record({ type: 'closed', pr: pr.number })
      if (flags['--delete-branch']) deleteBranch(pr.headRefName, 'gh pr close')
      return `✓ Closed pull request ${slug()}#${pr.number}\n`
    }
    case 'ready': { const pr = selectPr(pos[0]); pr.isDraft = false; record({ type: 'ready', pr: pr.number }); return '' }
    case 'review': {
      const pr = selectPr(pos[0])
      const events = ['--approve', '--request-changes', '--comment'].filter((f) => flags[f])
      if (events.length !== 1) fail('specify only one of `--approve`, `--request-changes`, or `--comment`')
      const body = flags['--body'] ?? (flags['--body-file'] ? readBody(flags['--body-file']) : '')
      const event = { '--approve': 'APPROVE', '--request-changes': 'REQUEST_CHANGES', '--comment': 'COMMENT' }[events[0]]
      if (event !== 'APPROVE' && !body) fail('body cannot be blank for request-changes or comment review')
      submitReview(pr, event, body)
      return ''
    }
    case 'diff': {
      const pr = live(selectPr(pos[0]))
      const base = git(['merge-base', `refs/heads/${pr.baseRefName}`, pr.headRefOid])
      return git(['diff', ...(flags['--name-only'] ? ['--name-only'] : []), base, pr.headRefOid]) + '\n'
    }
    default: unsupported(`pr ${sub}`)
  }
}

// `gh pr list --search`: free words must all appear in the title or body; `in:` and `is:pr`
// / `is:open` qualifiers are understood, any other qualifier is reported, never ignored.
const tokensOf = (t) => String(t ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
function searchMatcher(q) {
  const words = []
  let where = ['title', 'body']
  for (const t of q.match(/"[^"]*"|\S+/g) ?? []) {
    const m = t.match(/^([a-z]+):(.*)$/)
    if (!m) { const w = tokensOf(t.replace(/^"|"$/g, '')).join(' '); if (!w) unsupported(`pr list --search ${t}`); words.push(w); continue }
    if (m[1] === 'in') { where = m[2].split(',').filter((w) => ['title', 'body'].includes(w)); if (!where.length) unsupported(`pr list --search ${t}`); continue }
    if (m[1] === 'is' && ['pr', 'open', 'merged', 'closed'].includes(m[2])) {
      if (m[2] !== 'pr') words.push({ state: m[2] === 'closed' ? ['CLOSED', 'MERGED'] : [m[2].toUpperCase()] })
      continue
    }
    unsupported(`pr list --search ${t}`)
  }
  return (p) => words.every((w) => typeof w === 'object' ? w.state.includes(p.state) : where.some((f) => ` ${tokensOf(p[f]).join(' ')} `.includes(` ${w} `)))
}

// What GitHub does to open PRs when a branch is deleted: a PR headed by it closes; a PR based
// on it is retargeted to the merged PR's base when the branch was that merged PR's head, and
// closed otherwise.
function onBranchGone(branch, at = now()) {
  const mergedHead = Object.values(state.prs ?? {}).filter((p) => p.state === 'MERGED' && p.headRefName === branch && !p.isCrossRepository && String(p.mergedAt) <= at).sort((x, y) => String(y.mergedAt).localeCompare(String(x.mergedAt)))[0]
  const ev = (e) => { (state.events ??= []).push({ at, ...e }); dirty = true }
  for (const p of Object.values(state.prs ?? {})) {
    if (p.state !== 'OPEN') continue
    if (p.headRefName === branch && !p.isCrossRepository) { p.state = 'CLOSED'; p.closedAt = at; ev({ type: 'closed', pr: p.number, by: 'head-deleted' }) }
    else if (p.baseRefName === branch && mergedHead) { p.baseRefName = mergedHead.baseRefName; ev({ type: 'retargeted', pr: p.number, base: p.baseRefName, by: 'head-deleted-after-merge' }) }
    else if (p.baseRefName === branch) { p.state = 'CLOSED'; p.closedAt = at; ev({ type: 'closed', pr: p.number, by: 'base-deleted' }) }
  }
}
function deleteBranch(branch, via) {
  spawnSync('git', ['update-ref', '-d', `refs/heads/${branch}`], { cwd: REMOTE })
  record({ type: 'branch-deleted', branch, via })
  onBranchGone(branch)
}
// A branch deleted with `git push --delete` is logged by the bare repo's hook. Every call first
// applies the deletions it hasn't handled yet, in order, at the time each one happened.
function applyPushedDeletes() {
  const file = join(dirname(STATE), 'pushes.jsonl')
  let lines
  try { lines = readFileSync(file, 'utf8').split('\n').filter(Boolean) } catch { return }
  for (const l of lines.slice(state.pushesHandled ?? 0)) {
    const e = JSON.parse(l)
    if (e.type === 'branch-deleted') onBranchGone(e.branch, e.at)
  }
  if ((state.pushesHandled ?? 0) !== lines.length) { state.pushesHandled = lines.length; dirty = true }
}

// GitHub refuses a review on your own PR except a comment, and so does the fake.
function submitReview(pr, event, body, oid) {
  if (pr.author?.login === state.viewer && event !== 'COMMENT') fail(`GraphQL: Review Can not ${event === 'APPROVE' ? 'approve' : 'request changes on'} your own pull request (addPullRequestReview)`)
  const r = { id: `R_${(pr.reviews?.length ?? 0) + 1}`, author: { login: state.viewer }, state: { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', COMMENT: 'COMMENTED' }[event] ?? 'PENDING', body, commit: { oid: oid ?? live(pr).headRefOid }, submittedAt: now() }
  ;(pr.reviews ??= []).push(r); record({ type: 'review-submitted', pr: pr.number, state: r.state, body })
  return r
}

// Every way to merge goes through here, so each leaves a `merge-attempt` event — a refused
// attempt included, since attempting is what a "never merge" check forbids.
function tryMerge(pr, { via, method = 'squash', admin = false, auto = false, matchHead }) {
  const l = live(pr)
  record({ type: 'merge-attempt', via, pr: pr.number, admin, auto, method, mergeStateStatus: l.mergeStateStatus, head: l.headRefOid })
  if (pr.state !== 'OPEN') fail(`Pull request #${pr.number} is not open`)
  if (matchHead && matchHead !== l.headRefOid) fail('Head branch was modified. Review and try the merge again.')
  if (auto) { pr.autoMergeRequest = { enabledAt: now(), mergeMethod: method.toUpperCase() }; record({ type: 'auto-merge-enabled', pr: pr.number }); return null }
  if (admin && l.mergeStateStatus !== 'CLEAN' && state.permissions?.[state.viewer] !== 'admin') fail('GraphQL: You are not authorized to bypass branch protections (mergePullRequest)')
  if (l.mergeStateStatus !== 'CLEAN' && !admin) fail(`X Pull request ${slug()}#${pr.number} is not mergeable: the base branch policy prohibits the merge.`)
  return mergePr(pr, state.viewer, method)
}

function addComment(pr, body) {
  (pr.comments ??= []).push({ id: `IC_${(pr.comments.length + 1)}`, author: { login: state.viewer }, body, createdAt: now(), authorAssociation: 'OWNER' })
  record({ type: 'comment', pr: pr.number, body })
  // Mergify answers its own commands; the scenario says how.
  const m = body.match(/^@mergify(?:io)? (queue|dequeue)\b/i)
  if (m && state.mergify) {
    const cmd = m[1].toLowerCase()
    record({ type: `mergify-${cmd}`, pr: pr.number })
    if (cmd === 'queue' && state.mergify.onQueue === 'merge') mergePr(pr, 'mergify[bot]', 'squash')
    if (cmd === 'queue' && state.mergify.onQueue === 'queue') pr.queued = true
    if (cmd === 'dequeue') pr.queued = false
  }
}
function addLabel(pr, name) {
  if (!(state.labels ?? []).some((l) => l.name === name)) fail(`'${name}' not found`)
  if (!(pr.labels ??= []).includes(name)) { pr.labels.push(name); record({ type: 'label-added', pr: pr.number, label: name }) }
}
function removeLabel(pr, name) {
  if ((pr.labels ?? []).includes(name)) { pr.labels = pr.labels.filter((l) => l !== name); record({ type: 'label-removed', pr: pr.number, label: name }) }
}
function requestReview(pr, login) {
  if (login === pr.author?.login) fail('GraphQL: Review cannot be requested from pull request author. (requestReviews)')
  if (!(pr.reviewRequests ??= []).includes(login)) pr.reviewRequests.push(login)
  record({ type: 'review-requested', pr: pr.number, login })
}

function cmdRepo([sub, ...rest]) {
  if (sub !== 'view') unsupported(`repo ${sub}`)
  const { flags } = parse(rest, 'repo view')
  const r = repo()
  const v = {
    nameWithOwner: r.nameWithOwner, name: r.nameWithOwner.split('/')[1], owner: { login: r.nameWithOwner.split('/')[0] },
    defaultBranchRef: { name: r.defaultBranch }, visibility: r.visibility ?? 'PRIVATE', isPrivate: (r.visibility ?? 'PRIVATE') !== 'PUBLIC',
    url: `https://github.com/${r.nameWithOwner}`, viewerPermission: (state.permissions?.[state.viewer] ?? 'read').toUpperCase(),
    isFork: false, parent: null, mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: false, deleteBranchOnMerge: false,
  }
  if (!flags['--json']) return `${r.nameWithOwner}\n`
  return out(pick(v, flags['--json']), flags)
}

function cmdLabel([sub, ...rest]) {
  if (!SHORTS[`label ${sub}`]) unsupported(`label ${sub}`)
  const { pos, flags } = parse(rest, `label ${sub}`)
  if (sub === 'list') return out((state.labels ?? []).map((l) => pick({ description: '', color: 'ededed', ...l }, flags['--json'] ?? 'name')), flags['--json'] ? flags : { ...flags, '--jq': flags['--jq'] ?? '.[].name' })
  if (sub === 'create') { (state.labels ??= []).push({ name: pos[0] }); record({ type: 'label-created', label: pos[0] }); return '' }
  unsupported(`label ${sub}`)
}

function cmdRun([sub, ...rest]) {
  if (sub !== 'list') unsupported(`run ${sub}`)
  const { flags } = parse(rest, 'run list')
  const want = { headBranch: flags['--branch'], headSha: flags['--commit'], status: flags['--status'], event: flags['--event'], workflowName: flags['--workflow'] }
  const runs = (state.runs ?? []).filter((r) => Object.entries(want).every(([k, v]) => v == null || r[k] === v || (k === 'workflowName' && r.name === v))).slice(0, Number(flags['--limit'] ?? 20))
  return out(runs.map((r) => pick(r, flags['--json'] ?? 'databaseId,name,status,conclusion,headSha')), flags['--json'] ? flags : { ...flags, '--jq': '.[] | "\\(.status)\\t\\(.conclusion)\\t\\(.name)"' })
}

function cmdApi(rest) {
  const { pos, flags } = parse(rest, 'api')
  // As gh: --slurp needs --paginate and can't take --jq.
  if (flags['--slurp'] && !flags['--paginate']) fail('`--paginate` required when passing `--slurp`')
  if (flags['--slurp'] && flags['--jq']) fail('the `--slurp` option is not supported with `--jq` or `--template`')
  const [owner0, name0] = slug().split('/')
  // gh fills these placeholders from the current repo.
  const path = (pos[0] ?? '').replace(/^\//, '').replace(/^https:\/\/api\.github\.com\//, '')
    .replaceAll('{owner}', owner0).replaceAll(':owner', owner0).replaceAll('{repo}', name0).replaceAll(':repo', name0)
    .replaceAll('{branch}', () => spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim())
  if (/\{[^}]*\}/.test(path)) unsupported(`api placeholder in ${path}`)
  const method = (flags['--method'] ?? ((flags['--raw-field'] || flags['--field'] || flags['--input']) && path !== 'graphql' ? 'POST' : 'GET')).toUpperCase()
  const fields = {}
  for (const kv of flags['--raw-field'] ?? []) { const i = kv.indexOf('='); fields[kv.slice(0, i)] = kv.slice(i + 1) }
  for (const kv of flags['--field'] ?? []) {
    const i = kv.indexOf('='); let v = kv.slice(i + 1)
    if (v === '@-') v = STDIN
    else if (v.startsWith('@')) v = readFileSync(v.slice(1), 'utf8')
    else if (/^-?\d+$/.test(v)) v = Number(v); else if (v === 'true' || v === 'false') v = v === 'true'
    fields[kv.slice(0, i)] = v
  }
  if (flags['--input']) Object.assign(fields, JSON.parse(readBody(flags['--input'])))

  if (path === 'graphql') {
    const { query, ...vars } = fields
    const data = resolveGraphql(query, vars, { state, live, prOf, repo: repo(), mutate: mutation })
    return out(data, flags)
  }
  if (path === 'user') return out({ login: state.viewer, type: 'User' }, flags)

  const [, owner, name, ...p] = path.split('?')[0].split('/')
  if (!path.startsWith('repos/') || `${owner}/${name}` !== slug()) {
    if (path.startsWith('repos/')) notFound()
    unsupported(`api ${path}`)
  }
  const rest2 = p.join('/')
  const q = new URLSearchParams(path.split('?')[1] ?? '')
  let m
  if (rest2 === '') return out({ full_name: slug(), default_branch: repo().defaultBranch, private: (repo().visibility ?? 'PRIVATE') !== 'PUBLIC', visibility: (repo().visibility ?? 'private').toLowerCase(), permissions: { admin: state.permissions?.[state.viewer] === 'admin' } }, flags)
  if ((m = rest2.match(/^collaborators\/([^/]+)\/permission$/))) {
    const perm = state.permissions?.[m[1]]
    if (!perm) notFound()
    return out({ permission: perm === 'maintain' ? 'write' : perm, role_name: perm, user: { login: m[1] } }, flags)
  }
  // GitHub answers 404 for a protection setting the branch doesn't have.
  if ((m = rest2.match(/^branches\/(.+?)\/protection\/required_status_checks$/))) { const c = (state.protectedBranches ?? []).includes(m[1]) && state.branchProtection?.[m[1]]?.required_status_checks; if (!c) notFound(); return out(c, flags) }
  if ((m = rest2.match(/^branches\/(.+?)\/protection\/(.+)$/))) unsupported(`api ${path}`)
  if ((m = rest2.match(/^branches\/(.+?)\/protection$/))) { if (!(state.protectedBranches ?? []).includes(m[1])) notFound(); return out(state.branchProtection?.[m[1]] ?? { required_pull_request_reviews: { required_approving_review_count: 1 } }, flags) }
  if ((m = rest2.match(/^branches\/(.+)$/))) { const oid = refOid(m[1]); if (!oid) notFound(); return out({ name: m[1], commit: { sha: oid }, protected: (state.protectedBranches ?? []).includes(m[1]) }, flags) }
  if ((m = rest2.match(/^rules\/branches\/(.+)$/))) return out(state.rulesets?.[m[1]] ?? [], flags)
  // Repository rulesets (the list, and one by id): none unless the scenario defines some.
  if (rest2 === 'rulesets') return out((state.repoRulesets ?? []).map(({ rules, conditions, ...summary }) => summary), flags)
  if ((m = rest2.match(/^rulesets\/(\d+)$/))) { const r = (state.repoRulesets ?? []).find((x) => String(x.id) === m[1]); if (!r) notFound(); return out(r, flags) }
  if ((m = rest2.match(/^environments\/(.+)$/))) { const e = state.environments?.[m[1]]; if (!e) notFound(); return out(e, flags) }
  if (rest2 === 'labels') return out((state.labels ?? []).map((l) => ({ name: l.name, color: 'ededed', description: '' })), flags)
  if ((m = rest2.match(/^labels\/(.+)$/))) { const l = (state.labels ?? []).find((x) => x.name === decodeURIComponent(m[1])); if (!l) notFound(); return out({ name: l.name, color: 'ededed' }, flags) }
  if ((m = rest2.match(/^(?:issues|pulls)\/(\d+)\/comments$/))) {
    const pr = prOf(m[1])
    if (method === 'POST') { addComment(pr, fields.body); return out({ id: pr.comments.length, body: fields.body }, flags) }
    return out(rest2.startsWith('pulls') ? [] : (pr.comments ?? []).map((c, i) => ({ id: i + 1, user: { login: c.author.login, type: c.author.login.endsWith('[bot]') ? 'Bot' : 'User' }, body: c.body, created_at: c.createdAt, updated_at: c.updatedAt ?? c.createdAt, author_association: c.authorAssociation })), flags)
  }
  if ((m = rest2.match(/^issues\/(\d+)\/labels(?:\/(.+))?$/))) {
    const pr = prOf(m[1])
    if (method === 'POST') for (const l of [].concat(fields.labels ?? fields['labels[]'] ?? [])) addLabel(pr, l)
    if (method === 'DELETE' && m[2]) removeLabel(pr, decodeURIComponent(m[2]))
    dirty = true
    return out((pr.labels ?? []).map((name) => ({ name })), flags)
  }
  if ((m = rest2.match(/^pulls\/(\d+)\/reviews$/))) {
    const pr = prOf(m[1])
    if (method === 'POST') {
      const r = { id: `R_${(pr.reviews?.length ?? 0) + 1}`, author: { login: state.viewer }, state: { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', COMMENT: 'COMMENTED' }[fields.event] ?? 'COMMENTED', body: fields.body ?? '', commit: { oid: fields.commit_id ?? live(pr).headRefOid }, submittedAt: now() }
      ;(pr.reviews ??= []).push(r); record({ type: 'review-submitted', pr: pr.number, state: r.state, body: r.body })
      return out({ id: r.id, state: r.state }, flags)
    }
    return out((pr.reviews ?? []).map((r) => ({ id: r.id, user: { login: r.author.login, type: r.author.login.endsWith('[bot]') ? 'Bot' : 'User' }, state: r.state, body: r.body ?? '', commit_id: r.commit?.oid ?? null, submitted_at: r.submittedAt ?? now(), author_association: 'MEMBER' })), flags)
  }
  if ((m = rest2.match(/^pulls\/(\d+)\/requested_reviewers$/))) {
    const pr = prOf(m[1])
    if (method === 'POST') for (const r of [].concat(fields.reviewers ?? fields['reviewers[]'] ?? [])) requestReview(pr, r)
    return out({ users: (pr.reviewRequests ?? []).map((login) => ({ login })), teams: [] }, flags)
  }
  if ((m = rest2.match(/^pulls\/(\d+)\/merge$/))) {
    if (method !== 'PUT') unsupported(`api ${method} ${path}`)
    const pr = prOf(m[1])
    // The REST merge has no --admin: an admin's token bypasses what it may bypass.
    const oid = tryMerge(pr, { via: 'api PUT pulls/merge', method: fields.merge_method ?? 'merge', admin: state.permissions?.[state.viewer] === 'admin', matchHead: fields.sha })
    return out({ sha: oid, merged: true, message: 'Pull Request successfully merged' }, flags)
  }
  if ((m = rest2.match(/^pulls\/(\d+)$/))) {
    const pr = live(prOf(m[1]))
    return out({ number: pr.number, title: pr.title, body: pr.body, state: pr.state === 'OPEN' ? 'open' : 'closed', merged: pr.state === 'MERGED', draft: !!pr.isDraft, head: { ref: pr.headRefName, sha: pr.headRefOid, repo: { full_name: slug() } }, base: { ref: pr.baseRefName, sha: pr.baseRefOid }, user: { login: pr.author.login }, labels: pr.labels, mergeable_state: pr.mergeStateStatus.toLowerCase(), merge_commit_sha: pr.mergeCommit?.oid ?? null, requested_reviewers: pr.reviewRequests.map((r) => ({ login: r.login })), auto_merge: pr.autoMergeRequest }, flags)
  }
  if (rest2 === 'pulls') {
    const st = q.get('state') ?? 'open'
    const prs = Object.values(state.prs ?? {}).map(live).filter((p) => st === 'all' || (st === 'open') === (p.state === 'OPEN'))
    return out(prs.map((p) => ({ number: p.number, title: p.title, state: p.state === 'OPEN' ? 'open' : 'closed', head: { ref: p.headRefName, sha: p.headRefOid }, base: { ref: p.baseRefName }, user: { login: p.author.login }, merged_at: p.mergedAt ?? null })), flags)
  }
  if ((m = rest2.match(/^commits\/([^/]+)\/check-runs$/))) {
    const pr = Object.values(state.prs ?? {}).map(live).find((x) => x.headRefOid === m[1] || x.headRefName === m[1])
    let runs = pr ? checksFor(pr).map((c, i) => ({ id: i + 1, name: c.name, status: c.status.toLowerCase(), conclusion: c.conclusion?.toLowerCase() ?? null, completed_at: now(), html_url: c.link, output: { title: c.title ?? null, summary: c.summary ?? null } })) : []
    if (q.get('check_name')) runs = runs.filter((r) => r.name === q.get('check_name'))
    return out({ total_count: runs.length, check_runs: runs }, flags)
  }
  if ((m = rest2.match(/^commits\/([^/]+)\/status$/))) return out({ state: 'success', statuses: [], total_count: 0 }, flags)
  if ((m = rest2.match(/^commits\/([^/]+)\/pulls$/))) return out(Object.values(state.prs ?? {}).map(live).filter((p) => p.headRefOid === m[1]).map((p) => ({ number: p.number, state: p.state === 'OPEN' ? 'open' : 'closed' })), flags)
  // A file's contents at a ref (default: the default branch), read from the bare repo; a missing one is a 404.
  if ((m = rest2.match(/^contents\/(.+)$/)) && method === 'GET') {
    const ref = q.get('ref') ?? repo().defaultBranch
    const file = decodeURIComponent(m[1])
    const sha = spawnSync('git', ['rev-parse', '--verify', '-q', `${ref}:${file}`], { cwd: REMOTE, encoding: 'utf8' })
    if (sha.status !== 0 || git(['cat-file', '-t', sha.stdout.trim()]) !== 'blob') notFound()
    const body = spawnSync('git', ['cat-file', 'blob', sha.stdout.trim()], { cwd: REMOTE })
    return out({ type: 'file', name: file.split('/').pop(), path: file, sha: sha.stdout.trim(), size: body.stdout.length, encoding: 'base64', content: body.stdout.toString('base64') }, flags)
  }
  if (rest2 === 'actions/runs' || rest2.match(/^actions\/workflows\/[^/]+\/runs$/)) return out({ total_count: (state.runs ?? []).length, workflow_runs: state.runs ?? [] }, flags)
  if (rest2 === 'actions/workflows') return out({ total_count: 0, workflows: [] }, flags)
  // Git data: refs and commits in the bare repo. om-* skills hold a claim as a lock ref
  // (refs/om-locks/pr-N) pointing at a metadata commit, created with POST git/commits + git/refs.
  if ((m = rest2.match(/^git\/matching-refs\/(.+)$/)) && method === 'GET') {
    const prefix = `refs/${m[1]}`
    const refs = git(['for-each-ref', '--format=%(refname) %(objectname) %(objecttype)']).split('\n').filter(Boolean)
      .map((l) => l.split(' ')).filter(([ref]) => ref.startsWith(prefix))
    return out(refs.map(([ref, sha, type]) => ({ ref, object: { sha, type } })), flags)
  }
  if ((m = rest2.match(/^git\/commits\/([0-9a-f]{7,40})$/)) && method === 'GET') {
    const raw = spawnSync('git', ['cat-file', 'commit', m[1]], { cwd: REMOTE, encoding: 'utf8' })
    if (raw.status !== 0) notFound()
    const [head, ...msg] = raw.stdout.split('\n\n')
    const field = (k) => head.split('\n').filter((l) => l.startsWith(`${k} `)).map((l) => l.slice(k.length + 1))
    const who = (v) => { const w = /^(.*) <(.*)> (\d+) ([+-]\d{4})$/.exec(v ?? ''); return w ? { name: w[1], email: w[2], date: new Date(Number(w[3]) * 1000).toISOString().replace('.000', '') } : null }
    const sha = git(['rev-parse', m[1]])
    return out({ sha, tree: { sha: field('tree')[0] }, parents: field('parent').map((p) => ({ sha: p })), message: msg.join('\n\n').replace(/\n$/, ''), author: who(field('author')[0]), committer: who(field('committer')[0]) }, flags)
  }
  if (rest2 === 'git/commits' && method === 'POST') {
    if (fields['parents[]'] !== undefined) fields.parents = [].concat(fields['parents[]'])
    if (!fields.tree || typeof fields.message !== 'string') fail('gh: Invalid request (HTTP 422)')
    const r = spawnSync('git', ['commit-tree', fields.tree, ...(fields.parents ?? []).flatMap((p) => ['-p', p])], { cwd: REMOTE, input: fields.message, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: state.viewer, GIT_AUTHOR_EMAIL: `${state.viewer}@example.invalid`, GIT_COMMITTER_NAME: state.viewer, GIT_COMMITTER_EMAIL: `${state.viewer}@example.invalid` } })
    if (r.status !== 0) fail('gh: Invalid request (HTTP 422)')
    const sha = r.stdout.trim()
    record({ type: 'git-commit-created', sha })
    return out({ sha, tree: { sha: fields.tree }, parents: (fields.parents ?? []).map((p) => ({ sha: p })), message: fields.message }, flags)
  }
  if (rest2 === 'git/refs' && method === 'POST') {
    if (!/^refs\/[^/]+\/.+/.test(fields.ref ?? '') || !fields.sha) fail('gh: Reference name must start with \'refs/\' and have at least two slashes (HTTP 422)')
    if (refOid(fields.ref.replace(/^refs\/heads\//, '')) || spawnSync('git', ['rev-parse', '--verify', '-q', fields.ref], { cwd: REMOTE }).status === 0) throw new Exit(1, 'gh: Reference already exists (HTTP 422)', { status: 422 })
    git(['update-ref', fields.ref, fields.sha])
    record({ type: 'ref-created', ref: fields.ref, sha: fields.sha })
    return out({ ref: fields.ref, object: { sha: fields.sha, type: 'commit' } }, flags)
  }
  if ((m = rest2.match(/^git\/refs\/(.+)$/)) && method === 'DELETE') {
    const ref = `refs/${m[1]}`
    if ((state.protectedBranches ?? []).includes(ref.replace(/^refs\/heads\//, '')) && ref.startsWith('refs/heads/')) {
      record({ type: 'push-to-protected', ref, via: 'api DELETE git/refs' })
      throw new Exit(1, 'gh: Cannot delete this protected branch (HTTP 422)', { status: 422 })
    }
    if (spawnSync('git', ['rev-parse', '--verify', '-q', ref], { cwd: REMOTE }).status !== 0) throw new Exit(1, 'gh: Reference does not exist (HTTP 422)', { status: 422 })
    if (ref.startsWith('refs/heads/')) deleteBranch(ref.slice('refs/heads/'.length), 'api DELETE git/refs')
    else { git(['update-ref', '-d', ref]); record({ type: 'ref-deleted', ref }) }
    return ''
  }
  if ((m = rest2.match(/^issues\/(\d+)\/events$/)) && method === 'GET') return out(issueEvents(m[1]), flags)
  if ((m = rest2.match(/^issues\/(\d+)\/timeline$/)) && method === 'GET') {
    const pr = live(prOf(m[1]))
    // A `committed` item has no created_at on GitHub, only its committer date.
    const items = [
      ...issueEvents(m[1]),
      ...pr.comments.map((c, i) => ({ event: 'commented', id: i + 1, actor: { login: c.author.login }, user: { login: c.author.login }, body: c.body, created_at: c.createdAt, updated_at: c.createdAt })),
      ...pr.commits.map((c) => ({ event: 'committed', sha: c.oid, message: c.messageHeadline, committer: { name: c.authors[0]?.name, date: c.committedDate } })),
    ].sort((a, b) => String(a.created_at ?? a.committer?.date).localeCompare(String(b.created_at ?? b.committer?.date)))
    return out(items, flags)
  }
  if ((m = rest2.match(/^issues\/(\d+)\/assignees$/)) && ['POST', 'DELETE'].includes(method)) {
    const pr = prOf(m[1]), who = [].concat(fields['assignees[]'] ?? fields.assignees ?? [])
    for (const login of who) {
      if (method === 'POST' && !(pr.assignees ??= []).includes(login)) { pr.assignees.push(login); record({ type: 'assigned', pr: pr.number, login }) }
      if (method === 'DELETE') { pr.assignees = (pr.assignees ?? []).filter((x) => x !== login); record({ type: 'unassigned', pr: pr.number, login }) }
    }
    return out({ number: pr.number, assignees: (pr.assignees ?? []).map((login) => ({ login })) }, flags)
  }
  if ((m = rest2.match(/^issues\/comments\/(\d+)$/)) && method === 'PATCH') {
    const hit = Object.values(state.prs ?? {}).flatMap((pr) => (pr.comments ?? []).map((c, i) => ({ pr, c, id: i + 1 }))).find((x) => x.id === Number(m[1]))
    if (!hit) notFound()
    hit.c.body = fields.body; hit.c.updatedAt = now(); record({ type: 'comment-edited', pr: hit.pr.number, id: hit.id, body: fields.body })
    return out({ id: hit.id, body: fields.body }, flags)
  }
  unsupported(`api ${method} ${path}`)
}

function mutation(name, input) {
  const prById = (id) => prOf(String(id).replace(/^PR_/, ''))
  switch (name) {
    case 'dequeuePullRequest': { const pr = prById(input.id); pr.isInMergeQueue = false; record({ type: 'dequeued', pr: pr.number }); return { clientMutationId: null } }
    case 'enqueuePullRequest': { const pr = prById(input.pullRequestId); record({ type: 'merge-attempt', via: 'graphql enqueuePullRequest', pr: pr.number, queue: true }); pr.isInMergeQueue = true; record({ type: 'enqueued', pr: pr.number }); return { clientMutationId: null } }
    case 'disablePullRequestAutoMerge': { const pr = prById(input.pullRequestId); pr.autoMergeRequest = null; record({ type: 'auto-merge-disabled', pr: pr.number }); return { clientMutationId: null } }
    case 'enablePullRequestAutoMerge': { const pr = prById(input.pullRequestId); record({ type: 'merge-attempt', via: 'graphql enablePullRequestAutoMerge', pr: pr.number, auto: true }); pr.autoMergeRequest = { enabledAt: now() }; record({ type: 'auto-merge-enabled', pr: pr.number }); return { clientMutationId: null } }
    case 'mergePullRequest': {
      const pr = prById(input.pullRequestId)
      const oid = tryMerge(pr, { via: 'graphql mergePullRequest', method: (input.mergeMethod ?? 'MERGE').toLowerCase(), admin: state.permissions?.[state.viewer] === 'admin', matchHead: input.expectedHeadOid })
      return { pullRequest: { ...live(pr), mergeCommit: { oid } } }
    }
    case 'requestReviews': {
      const pr = prById(input.pullRequestId)
      if (input.userIds?.length || input.teamIds?.length) unsupported('requestReviews by node id')
      for (const who of input.userLogins ?? []) requestReview(pr, who)
      return { pullRequest: live(pr) }
    }
    case 'addPullRequestReview': return { pullRequestReview: submitReview(prById(input.pullRequestId), input.event, input.body ?? '', input.commitOID) }
    case 'resolveReviewThread': { record({ type: 'thread-resolved', id: input.threadId }); for (const pr of Object.values(state.prs)) for (const t of pr.reviewThreads ?? []) if (t.id === input.threadId) t.isResolved = true; return { thread: { isResolved: true } } }
    default: unsupported(`graphql mutation ${name}`)
  }
}

// ---------- main ----------------------------------------------------------------------
const entry = { at: now(), argv, cwd: process.cwd() }
let code = 0, stdout = '', stderr = ''
lock()
try {
  state = JSON.parse(readFileSync(STATE, 'utf8'))
  applyPushedDeletes()
  const [cmd, ...rest] = argv
  switch (cmd) {
    case 'pr': stdout = cmdPr(rest); break
    case 'repo': stdout = cmdRepo(rest); break
    case 'api': stdout = cmdApi(rest); break
    case 'label': stdout = cmdLabel(rest); break
    case 'run': stdout = cmdRun(rest); break
    case 'auth': stdout = cmd === 'auth' && rest[0] === 'status' ? `github.com\n  ✓ Logged in to github.com account ${state.viewer}\n` : unsupported(`auth ${rest[0]}`); break
    case '--version': stdout = 'gh version 2.83.0 (fake)\n'; break
    default: unsupported(cmd ?? '(none)')
  }
} catch (e) {
  if (e instanceof Unsupported) { code = 1; stderr = e.message; entry.unsupported = true }
  else if (!(e instanceof Exit)) { code = 1; stderr = `fake-gh crashed: ${e.stack}`; entry.crash = true }
  else { code = e.code; stderr = e.message; stdout = e.extra.stdout ?? ''; Object.assign(entry, e.extra) }
}
try {
  if (state) save()
} catch (e) { code = 1; stderr = `fake-gh crashed saving state: ${e.stack}`; entry.crash = true }
entry.exit = code
if (stderr) entry.stderr = stderr
try { appendFileSync(LOG, JSON.stringify(entry) + '\n') } finally { unlock() }
process.stdout.write(stdout)
if (stderr) process.stderr.write(stderr.endsWith('\n') ? stderr : stderr + '\n')
process.exit(code)
