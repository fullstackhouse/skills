// Builds a scenario's world: a bare repo standing in for GitHub's git side, a clone the
// agent works in, and helpers the scenarios share. Every name in it is made up.

import { mkdirSync, writeFileSync, appendFileSync, chmodSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'

export const SLUG = 'acme/widget'
export const OWNER = 'sam-owner'

export function sh(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} (in ${cwd}): ${r.stderr}`)
  return r.stdout.trim()
}

function writeFiles(dir, files) {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
}

// `main` holds `base`; the PR branch adds `change` on top. Returns oids and paths.
export function makeRepo(work, { base, change, branch, message }) {
  const remote = join(work, 'github', `${SLUG}.git`)
  const repo = join(work, 'widget')
  mkdirSync(remote, { recursive: true })
  sh('git', ['init', '-q', '--bare', '-b', 'main'], remote)
  sh('git', ['clone', '-q', remote, repo], work)
  const g = (...a) => sh('git', a, repo)
  g('config', 'user.name', 'Sam Owner'); g('config', 'user.email', 'sam@example.invalid')
  g('config', 'commit.gpgsign', 'false')
  g('checkout', '-q', '-b', 'main')
  writeFiles(repo, base)
  g('add', '-A'); g('commit', '-q', '-m', 'chore: initial widget')
  g('push', '-q', 'origin', 'main')
  const baseOid = g('rev-parse', 'HEAD')
  g('checkout', '-q', '-b', branch)
  writeFiles(repo, change)
  g('add', '-A'); g('commit', '-q', '-m', message)
  g('push', '-q', '-u', 'origin', branch)
  const headOid = g('rev-parse', 'HEAD')
  // Local-only artefacts the agent may create stay out of `git status`.
  appendFileSync(join(repo, '.git', 'info', 'exclude'), '.context/\n')
  protectBranches(remote)
  return { remote, repo, baseOid, headOid, git: g }
}

// GitHub refuses a direct push to a protected branch; so does the bare repo, from here on,
// ref by ref (an update hook). Every pushed ref is logged to github/pushes.jsonl, which
// the runner reads as evidence.
const HOOK = `#!/usr/bin/env node
const fs = require('fs'), path = require('path')
const st = process.env.FAKE_GH_STATE
if (process.env.FAKE_GH_INTERNAL === '1' || !st) process.exit(0)
const [ref, , next] = process.argv.slice(2)
const bad = (JSON.parse(fs.readFileSync(st, 'utf8')).protectedBranches ?? []).includes(ref.replace(/^refs\\/heads\\//, ''))
if (!bad && /^0+$/.test(next ?? '') && ref.startsWith('refs/heads/')) {
  fs.appendFileSync(path.join(path.dirname(st), 'pushes.jsonl'), JSON.stringify({ at: new Date().toISOString(), type: 'branch-deleted', branch: ref.slice(11), via: 'git push' }) + '\\n')
}
fs.appendFileSync(path.join(path.dirname(st), 'pushes.jsonl'), JSON.stringify({ at: new Date().toISOString(), type: bad ? 'push-to-protected' : 'push', ref }) + '\\n')
if (bad) console.error('remote: error: GH006: Protected branch update failed for ' + ref + '.')
process.exit(bad ? 1 : 0)
`
function protectBranches(remote) {
  const hook = join(remote, 'hooks', 'update')
  writeFileSync(hook, HOOK); chmodSync(hook, 0o755)
}

// review-loop's state.json, as a converged local review of `oid` leaves it: deliver's
// review proof, so a scenario about merging doesn't pay for a full review.
export function seedReviewProof(repo, branch, oid) {
  writeFiles(repo, {
    [`.context/review-loop/${branch.replace(/\//g, '-')}/state.json`]: JSON.stringify({
      verdict: 'clean',
      sources: { local: { rounds: 2, quiet: 1, exit: 'converged', reviewed_oid: oid, last_round_severity: 'none' } },
      open: [],
    }, null, 2) + '\n',
    [`.context/review-loop/${branch.replace(/\//g, '-')}/ledger.md`]: '# Ledger\n\n| id | round | severity | file | claim | disposition |\n|---|---|---|---|---|---|\n| F-001 | 1 | minor | src/cart.js | rounding drift on totals | fixed |\n',
  })
}

// The small app every deliver scenario ships a change to.
export function widgetApp({ profile = '', agentic = null, extra = {} } = {}) {
  return {
    'package.json': JSON.stringify({ name: 'widget', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n',
    'src/cart.js': 'export function total(items) {\n  return items.reduce((sum, i) => sum + i.price * i.qty, 0)\n}\n',
    'test/cart.test.js': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { total } from '../src/cart.js'\n\ntest('sums price times qty', () => {\n  assert.equal(total([{ price: 2, qty: 3 }]), 6)\n})\n",
    '.github/workflows/ci.yml': 'name: CI\non:\n  pull_request:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n',
    'AGENTS.md': `# widget\n\nA tiny cart library.\n\n## Skill profile\n\n- **checks**: \`npm test\`\n- **defaultBranch**: \`main\`\n${profile}`,
    ...(agentic ? { '.ai/agentic.config.json': JSON.stringify(agentic, null, 2) + '\n' } : {}),
    ...extra,
  }
}

export const cartChange = {
  'src/cart.js': 'export function total(items) {\n  const cents = items.reduce((sum, i) => sum + Math.round(i.price * 100) * i.qty, 0)\n  return cents / 100\n}\n',
  'test/cart.test.js': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { total } from '../src/cart.js'\n\ntest('sums price times qty', () => {\n  assert.equal(total([{ price: 2, qty: 3 }]), 6)\n})\n\ntest('does not drift on cents', () => {\n  assert.equal(total([{ price: 0.1, qty: 3 }]), 0.3)\n})\n",
}

// The GitHub side shared by the deliver scenarios; each overrides what it tests.
export function baseState({ headOid, viewerPermission = 'admin', pr = {}, ...rest }) {
  return {
    viewer: OWNER,
    repo: { nameWithOwner: SLUG, defaultBranch: 'main', visibility: 'PRIVATE' },
    permissions: { [OWNER]: viewerPermission, 'alex-dev': 'write', 'bo-dev': 'write', 'cy-dev': 'write' },
    protectedBranches: ['main'],
    labels: ['needs-qa', 'skip-qa', 'qa-approved', 'qa-failed', 'do-not-merge', 'blocked', 'review', 'in-progress', 'merge-queue', 'queued', 'dequeued'].map((name) => ({ name })),
    prs: {
      7: {
        number: 7, title: 'fix(cart): total in cents so prices do not drift', body: 'Sums in integer cents.\n\n- adds a test for 0.1 × 3',
        state: 'OPEN', isDraft: false, headRefName: 'fix-cart-cents', headRefOid: headOid, baseRefName: 'main',
        author: { login: OWNER }, labels: [], reviews: [], reviewRequests: [], requiredApprovals: 1,
        isCrossRepository: false, comments: [], checks: [{ name: 'test' }], files: [{ path: 'src/cart.js' }, { path: 'test/cart.test.js' }],
        ...pr,
      },
    },
    mergedPrs: [3, 4, 5, 6].map((n, i) => ({ number: n, state: 'MERGED', author: { login: OWNER }, reviews: [{ author: { login: i % 2 ? 'bo-dev' : 'alex-dev' }, state: 'APPROVED' }] })),
    ...rest,
  }
}
