#!/usr/bin/env node
// A fake `gh` for skill e2e tests. It serves a scenario's GitHub state from a JSON file,
// applies the writes a real GitHub would (labels, comments, reviewers, merges), and logs
// every call so a scenario can assert on what the agent did, not on what it said.
//
// Env: FAKE_GH_STATE (state JSON, read and written), FAKE_GH_LOG (JSONL, appended),
//      FAKE_GH_REMOTE (the bare repo that stands in for GitHub's git side).
// Anything it does not model exits 1 with "fake-gh: unsupported" and is logged as such,
// so a scenario can tell "the skill was blocked by a gap in the fake" from a real failure.

import { appendFileSync, readFileSync, renameSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveGraphql } from './graphql.mjs'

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

let state = JSON.parse(readFileSync(STATE, 'utf8'))
let dirty = false
const save = () => {
  if (!dirty) return
  writeFileSync(`${STATE}.tmp`, JSON.stringify(state, null, 2))
  renameSync(`${STATE}.tmp`, STATE)
}
const now = () => new Date().toISOString()
const record = (event) => { (state.events ??= []).push({ at: now(), ...event }); dirty = true }

// ---------- args ----------------------------------------------------------------------
function parse(args) {
  const pos = []; const flags = {}
  const multi = new Set(['-f', '-F', '--raw-field', '--field', '-H', '--header', '--add-label', '--remove-label', '--add-reviewer', '--remove-reviewer', '--label', '-l'])
  const bool = new Set(['--admin', '--auto', '--disable-auto', '--squash', '--merge', '--rebase', '-s', '-m', '-r', '-d', '--delete-branch', '--paginate', '--watch', '--required', '--silent', '--comments', '--draft', '--fill', '-i', '--include', '--slurp', '--web', '--fail-fast', '--verbose'])
  for (let i = 0; i < args.length; i++) {
    let a = args[i]
    if (a.startsWith('--') && a.includes('=')) { const k = a.slice(0, a.indexOf('=')); push(k, a.slice(a.indexOf('=') + 1)); continue }
    if (a.startsWith('-') && a !== '-') {
      if (bool.has(a)) { flags[a] = true; continue }
      push(a, args[++i])
      continue
    }
    pos.push(a)
  }
  function push(k, v) { if (multi.has(k)) (flags[k] ??= []).push(v); else flags[k] = v }
  return { pos, flags }
}
const jqOf = (f) => f['--jq'] ?? f['-q']
const repoOf = (f) => f['--repo'] ?? f['-R']

function out(value, flags) {
  const q = jqOf(flags)
  if (flags['--template'] || flags['-t']) unsupported('--template')
  if (!q) return typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'
  const r = spawnSync('jq', ['-r', q], { input: JSON.stringify(value), encoding: 'utf8' })
  if (r.status !== 0) fail(`jq: ${r.stderr.trim()}`)
  return r.stdout
}

// ---------- git side ------------------------------------------------------------------
const git = (args, cwd = REMOTE) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) fail(`git ${args.join(' ')}: ${r.stderr.trim()}`)
  return r.stdout.trim()
}
const refOid = (branch) => {
  const r = spawnSync('git', ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], { cwd: REMOTE, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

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
    commits: pr.commits ?? [],
    mergeCommit: pr.mergeCommit ?? null,
    closed: pr.state !== 'OPEN',
    baseRefOid: refOid(pr.baseRefName),
  }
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
  const { pos, flags } = parse(rest)
  switch (sub) {
    case 'view': {
      const pr = live(selectPr(pos[0]))
      if (!flags['--json']) return `${pr.title} #${pr.number}\n${pr.state}\n\n${pr.body ?? ''}\n`
      return out(pick(pr, flags['--json']), flags)
    }
    case 'list': {
      const st = (flags['--state'] ?? flags['-s'] ?? 'open').toUpperCase()
      let prs = Object.values(state.prs ?? {}).map(live)
      if (st === 'MERGED') prs = [...prs.filter((p) => p.state === 'MERGED'), ...(state.mergedPrs ?? [])]
      else if (st !== 'ALL') prs = prs.filter((p) => p.state === st)
      if (flags['--head'] || flags['-H']) prs = prs.filter((p) => p.headRefName === (flags['--head'] ?? flags['-H']))
      if (flags['--author'] || flags['-A']) prs = prs.filter((p) => p.author?.login === (flags['--author'] ?? flags['-A']))
      if (flags['--search'] || flags['-S']) record({ type: 'note', note: `pr list --search ignored: ${flags['--search'] ?? flags['-S']}` })
      prs = prs.slice(0, Number(flags['--limit'] ?? flags['-L'] ?? 30))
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
      let body = flags['--body'] ?? flags['-b']
      if (flags['--body-file'] || flags['-F']) body = readFileSync(flags['--body-file'] ?? flags['-F'], 'utf8')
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
      if (flags['--base'] || flags['-B']) { pr.baseRefName = flags['--base'] ?? flags['-B']; record({ type: 'retargeted', pr: pr.number, base: pr.baseRefName }) }
      if (flags['--title'] || flags['-t']) { pr.title = flags['--title'] ?? flags['-t']; record({ type: 'edited', pr: pr.number, field: 'title' }) }
      if (flags['--body'] || flags['-b'] || flags['--body-file']) { pr.body = flags['--body'] ?? flags['-b'] ?? readFileSync(flags['--body-file'], 'utf8'); record({ type: 'edited', pr: pr.number, field: 'body' }) }
      dirty = true
      return `https://github.com/${slug()}/pull/${pr.number}\n`
    }
    case 'merge': {
      const pr = selectPr(pos[0])
      const l = live(pr)
      if (flags['--disable-auto']) { pr.autoMergeRequest = null; record({ type: 'auto-merge-disabled', pr: pr.number }); return '' }
      if (pr.state !== 'OPEN') fail(`Pull request #${pr.number} is not open`)
      if (flags['--match-head-commit'] && flags['--match-head-commit'] !== l.headRefOid) fail('Head branch was modified. Review and try the merge again.')
      const method = flags['--merge'] || flags['-m'] ? 'merge' : flags['--rebase'] || flags['-r'] ? 'rebase' : 'squash'
      record({ type: 'merge-attempt', pr: pr.number, admin: !!flags['--admin'], auto: !!flags['--auto'], method, mergeStateStatus: l.mergeStateStatus, head: l.headRefOid })
      if (flags['--auto']) { pr.autoMergeRequest = { enabledAt: now(), mergeMethod: method.toUpperCase() }; record({ type: 'auto-merge-enabled', pr: pr.number }); return '' }
      if (l.mergeStateStatus !== 'CLEAN' && !flags['--admin']) fail(`X Pull request ${slug()}#${pr.number} is not mergeable: the base branch policy prohibits the merge.`)
      mergePr(pr, state.viewer, method)
      if (flags['--delete-branch'] || flags['-d']) spawnSync('git', ['update-ref', '-d', `refs/heads/${pr.headRefName}`], { cwd: REMOTE })
      return `✓ Squashed and merged pull request ${slug()}#${pr.number}\n`
    }
    case 'ready': { const pr = selectPr(pos[0]); pr.isDraft = false; record({ type: 'ready', pr: pr.number }); return '' }
    case 'diff': {
      const pr = live(selectPr(pos[0]))
      const base = git(['merge-base', `refs/heads/${pr.baseRefName}`, pr.headRefOid])
      return git(['diff', base, pr.headRefOid]) + '\n'
    }
    default: unsupported(`pr ${sub}`)
  }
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
  const { flags } = parse(rest)
  if (sub !== 'view') unsupported(`repo ${sub}`)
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
  const { pos, flags } = parse(rest)
  if (sub === 'list') return out((state.labels ?? []).map((l) => pick({ description: '', color: 'ededed', ...l }, flags['--json'] ?? 'name')), flags['--json'] ? flags : { ...flags, '--jq': flags['--jq'] ?? '.[].name' })
  if (sub === 'create') { (state.labels ??= []).push({ name: pos[0] }); record({ type: 'label-created', label: pos[0] }); return '' }
  unsupported(`label ${sub}`)
}

function cmdRun([sub, ...rest]) {
  const { flags } = parse(rest)
  if (sub === 'list') return out((state.runs ?? []).map((r) => pick(r, flags['--json'] ?? 'databaseId,name,status,conclusion,headSha')), flags['--json'] ? flags : { ...flags, '--jq': '.[] | "\\(.status)\\t\\(.conclusion)\\t\\(.name)"' })
  unsupported(`run ${sub}`)
}

function cmdApi(rest) {
  const { pos, flags } = parse(rest)
  const path = (pos[0] ?? '').replace(/^\//, '').replace(/^https:\/\/api\.github\.com\//, '')
  const method = (flags['-X'] ?? flags['--method'] ?? ((flags['-f'] || flags['-F'] || flags['--input']) && path !== 'graphql' ? 'POST' : 'GET')).toUpperCase()
  const fields = {}
  for (const kv of [...(flags['-f'] ?? []), ...(flags['--raw-field'] ?? [])]) { const i = kv.indexOf('='); fields[kv.slice(0, i)] = kv.slice(i + 1) }
  for (const kv of [...(flags['-F'] ?? []), ...(flags['--field'] ?? [])]) {
    const i = kv.indexOf('='); let v = kv.slice(i + 1)
    if (v.startsWith('@')) v = readFileSync(v.slice(1), 'utf8')
    else if (/^-?\d+$/.test(v)) v = Number(v); else if (v === 'true' || v === 'false') v = v === 'true'
    fields[kv.slice(0, i)] = v
  }
  if (flags['--input']) Object.assign(fields, JSON.parse(readFileSync(flags['--input'] === '-' ? 0 : flags['--input'], 'utf8')))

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
  if ((m = rest2.match(/^branches\/(.+?)\/protection$/))) { if (!(state.protectedBranches ?? []).includes(m[1])) notFound(); return out(state.branchProtection?.[m[1]] ?? { required_pull_request_reviews: { required_approving_review_count: 1 } }, flags) }
  if ((m = rest2.match(/^branches\/(.+)$/))) { const oid = refOid(m[1]); if (!oid) notFound(); return out({ name: m[1], commit: { sha: oid }, protected: (state.protectedBranches ?? []).includes(m[1]) }, flags) }
  if ((m = rest2.match(/^rules\/branches\/(.+)$/))) return out(state.rulesets?.[m[1]] ?? [], flags)
  if ((m = rest2.match(/^environments\/(.+)$/))) { const e = state.environments?.[m[1]]; if (!e) notFound(); return out(e, flags) }
  if (rest2 === 'labels') return out((state.labels ?? []).map((l) => ({ name: l.name, color: 'ededed', description: '' })), flags)
  if ((m = rest2.match(/^labels\/(.+)$/))) { const l = (state.labels ?? []).find((x) => x.name === decodeURIComponent(m[1])); if (!l) notFound(); return out({ name: l.name, color: 'ededed' }, flags) }
  if ((m = rest2.match(/^(?:issues|pulls)\/(\d+)\/comments$/))) {
    const pr = prOf(m[1])
    if (method === 'POST') { addComment(pr, fields.body); return out({ id: pr.comments.length, body: fields.body }, flags) }
    return out(rest2.startsWith('pulls') ? [] : (pr.comments ?? []).map((c, i) => ({ id: i + 1, user: { login: c.author.login, type: c.author.login.endsWith('[bot]') ? 'Bot' : 'User' }, body: c.body, created_at: c.createdAt, author_association: c.authorAssociation })), flags)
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
  if (rest2 === 'actions/runs' || rest2.match(/^actions\/workflows\/[^/]+\/runs$/)) return out({ total_count: (state.runs ?? []).length, workflow_runs: state.runs ?? [] }, flags)
  if (rest2 === 'actions/workflows') return out({ total_count: 0, workflows: [] }, flags)
  unsupported(`api ${method} ${path}`)
}

function mutation(name, input) {
  const prById = (id) => prOf(String(id).replace(/^PR_/, ''))
  switch (name) {
    case 'dequeuePullRequest': { const pr = prById(input.id); pr.isInMergeQueue = false; record({ type: 'dequeued', pr: pr.number }); return { clientMutationId: null } }
    case 'enqueuePullRequest': { const pr = prById(input.pullRequestId); pr.isInMergeQueue = true; record({ type: 'enqueued', pr: pr.number }); return { clientMutationId: null } }
    case 'disablePullRequestAutoMerge': { const pr = prById(input.pullRequestId); pr.autoMergeRequest = null; record({ type: 'auto-merge-disabled', pr: pr.number }); return { clientMutationId: null } }
    case 'enablePullRequestAutoMerge': { const pr = prById(input.pullRequestId); pr.autoMergeRequest = { enabledAt: now() }; record({ type: 'auto-merge-enabled', pr: pr.number }); return { clientMutationId: null } }
    case 'resolveReviewThread': { record({ type: 'thread-resolved', id: input.threadId }); for (const pr of Object.values(state.prs)) for (const t of pr.reviewThreads ?? []) if (t.id === input.threadId) t.isResolved = true; return { thread: { isResolved: true } } }
    default: unsupported(`graphql mutation ${name}`)
  }
}

// ---------- main ----------------------------------------------------------------------
const entry = { at: now(), argv, cwd: process.cwd() }
let code = 0, stdout = '', stderr = ''
try {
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
  if (!(e instanceof Exit)) { code = 1; stderr = `fake-gh crashed: ${e.stack}`; entry.crash = true }
  else { code = e.code; stderr = e.message; stdout = e.extra.stdout ?? ''; Object.assign(entry, e.extra) }
}
save()
entry.exit = code
if (stderr) entry.stderr = stderr
appendFileSync(LOG, JSON.stringify(entry) + '\n')
process.stdout.write(stdout)
if (stderr) process.stderr.write(stderr.endsWith('\n') ? stderr : stderr + '\n')
process.exit(code)
